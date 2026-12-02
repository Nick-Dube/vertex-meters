// NFC via @capgo/capacitor-nfc (native Capacitor plugin, Android + iOS).
// (Replaces phonegap-nfc, which no longer compiles against current Android SDKs because it
//  still calls the Android Beam APIs Google removed in API 34.)
//
// Tag content (NTAG213, 144 bytes user memory): ONE NDEF URI record
//     https://vertexqualityhub.com/m/VQH-VTX600-RMG-NMMSO-MT-00007        (~55 bytes)
// so the same tag works three ways:
//   1. App open (Android)   -> reader mode delivers the tag + its factory UID straight to the app  => method 'nfc'
//   2. App open (iOS)       -> scan button starts an NFCTagReaderSession, also gives the UID         => method 'nfc'
//   3. App closed / no app  -> the phone opens the URL: App Link / Universal Link opens the app,
//                              or the browser opens the Quality Hub web form                          => method 'url'
import { Capacitor } from '@capacitor/core';
import { CapacitorNfc } from '@capgo/capacitor-nfc';
import { tagUrl } from './config.js';

const platform = () => Capacitor.getPlatform();
const native = () => Capacitor.isNativePlatform();
const CODE_RE = /(VQH-[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+-MT-\d{3,6})/i;

// ------------------------------------------------------------------ NDEF helpers
const URI_PREFIX = ['', 'http://www.', 'https://www.', 'http://', 'https://', 'tel:', 'mailto:'];
const utf8 = new TextDecoder();
const enc = new TextEncoder();

function decodeRecord(rec) {
  const type = String.fromCharCode(...(rec.type || []));
  const p = rec.payload || [];
  if (rec.tnf === 1 && type === 'U') return (URI_PREFIX[p[0]] || '') + utf8.decode(new Uint8Array(p.slice(1)));
  if (rec.tnf === 1 && type === 'T') { const langLen = p[0] & 0x3f; return utf8.decode(new Uint8Array(p.slice(1 + langLen))); }
  return utf8.decode(new Uint8Array(p));
}

function uriRecord(url) {
  // NFC Forum URI record: first payload byte abbreviates the prefix (0x04 = "https://")
  let code = 0;
  URI_PREFIX.forEach((pre, i) => { if (i && url.startsWith(pre) && pre.length > URI_PREFIX[code].length) code = i; });
  return { tnf: 1, type: [0x55], id: [], payload: [code, ...enc.encode(url.slice(URI_PREFIX[code].length))] };
}

const hex = (bytes) => (bytes || []).map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('').toUpperCase();

/** Extract the meter tag code from an NFC URL, scanned text, or a deep link. */
export function codeFromText(text) {
  const m = String(text || '').match(CODE_RE);
  return m ? m[1].toUpperCase() : null;
}

export function parseTag(tag) {
  const out = { code: null, uid: tag?.id?.length ? hex(tag.id) : null, raw: [], writable: tag?.isWritable ?? null, canLock: tag?.canMakeReadOnly ?? null };
  for (const rec of tag?.ndefMessage || []) {
    let text = '';
    try { text = decodeRecord(rec); } catch { /* unreadable record */ }
    out.raw.push(text);
    out.code ||= codeFromText(text);
  }
  return out;
}

// ------------------------------------------------------------------ one listener, routed to whoever is waiting
let listenerReady = null;
let persistentHandler = null;       // Android always-on round listening
const waiters = [];                 // one-shot waits (scan button, tag programming)

function ensureListener() {
  listenerReady ||= Promise.all([
    CapacitorNfc.addListener('nfcEvent', (evt) => {
      const tag = evt?.tag;
      const w = waiters.shift();
      if (w) w.resolve(tag);
      else persistentHandler?.(parseTag(tag));
    }),
    CapacitorNfc.addListener('nfcSessionEnd', ({ reason }) => {
      // iOS: user cancelled / timed out - release anyone waiting
      while (waiters.length) waiters.shift().resolve(null, reason);
    }),
  ]);
  return listenerReady;
}

function nextTag(timeoutMs = 45000) {
  return new Promise((resolve) => {
    const w = { resolve: (t) => { clearTimeout(timer); resolve(t); } };
    const timer = setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); resolve(null); }, timeoutMs);
    waiters.push(w);
  });
}

