import { useEffect, useState } from 'react';
import { Nfc, Tags, LogOut, RefreshCw, Info, ChevronRight, ScanLine } from 'lucide-react';
import { useApp } from '../App.jsx';
import { kv } from '../lib/store.js';
import { scanOnce, openNfcSettings } from '../lib/nfc.js';
import { CONFIG } from '../lib/config.js';
import { ago, Sheet } from '../components/ui.jsx';

export default function Settings() {
  const { user, contract, bundle, nfc, nav, signOut, reloadBundle, sync, showToast, online } = useApp();
  const [bundleAt, setBundleAt] = useState(null);
  const [test, setTest] = useState(null);
  const [confirmOut, setConfirmOut] = useState(false);
  useEffect(() => { kv.get('bundleAt').then(setBundleAt); }, [bundle]);

  const testTag = async () => {
    try { const t = await scanOnce(); if (t) setTest(t); } catch (e) { showToast(e.message, 'bad'); }
  };

  return (
    <>
      <div className="topbar"><h1>More</h1></div>
      <div className="scroll">
        <div className="card">
          <div style={{ fontWeight: 700, fontSize: 18 }}>{user?.name}</div>
          <div className="muted" style={{ fontSize: 14 }}>{user?.email}</div>
          <div className="kv" style={{ marginTop: 8 }}><span>Contract</span><span>{contract ? `${contract.ref} · ${contract.name}` : '–'}</span></div>
          <div className="kv"><span>Meters on phone</span><span>{bundle?.meters.length ?? 0}</span></div>
          <div className="kv"><span>Meter list updated</span><span>{bundleAt ? ago(bundleAt) : 'never'}</span></div>
          <div className="kv"><span>NFC</span><span>{nfc === 'ok' ? 'Ready' : nfc === 'disabled' ? <button className="link" onClick={openNfcSettings}>Off - turn on</button> : 'Not available'}</span></div>
        </div>

        <div className="section-title">Tools</div>
        <button className="list-btn" disabled={!online} onClick={async () => { const b = await reloadBundle({ quiet: false }); if (b) showToast('Meter list updated', 'good'); }}>
          <RefreshCw size={20} /><div className="grow"><b>Update meter list</b><div className="muted" style={{ fontSize: 13 }}>Normally automatic every 15 minutes</div></div><ChevronRight size={18} className="faint" />
        </button>
        <button className="list-btn" onClick={testTag}>
          <ScanLine size={20} /><div className="grow"><b>Test a tag</b><div className="muted" style={{ fontSize: 13 }}>See what's encoded on any tag</div></div><ChevronRight size={18} className="faint" />
        </button>
        {user?.isStaff && (
          <button className="list-btn" onClick={() => nav.push('program')}>
            <Tags size={20} /><div className="grow"><b>Program tags</b><div className="muted" style={{ fontSize: 13 }}>Write a meter's tag and register its chip</div></div><ChevronRight size={18} className="faint" />
          </button>
        )}

        <div className="section-title">Account</div>
        <button className="list-btn" onClick={() => setConfirmOut(true)}>
          <LogOut size={20} color="#ff8f9a" /><div className="grow"><b>Sign out</b></div>
        </button>
        <p className="faint row" style={{ fontSize: 12, justifyContent: 'center', marginTop: 24 }}><Info size={13} />Vertex Meters {CONFIG.appVersion}</p>
      </div>

      <Sheet open={!!test} onClose={() => setTest(null)}>
        <h2><Nfc size={20} style={{ verticalAlign: -3 }} /> Tag contents</h2>
        <div className="card">
          <div className="kv"><span>Meter code</span><span className="tabular">{test?.code || 'Not a meter tag'}</span></div>
          <div className="kv"><span>Chip UID</span><span className="tabular">{test?.uid || '–'}</span></div>
          {test?.raw?.map((r, i) => <div className="kv" key={i}><span>Record {i + 1}</span><span style={{ wordBreak: 'break-all', textAlign: 'right' }}>{r}</span></div>)}
          {test?.code && <div className="kv"><span>On your list</span><span>{bundle?.meters.find((m) => m.tag_code === test.code)?.location || 'No'}</span></div>}
        </div>
      </Sheet>

      <Sheet open={confirmOut} onClose={() => setConfirmOut(false)}>
        <h2>Sign out?</h2>
        <p>{sync.pending + sync.failed > 0 ? `${sync.pending + sync.failed} reading(s) have NOT been sent yet and will be deleted from this phone.` : 'Your readings are all sent.'}</p>
        <div className="row">
          <button className="btn" style={{ flex: 1 }} onClick={() => setConfirmOut(false)}>Cancel</button>
          <button className="btn danger" style={{ flex: 1 }} disabled={sync.pending + sync.failed > 0 && online && sync.running} onClick={signOut}>Sign out</button>
        </div>
      </Sheet>
    </>
  );
}
