// Demo mode (VITE_DEMO=1): the full app against a sample of the RMG register, with no backend.
// Handy for showing the client, training engineers, or UI work. Nothing leaves the phone.
import bundle from './demo-bundle.json';
import { ApiError } from './api.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function demoApi(path, { body } = {}) {
  await wait(250);
  if (path === '/api/meters/sync') return JSON.parse(JSON.stringify(bundle));
  if (path.startsWith('/api/meters/tag/')) {
    const code = decodeURIComponent(path.split('/').pop()).toUpperCase();
    const meter = bundle.meters.find((m) => m.tag_code === code);
    if (!meter) throw new ApiError(404, `Tag ${code} is not registered to a meter.`);
    return { meter };
  }
  if (path === '/api/meters/photos/presign') return { key: 'demo', thumbKey: 'demo', putUrl: 'demo:', thumbPutUrl: 'demo:' };
  if (path === '/api/meters/reads') return { id: Date.now(), status: 'accepted', flags: [], ocr: 'match', tagVerified: body?.method === 'nfc' };
  if (path === '/api/meters/tags/assign') return { ok: true };
  throw new ApiError(404, `Demo: ${path} not available`);
}