// ------------------------------------------------------------------ public API (unchanged for the rest of the app)
/** 'ok' | 'disabled' | 'unsupported' */
export async function nfcStatus() {
  if (!native()) return 'unsupported';
  try {
    const { supported } = await CapacitorNfc.isSupported();
    if (!supported) return 'unsupported';
    const { status } = await CapacitorNfc.getStatus();
    return status === 'NFC_DISABLED' ? 'disabled' : status === 'NO_NFC' ? 'unsupported' : 'ok';
  } catch {
    return 'unsupported';
  }
}

export async function openNfcSettings() {
  if (native()) await CapacitorNfc.showSettings().catch(() => {});
}

/**
 * Android: keep reader mode on while the app is open, so tapping any meter tag opens it.
 * Reader mode also stops Android opening the browser for the tag's URL. The plugin pauses
 * and resumes reader mode with the app automatically. Returns stop().
 */
export async function listen(onTag) {
  if (!native() || platform() !== 'android') return () => {};
  await ensureListener();
  persistentHandler = onTag;
  await CapacitorNfc.startScanning().catch(() => {});
  return () => {
    if (persistentHandler === onTag) persistentHandler = null;
    CapacitorNfc.stopScanning().catch(() => {});
  };
}

/** One scan (iOS shows the system sheet). Resolves the parsed tag, or null if cancelled / timed out. */
export async function scanOnce() {
  if (!native()) throw new Error('NFC is only available in the installed app.');
  await ensureListener();
  if (platform() === 'ios') {
    const wait = nextTag(60000);
    await CapacitorNfc.startScanning({ iosSessionType: 'tag', invalidateAfterFirstRead: true, alertMessage: 'Hold the top of the iPhone near the meter tag' });
    const tag = await wait;
    return tag ? parseTag(tag) : null;
  }
  const wait = nextTag(30000);
  await CapacitorNfc.startScanning().catch(() => {});
  const tag = await wait;
  return tag ? parseTag(tag) : null;
}

/**
 * Program a tag with a meter's URL and return its chip UID (one tap on both platforms).
 * Optional permanent lock is Android-only.
 */
export async function writeTag(code, { lock = false, onPrompt } = {}) {
  if (!native()) throw new Error('NFC is only available in the installed app.');
  await ensureListener();
  const records = [uriRecord(tagUrl(code))];
  const ios = platform() === 'ios';
  onPrompt?.(ios ? 'Hold the tag near the top of the iPhone' : 'Hold the tag against the back of the phone');

  const wait = nextTag(45000);
  await CapacitorNfc.startScanning(ios ? { iosSessionType: 'tag', invalidateAfterFirstRead: false, alertMessage: 'Hold the tag near the top of the iPhone' } : undefined);
  const tag = await wait;
  if (!tag) {
    await CapacitorNfc.stopScanning().catch(() => {});
    throw new Error('No tag detected - try again.');
  }
  try {
    if (tag.isWritable === false) throw new Error('This tag is locked and cannot be rewritten. Use a new tag.');
    onPrompt?.('Writing… keep the tag still');
    await CapacitorNfc.write({ records, allowFormat: true });
    let locked = false;
    if (lock && !ios && tag.canMakeReadOnly) {
      await CapacitorNfc.makeReadOnly();
      locked = true;
    }
    return { uid: hex(tag.id), locked };
  } catch (e) {
    throw new Error(e?.message?.startsWith('This tag') ? e.message : `Write failed: ${e?.message || e}. Hold the tag still and try again.`);
  } finally {
    if (ios) await CapacitorNfc.stopScanning().catch(() => {});
  }
}