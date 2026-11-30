// Evidence photo preparation (browser / WebView only).
//  * honours EXIF orientation
//  * resizes to a sensible evidence size (~250-450 KB)
//  * appends an evidence band UNDER the photo (never covering the dial) with meter, time, user, GPS
//  * produces a small thumbnail for galleries
// Identical copy in the app: app/src/shared/photo.js

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode photo'))), 'image/jpeg', quality));
}

/**
 * @param blob   original camera image
 * @param lines  evidence band text, e.g. ['ATES · SOW Switch Room', 'VTX600 · NMMSO · RMG-007', '29/11/2026 21:52 · N. Dubé']
 */
export async function prepareEvidence(blob, { lines = [], maxEdge = 1600, quality = 0.82, thumbEdge = 480, accent = '#373dff' } = {}) {
  const img = await decode(blob);
  const w0 = img.width;
  const h0 = img.height;
  const scale = Math.min(1, maxEdge / Math.max(w0, h0));
  const w = Math.round(w0 * scale);
  const h = Math.round(h0 * scale);
  const font = Math.max(14, Math.round(w / 42));
  const pad = Math.round(font * 0.8);
  const band = lines.length ? pad * 2 + lines.length * Math.round(font * 1.35) : 0;

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h + band;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  if (band) {
    ctx.fillStyle = '#0b0d1f';
    ctx.fillRect(0, h, w, band);
    ctx.fillStyle = accent;
    ctx.fillRect(0, h, Math.max(6, Math.round(font / 3)), band);
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => {
      ctx.font = `${i === 0 ? '600 ' : ''}${font}px -apple-system, Roboto, "Segoe UI", Arial, sans-serif`;
      ctx.fillStyle = i === 0 ? '#ffffff' : '#c7cbe0';
      ctx.fillText(String(line), pad + Math.round(font / 2), h + pad + i * Math.round(font * 1.35), w - pad * 2);
    });
  }
  const full = await toBlob(c, quality);

  const ts = Math.min(1, thumbEdge / Math.max(w, h));
  const t = document.createElement('canvas');
  t.width = Math.round(w * ts);
  t.height = Math.round(h * ts);
  t.getContext('2d').drawImage(img, 0, 0, t.width, t.height);
  const thumb = await toBlob(t, 0.75);
  if (typeof img.close === 'function') img.close();
  return { full, thumb, width: c.width, height: c.height };
}
