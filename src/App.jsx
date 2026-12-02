import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { Home as HomeIcon, History as HistoryIcon, Settings as SettingsIcon, Nfc, AlertTriangle, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import { storedUsername, signOut as cognitoSignOut } from './lib/auth.js';
import { kv, wipeAll } from './lib/store.js';
import { run as runSync, onSyncChange, refreshBundle, syncState } from './lib/sync.js';
import { listen, scanOnce, codeFromText, nfcStatus } from './lib/nfc.js';
import { api } from './lib/api.js';
import { haptic } from './lib/device.js';
import Login from './screens/Login.jsx';
import Home from './screens/Home.jsx';
import Reading from './screens/Reading.jsx';
import History from './screens/History.jsx';
import Settings from './screens/Settings.jsx';
import ProgramTags from './screens/ProgramTags.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
const BUNDLE_STALE_MS = 15 * 60000;

export default function App() {
  const [phase, setPhase] = useState('boot');
  const [bundle, setBundle] = useState(null);
  const [online, setOnline] = useState(true);
  const [sync, setSync] = useState({ pending: 0, failed: 0, items: [], running: false });
  const [stack, setStack] = useState([{ name: 'home', key: 0 }]);
  const [dir, setDir] = useState('in');
  const [toast, setToastState] = useState(null);
  const [contractId, setContractIdState] = useState(null);
  const [nfc, setNfc] = useState('ok');
  const readingGuard = useRef(null); // set by the Reading screen while it has unsaved input
  const keySeq = useRef(1);
  const top = stack[stack.length - 1];

  // ---------------------------------------------------------------- toast
  const toastTimer = useRef();
  const showToast = useCallback((text, tone = 'info') => {
    setToastState({ text, tone, id: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastState(null), 3600);
  }, []);

  // ---------------------------------------------------------------- navigation
  const nav = useMemo(() => ({
    push: (name, params = {}) => { setDir('in'); setStack((s) => [...s, { name, params, key: keySeq.current++ }]); },
    replace: (name, params = {}) => { setDir('in'); setStack((s) => [...s.slice(0, -1), { name, params, key: keySeq.current++ }]); },
    pop: () => { setDir('back'); setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)); },
    home: () => { setDir('back'); setStack((s) => [s[0]]); },
    tab: (name) => { setDir('in'); setStack([{ name, key: keySeq.current++ }]); },
  }), []);

  // ---------------------------------------------------------------- bundle
  const reloadBundle = useCallback(async ({ quiet = true } = {}) => {
    try {
      const b = await refreshBundle();
      setBundle(b);
      return b;
    } catch (e) {
      if (!quiet) showToast(e.status === 0 ? 'No connection - using the meter list saved on this phone.' : e.message, 'bad');
      return null;
    }
  }, [showToast]);

  const maybeRefresh = useCallback(async () => {
    const at = await kv.get('bundleAt');
    if (!at || Date.now() - new Date(at).getTime() > BUNDLE_STALE_MS) reloadBundle();
  }, [reloadBundle]);

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    (async () => {
      if (Capacitor.isNativePlatform()) StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      const s = await Network.getStatus().catch(() => ({ connected: navigator.onLine }));
      setOnline(s.connected);
      const saved = await kv.get('bundle');
      const cid = await kv.get('contractId');
      if (cid) setContractIdState(cid);
      if (storedUsername()) {
        setBundle(saved || null);
        setPhase('ready');
        if (s.connected) { (saved ? maybeRefresh() : reloadBundle({ quiet: false })); runSync(); }
      } else {
        setPhase('login');
      }
      setNfc(await nfcStatus());
      SplashScreen.hide().catch(() => {});
    })();
    const offSync = onSyncChange(setSync);
    syncState();
    const net = Network.addListener('networkStatusChange', (st) => {
      setOnline(st.connected);
      if (st.connected) { runSync({ force: true }); maybeRefresh(); }
    });
    const resume = CapApp.addListener('appStateChange', async ({ isActive }) => {
      if (!isActive) return;
      runSync();
      maybeRefresh();
      setNfc(await nfcStatus());
    });
    const timer = setInterval(() => runSync(), 60000);
    return () => { offSync(); net.then((h) => h.remove()); resume.then((h) => h.remove()); clearInterval(timer); };
  }, [maybeRefresh, reloadBundle]);

  // ---------------------------------------------------------------- contract choice
  const contracts = bundle?.contracts || [];
  const contract = contracts.find((c) => c.id === contractId) || contracts[0] || null;
  const setContractId = useCallback((id) => { setContractIdState(id); kv.set('contractId', id); }, []);

  // ---------------------------------------------------------------- open a meter (tag tap, deep link, list)
  const openMeter = useCallback(async ({ code, meterId, method, uid }) => {
    let b = bundle || (await kv.get('bundle'));
    let meter = b?.meters.find((m) => (meterId ? m.id === meterId : m.tag_code?.toUpperCase() === code));
    if (!meter && code && navigator.onLine) {
      try {
        await api(`/api/meters/tag/${encodeURIComponent(code)}`);
        b = await reloadBundle();
        meter = b?.meters.find((m) => m.tag_code?.toUpperCase() === code);
      } catch (e) {
        haptic.warning();
        return showToast(e.message, 'bad');
      }
    }
    if (!meter) {
      haptic.warning();
      return showToast(code ? `Tag ${code} isn't on your meter list. Sync when you have signal and tap again.` : 'Meter not found.', 'bad');
    }
    const guard = readingGuard.current;
    if (guard) {
      if (guard.meterId === meter.id) { guard.onSameTag?.({ method, uid }); return; }
      if (guard.isDirty?.()) {
        haptic.warning();
        return showToast('Finish or cancel the current reading first.', 'bad');
      }
    }
    haptic.tag();
    if (meter.contract_id !== contract?.id) setContractId(meter.contract_id);
    setDir('in');
    setStack((s) => [...s.filter((x) => x.name !== 'reading'), { name: 'reading', params: { meterId: meter.id, method, uid }, key: keySeq.current++ }]);
  }, [bundle, contract, reloadBundle, setContractId, showToast]);

  const openRef = useRef(openMeter);
  openRef.current = openMeter;

  // ---------------------------------------------------------------- NFC (Android: always listening while open)
  const programming = top.name === 'program';
  useEffect(() => {
    if (phase !== 'ready' || programming) return undefined;
    let stop = () => {};
    let alive = true;
    listen(
      (t) => {
        if (!t.code) { haptic.warning(); showToast('That tag is not a Vertex meter tag.', 'bad'); return; }
        openRef.current({ code: t.code, method: 'nfc', uid: t.uid });
      },
      () => {},
    ).then((s) => { if (alive) stop = s; else s(); });
    return () => { alive = false; stop(); };
  }, [phase, programming, showToast]);

  const scan = useCallback(async () => {
    try {
      const t = await scanOnce();
      if (!t) return;
      if (!t.code) return showToast('That tag is not a Vertex meter tag.', 'bad');
      openRef.current({ code: t.code, method: 'nfc', uid: t.uid });
    } catch (e) { showToast(e.message, 'bad'); }
  }, [showToast]);

  // deep links: https://vertexqualityhub.com/m/<code> opened from a tag while the app was closed
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    // MainActivity adds ?uid=<chip id> when Android hands us the tag directly (NDEF_DISCOVERED),
    // so a tap with the app closed still counts as an NFC-verified read. Plain links stay 'url'.
    const handle = (url) => {
      const code = codeFromText(url);
      if (!code) return;
      let uid = null;
      try { uid = new URL(url).searchParams.get('uid'); } catch { /* not a full URL */ }
      openRef.current(uid ? { code, method: 'nfc', uid: uid.toUpperCase() } : { code, method: 'url' });
    };
    CapApp.getLaunchUrl().then((r) => r?.url && handle(r.url)).catch(() => {});
    const h = CapApp.addListener('appUrlOpen', ({ url }) => handle(url));
    return () => { h.then((x) => x.remove()); };
  }, [phase]);

  // Android back button
  useEffect(() => {
    const h = CapApp.addListener('backButton', () => {
      if (readingGuard.current?.onBack) return readingGuard.current.onBack();
      if (stack.length > 1) nav.pop(); else CapApp.minimizeApp();
    });
    return () => { h.then((x) => x.remove()); };
  }, [stack.length, nav]);

  const signOut = useCallback(async () => {
    cognitoSignOut();
    await wipeAll();
    setBundle(null);
    setStack([{ name: 'home', key: keySeq.current++ }]);
    setPhase('login');
  }, []);

  const ctx = {
    bundle, setBundle, reloadBundle, online, sync, nav, top, showToast, openMeter, scan, nfc, setNfc,
    contract, contracts, setContractId, readingGuard, signOut, user: bundle?.user,
    onSignedIn: async () => { setPhase('ready'); await reloadBundle({ quiet: false }); runSync(); },
  };

  if (phase === 'boot') return <div className="app" />;
  const showTabs = phase === 'ready' && ['home', 'history', 'settings'].includes(top.name);

  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        {phase === 'login' ? <Login /> : (
          <div key={top.key} className={`screen ${dir === 'back' ? 'back' : ''}`}>
            {top.name === 'home' && <Home />}
            {top.name === 'reading' && <Reading {...top.params} />}
            {top.name === 'history' && <History />}
            {top.name === 'settings' && <Settings />}
            {top.name === 'program' && <ProgramTags />}
          </div>
        )}
        {showTabs && (
          <nav className="tabbar" aria-label="Main">
            <button className={top.name === 'home' ? 'on' : ''} onClick={() => nav.tab('home')}><HomeIcon size={22} />Round</button>
            <button className={top.name === 'history' ? 'on' : ''} onClick={() => nav.tab('history')}>
              <HistoryIcon size={22} />Synced
              {sync.pending + sync.failed > 0 && <span className="badge">{sync.pending + sync.failed}</span>}
            </button>
            <button className="scan-fab" onClick={scan} aria-label="Scan a meter tag"><Nfc size={26} /></button>
            <button onClick={async () => { if (!navigator.onLine) return showToast('No signal - readings are safe on the phone and will sync later.'); showToast('Syncing…'); await runSync({ force: true }); const b = await reloadBundle({ quiet: false }); if (b) showToast('Up to date', 'good'); }}>
              <RefreshCw size={22} className={sync.running ? 'spin' : ''} />Sync
            </button>
            <button className={top.name === 'settings' ? 'on' : ''} onClick={() => nav.tab('settings')}><SettingsIcon size={22} />More</button>
          </nav>
        )}
        {toast && (
          <div key={toast.id} className={`toast ${toast.tone}`} role="status" onClick={() => setToastState(null)}>
            {toast.tone === 'bad' ? <AlertTriangle size={18} color="#ff8f9a" /> : toast.tone === 'good' ? <CheckCircle2 size={18} color="#7ff0b0" /> : <Info size={18} color="#b9bbff" />}
            {toast.text}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}
