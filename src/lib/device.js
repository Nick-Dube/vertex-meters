// Camera, location, haptics, device info - each wrapped so the app also runs in a desktop browser (npm run dev).
import { Capacitor } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { Geolocation } from '@capacitor/geolocation';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Device } from '@capacitor/device';
import { prepareEvidence } from '../shared/photo.js';

const native = () => Capacitor.isNativePlatform();

function pickFileWeb() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

/** Take the evidence photo and prepare it (resize, evidence band, thumbnail). Returns null if cancelled. */
export async function takeEvidencePhoto(lines) {
  let blob;
  if (native()) {
    try {
      const res = await Camera.takePhoto({ quality: 85, targetWidth: 2048, targetHeight: 2048 });
      blob = await (await fetch(res.webPath)).blob();
    } catch (e) {
      if (/cancel/i.test(String(e?.message || e))) return null;
      throw e;
    }
  } else {
    blob = await pickFileWeb();
    if (!blob) return null;
  }
  const p = await prepareEvidence(blob, { lines });
  return {
    full: await p.full.arrayBuffer(),
    thumb: await p.thumb.arrayBuffer(),
    width: p.width,
    height: p.height,
    preview: URL.createObjectURL(p.full),
  };
}

/** Best-effort location - never blocks a reading (basements rarely have a fix). */
export async function quickLocation() {
  try {
    const pos = await Promise.race([
      Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000)),
    ]);
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) };
  } catch {
    return null;
  }
}

export const haptic = {
  tap: () => native() && Haptics.impact({ style: ImpactStyle.Light }).catch(() => {}),
  tag: () => native() && Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {}),
  success: () => native() && Haptics.notification({ type: NotificationType.Success }).catch(() => {}),
  warning: () => native() && Haptics.notification({ type: NotificationType.Warning }).catch(() => {}),
};

let deviceString;
export async function deviceInfo() {
  if (deviceString) return deviceString;
  try {
    const d = await Device.getInfo();
    deviceString = `${d.manufacturer || ''} ${d.model || ''} · ${d.operatingSystem} ${d.osVersion}`.trim();
  } catch {
    deviceString = navigator.userAgent.slice(0, 120);
  }
  return deviceString;
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
