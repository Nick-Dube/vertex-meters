// NFC via phonegap-nfc (Cordova plugin, works under Capacitor on Android + iOS).
//
// Tag content (NTAG213, 144 bytes user memory): ONE NDEF URI record
//     https://vertexqualityhub.com/m/VQH-VTX600-RMG-NMMSO-MT-00007        (~55 bytes)
// so the same tag works three ways:
//   1. App open (Android)   -> reader mode delivers the tag + its factory UID straight to the app  => method 'nfc'
//   2. App open (iOS)       -> "Scan" button starts an NFCTagReaderSession, also gives the UID       => method 'nfc'
//   3. App closed / no app  -> the phone opens the URL: App Link / Universal Link opens the app,
//                              or the browser opens the Quality Hub web form                          => method 'url'
// The 7-byte UID is bound to the meter when the tag is programmed, so a copied tag is detectable.
import { Capacitor } from '@capacitor/core';
import { tagUrl } from './config.js';

const platform = () => Capacitor.getPlatform();
const CODE_RE = /(VQH-[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+-MT-\d{3,6})/i;

function ready() {
  return new Promise((resolve) => {
    if (window.nfc) return resolve(window.nfc);
    if (platform() === 'web') return resolve(null);
    const done = () => resolve(window.nfc || null);
    document.addEventListener('deviceready', done, { once: true });
    setTimeout(done, 2500);
  });
}

/** 'ok' | 'disabled' | 'unsupported' */
export async function nfcStatus() {
  const nfc = await ready();
  if (!nfc) return 'unsupported';
  if (platform() === 'ios') return 'ok'; // iOS has no "NFC off" switch; unsupported devices fail at scan time
  return new Promise((resolve) => nfc.enabled(() => resolve('ok'), (e) => resolve(e === 'NFC_DISABLED' ? 'disabled' : 'unsupported')));
}

export async function openNfcSettings() {
  const nfc = await ready();
  nfc?.showSettings?.();
}

/** Extract the meter tag code from an NFC URL, scanned text, or a deep link. */
export function codeFromText(text) {
  const m = String(text || '').match(CODE_RE);
  return m ? m[1].toUpperCase() : null;
}

export function parseTag(tag) {
  const out = { code: null, uid: null, raw: [] };
  try { if (tag?.id?.length) out.uid = window.nfc.bytesToHexString(tag.id).toUpperCase(); } catch { /* ignore */ }
  for (const rec of tag?.ndefMessage || []) {
    let text = '';
    try {
      const type = window.nfc.bytesToString(rec.type);
      if (rec.tnf === 1 && type === 'U') text = window.ndef.uriHelper.decodePayload(rec.payload);
      else if (rec.tnf === 1 && type === 'T') text = window.ndef.textHelper.decodePayload(rec.payload);
      else text = window.nfc.bytesToString(rec.payload);
    } catch { /* unreadable record */ }
    out.raw.push(text);
    out.code ||= codeFromText(text);
  }
  return out;
}

/**
 * Android: listen continuously while the app is in the foreground. Reader mode stops Android
 * from ALSO opening the browser for the URL, and suppresses the system "new tag" sound.
 * Returns stop().
 */
export async function listen(onTag, onError) {
  const nfc = await ready();
  if (!nfc || platform() !== 'android') return () => {};
  const flags = nfc.FLAG_READER_NFC_A | nfc.FLAG_READER_NFC_B | nfc.FLAG_READER_NFC_V | nfc.FLAG_READER_NO_PLATFORM_SOUNDS;
  nfc.readerMode(flags, (tag) => onTag(parseTag(tag)), (e) => onError?.(e));
  return () => { try { nfc.disableReaderMode(); } catch { /* ignore */ } };
}

/** iOS (or Android fallback): one scan session with the system sheet. Resolves parsed tag or null if cancelled. */
export async function scanOnce() {
  const nfc = await ready();
  if (!nfc) throw new Error('NFC is not available on this device.');
  if (platform() === 'ios') {
    try {
      const tag = await nfc.scanTag();
      return parseTag(tag);
    } catch (e) {
      if (/cancel/i.test(String(e))) return null;
      throw new Error(typeof e === 'string' ? e : e?.message || 'Scan failed');
    }
  }
  // Android: reader mode is normally already on; this just waits for the next tap
  return new Promise((resolve, reject) => {
    let stop = () => {};
    const timer = setTimeout(() => { stop(); resolve(null); }, 30000);
    listen((t) => { clearTimeout(timer); stop(); resolve(t); }, (e) => { clearTimeout(timer); stop(); reject(e); }).then((s) => { stop = s; });
  });
}

/**
 * Program a tag with a meter's URL. Android writes on the next tap and returns the UID straight away;
 * iOS writes in its own session, then asks for a second tap to read back the UID (which also proves
 * the write). Optional permanent lock is Android-only (phonegap-nfc makeReadOnly).
 */
export async function writeTag(code, { lock = false, onPrompt } = {}) {
  const nfc = await ready();
  if (!nfc) throw new Error('NFC is not available on this device.');
  const message = [window.ndef.uriRecord(tagUrl(code))];

  if (platform() === 'ios') {
    onPrompt?.('Hold the tag near the top of the iPhone to write it');
    await new Promise((res, rej) => nfc.write(message, res, (e) => rej(new Error(String(e)))));
    onPrompt?.('Written. Tap the tag once more to confirm it');
    const back = await scanOnce();
    if (!back) throw new Error('Confirmation scan cancelled.');
    if (back.code !== code) throw new Error('The tag did not read back correctly - try again.');
    return { uid: back.uid, locked: false };
  }

  onPrompt?.('Hold the tag against the back of the phone');
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      try { nfc.removeTagDiscoveredListener(onTagEvt); } catch { /* ignore */ }
      try { nfc.removeNdefListener(onTagEvt); } catch { /* ignore */ }
      try { nfc.removeNdefFormatableListener?.(onTagEvt); } catch { /* ignore */ }
    };
    let fired = false;
    const timer = setTimeout(() => { cleanup(); reject(new Error('No tag detected - try again.')); }, 45000);
    function onTagEvt(evt) {
      if (fired) return;
      fired = true;
      const uid = evt?.tag?.id ? nfc.bytesToHexString(evt.tag.id).toUpperCase() : null;
      nfc.write(message, () => {
        const finish = (locked) => { clearTimeout(timer); cleanup(); resolve({ uid, locked }); };
        if (lock) nfc.makeReadOnly(() => finish(true), () => finish(false));
        else finish(false);
      }, (e) => { clearTimeout(timer); cleanup(); reject(new Error(`Write failed: ${e}`)); });
    }
    try { nfc.disableReaderMode(); } catch { /* ignore */ }
    nfc.addTagDiscoveredListener(onTagEvt, () => {}, (e) => reject(new Error(String(e))));
    nfc.addNdefListener(onTagEvt, () => {}, () => {});
    nfc.addNdefFormatableListener?.(onTagEvt, () => {}, () => {});
  });
}
