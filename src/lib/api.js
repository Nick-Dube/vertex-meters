import { CONFIG } from './config.js';
import { getIdToken } from './auth.js';

export class ApiError extends Error {
  constructor(status, message, body) { super(message); this.status = status; this.body = body; }
  get retryable() { return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500 || !!this.body?.retry; }
}

export async function api(path, { method = 'GET', body, timeout = 25000, raw = false } = {}) {
  if (CONFIG.demo) return (await import('./demo.js')).demoApi(path, { method, body });
  const token = await getIdToken();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetch(`${CONFIG.apiBase}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'X-App-Version': CONFIG.appVersion, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
  } catch (e) {
    throw new ApiError(0, e.name === 'AbortError' ? 'The server took too long to answer.' : 'No connection.');
  } finally {
    clearTimeout(t);
  }
  const data = raw ? null : await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Server error ${res.status}`, data);
  return raw ? res : data;
}

/** PUT a photo straight to S3 with its presigned URL. */
export async function putToS3(url, buffer) {
  if (CONFIG.demo) return new Promise((r) => setTimeout(r, 300));
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(url, { method: 'PUT', body: new Blob([buffer], { type: 'image/jpeg' }), headers: { 'Content-Type': 'image/jpeg' }, signal: ctl.signal });
    if (!res.ok) throw new ApiError(res.status >= 500 ? res.status : 502, `Photo upload failed (${res.status})`);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'Photo upload interrupted.');
  } finally {
    clearTimeout(t);
  }
}
