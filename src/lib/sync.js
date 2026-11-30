// Offline-first sync engine.
//
// A reading is saved to IndexedDB the instant the engineer taps Save - signal or not. The engine
// then works through the queue whenever it can: presign -> PUT photo + thumb to S3 -> POST reading.
// Every step is resumable and the server is idempotent on the reading's UUID, so retries after a
// dropped connection (very common walking out of a plant room) never create duplicates.
import { api, putToS3, ApiError } from './api.js';
import { AuthExpiredError } from './auth.js';
import { queue, photos, kv } from './store.js';
import { dueStatus } from '../shared/periods.js';

const KEEP_SYNCED_DAYS = 30;
const listeners = new Set();
let running = false;
let authExpired = false;
let lastError = null;

export function onSyncChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
async function emit() {
  const items = await queue.all();
  const state = {
    running,
    authExpired,
    lastError,
    pending: items.filter((i) => i.status === 'pending' || i.status === 'retry').length,
    failed: items.filter((i) => i.status === 'failed').length,
    items,
  };
  listeners.forEach((fn) => fn(state));
  return state;
}
export const syncState = emit;

/** Save a reading locally (photo bytes included) and kick the queue. */
export async function enqueue(reading, photo) {
  const item = { ...reading, status: 'pending', attempts: 0, createdAt: new Date().toISOString(), hasPhoto: !!photo };
  if (photo) {
    await photos.put(`${reading.uuid}:full`, photo.full);
    await photos.put(`${reading.uuid}:thumb`, photo.thumb);
    item.photoMeta = { width: photo.width, height: photo.height };
  }
  await queue.put(item);
  await applyLocally(item);
  emit();
  run();
  return item;
}

/** Update the cached bundle so the round, due status and next validation reflect the new reading at once. */
async function applyLocally(item) {
  const bundle = await kv.get('bundle');
  if (!bundle) return;
  const m = bundle.meters.find((x) => x.id === item.meterId);
  if (!m) return;
  m.last_read = { read_at: item.readAt, read_by_name: bundle.user?.name, local: true };
  m.due = dueStatus(m.frequency, item.readAt).status;
  for (const v of item.values) {
    const reg = m.registers.find((r) => r.id === v.registerId);
    if (!reg) continue;
    const base = Number(v.base);
    (m.history[reg.id] ||= []).push({ at: item.readAt, base, reset: !!item.isReset, local: true });
    m.history[reg.id] = m.history[reg.id].slice(-8);
  }
  if (item.survey) m.survey_pending = true;
  await kv.set('bundle', bundle);
}

export async function retry(uuid) {
  const items = await queue.all();
  const it = items.find((i) => i.uuid === uuid);
  if (it) { it.status = 'pending'; it.attempts = 0; it.error = null; await queue.put(it); }
  emit(); run();
}

export async function remove(uuid) {
  await queue.del(uuid);
  await photos.del(`${uuid}:full`);
  await photos.del(`${uuid}:thumb`);
  emit();
}

function backoffOk(item) {
  if (item.status !== 'retry' || !item.nextAttemptAt) return true;
  return Date.now() >= new Date(item.nextAttemptAt).getTime();
}

export async function run({ force = false } = {}) {
  if (running) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return emit();
  running = true;
  lastError = null;
  await emit();
  try {
    const items = (await queue.all()).filter((i) => (i.status === 'pending' || i.status === 'retry') && (force || backoffOk(i)));
    for (const item of items) {
      try {
        await process(item);
        authExpired = false;
      } catch (e) {
        if (e instanceof AuthExpiredError) { authExpired = true; break; }
        if (e instanceof ApiError && !e.retryable && e.status !== 401) {
          item.status = 'failed';
          item.error = e.message;
        } else {
          if (e instanceof ApiError && e.status === 401) { authExpired = true; }
          item.status = 'retry';
          item.attempts = (item.attempts || 0) + 1;
          item.error = e.message;
          item.nextAttemptAt = new Date(Date.now() + Math.min(30 * 60000, 15000 * 2 ** Math.min(item.attempts, 7))).toISOString();
          lastError = e.message;
          if (e.status === 0) { await queue.put(item); break; } // offline: stop, try again when the network returns
        }
        await queue.put(item);
      }
      await emit();
    }
    await prune();
  } finally {
    running = false;
    await emit();
  }
}

async function process(item) {
  // 1) photo upload (presigned PUT straight to S3)
  if (item.hasPhoto && !item.photo?.uploaded) {
    if (!item.photo?.key) {
      const ps = await api('/api/meters/photos/presign', { method: 'POST', body: { meterId: item.meterId, readUuid: item.uuid, takenAt: item.readAt } });
      item.photo = { key: ps.key, thumbKey: ps.thumbKey, putUrl: ps.putUrl, thumbPutUrl: ps.thumbPutUrl, ...item.photoMeta };
      await queue.put(item);
    }
    const full = await photos.get(`${item.uuid}:full`);
    const thumb = await photos.get(`${item.uuid}:thumb`);
    if (!full) throw new ApiError(422, 'The photo for this reading is missing on the phone.');
    try {
      await putToS3(item.photo.putUrl, full);
      if (thumb) await putToS3(item.photo.thumbPutUrl, thumb);
    } catch (e) {
      item.photo = null; // presigned URLs expire - get fresh ones next time
      await queue.put(item);
      throw e;
    }
    item.photo.uploaded = true;
    delete item.photo.putUrl;
    delete item.photo.thumbPutUrl;
    await queue.put(item);
  }

  // 2) the reading itself (idempotent on uuid)
  const body = {
    uuid: item.uuid,
    meterId: item.meterId,
    readAt: item.readAt,
    method: item.method,
    tagUid: item.tagUid,
    lat: item.lat, lng: item.lng, accuracy: item.accuracy,
    offline: item.capturedOffline,
    device: item.device,
    appVersion: item.appVersion,
    isReset: item.isReset,
    notes: item.notes,
    values: item.values.map((v) => ({ registerId: v.registerId, raw: v.raw })),
    photo: item.photo ? { key: item.photo.key, thumbKey: item.photo.thumbKey, width: item.photo.width, height: item.photo.height } : null,
    survey: item.survey || null,
  };
  const result = await api('/api/meters/reads', { method: 'POST', body });
  item.status = 'synced';
  item.syncedAt = new Date().toISOString();
  item.result = { id: result.id, status: result.status, flags: result.flags, ocr: result.ocr, tagVerified: result.tagVerified };
  item.error = null;
  await queue.put(item);
  await photos.del(`${item.uuid}:full`); // keep the small thumb for History
}

async function prune() {
  const cutoff = Date.now() - KEEP_SYNCED_DAYS * 86400000;
  for (const it of await queue.all()) {
    if (it.status === 'synced' && new Date(it.syncedAt).getTime() < cutoff) await remove(it.uuid);
  }
}

/** Download the offline bundle (all meters for the user's contracts + recent history). */
export async function refreshBundle() {
  const bundle = await api('/api/meters/sync', { timeout: 45000 });
  // re-apply anything not yet on the server so the round doesn't "forget" offline readings
  await kv.set('bundle', bundle);
  for (const it of await queue.all()) if (it.status !== 'synced') await applyLocally(it);
  await kv.set('bundleAt', new Date().toISOString());
  return kv.get('bundle');
}
