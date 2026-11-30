import { useMemo, useState } from 'react';
import { ArrowLeft, Nfc, CheckCircle2, Lock, Search, AlertTriangle, Loader2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useApp } from '../App.jsx';
import { Glyph, NfcPulse, Sheet, Switch } from '../components/ui.jsx';
import { writeTag } from '../lib/nfc.js';
import { tagUrl } from '../lib/config.js';
import { api } from '../lib/api.js';
import { haptic } from '../lib/device.js';

/**
 * Supervisor tool: write each meter's branded NTAG213 and bind the chip UID to the meter.
 * Pre-encoded tags from the supplier (Register > Tag encoding CSV) only need the "Register chip" step:
 * tap once, the app reads the code + UID and binds it.
 */
export default function ProgramTags() {
  const { bundle, contract, nav, online, reloadBundle } = useApp();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [lock, setLock] = useState(false);
  const [state, setState] = useState({ step: 'idle' });
  const android = Capacitor.getPlatform() === 'android';

  const meters = useMemo(() => (bundle?.meters || [])
    .filter((m) => m.contract_id === contract?.id && m.active)
    .filter((m) => !q || `${m.location} ${m.name} ${m.ref} ${m.building_name}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => !!a.tag_uid - !!b.tag_uid || a.building_name.localeCompare(b.building_name)), [bundle, contract, q]);

  const program = async () => {
    setState({ step: 'write', prompt: 'Getting ready…' });
    try {
      const res = await writeTag(sel.tag_code, { lock: android && lock, onPrompt: (p) => setState({ step: 'write', prompt: p }) });
      setState({ step: 'save', prompt: 'Registering the chip…' });
      await api('/api/meters/tags/assign', { method: 'POST', body: { meterId: sel.id, tagCode: sel.tag_code, tagUid: res.uid, locked: res.locked } });
      haptic.success();
      setState({ step: 'ok', uid: res.uid, locked: res.locked });
      reloadBundle();
    } catch (e) {
      haptic.warning();
      setState({ step: 'error', error: e.message });
    }
  };

  return (
    <>
      <div className="topbar">
        <button className="icon-btn" onClick={nav.pop} aria-label="Back"><ArrowLeft size={20} /></button>
        <h1>Program tags</h1>
      </div>
      <div className="scroll">
        {!online && <div className="banner warn"><AlertTriangle size={16} />Programming needs signal so the chip can be registered straight away.</div>}
        <div className="search" style={{ marginTop: 0 }}>
          <Search size={18} />
          <input className="input" placeholder="Find a meter" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div style={{ marginTop: 12 }}>
          {meters.map((m) => (
            <button key={m.id} className="meter-row" onClick={() => { setSel(m); setState({ step: 'idle' }); }}>
              <Glyph utility={m.utility} />
              <div className="main"><div className="loc">{m.location}</div><div className="meta">{m.building_name} · {m.name} · {m.ref}</div></div>
              {m.tag_uid ? <span className="chip good"><CheckCircle2 size={13} />Fitted</span> : <span className="chip">No tag</span>}
            </button>
          ))}
        </div>
      </div>

      <Sheet open={!!sel} onClose={() => state.step !== 'write' && setSel(null)}>
        {sel && (
          <>
            <h2>{sel.location}</h2>
            <p>{sel.building_name} · {sel.name} · {sel.ref}</p>
            <div className="card">
              <div className="kv"><span>Tag code</span><span className="tabular" style={{ fontSize: 13 }}>{sel.tag_code}</span></div>
              <div className="kv"><span>Writes</span><span style={{ fontSize: 12, wordBreak: 'break-all', textAlign: 'right' }}>{tagUrl(sel.tag_code)}</span></div>
              {sel.tag_uid && <div className="kv"><span>Current chip</span><span className="tabular">{sel.tag_uid}</span></div>}
            </div>
            {android && (
              <div className="between" style={{ marginTop: 14 }}>
                <div><b className="row" style={{ gap: 6 }}><Lock size={15} />Lock tag after writing</b><div className="muted" style={{ fontSize: 13 }}>Permanent - stops anyone rewriting it. Do this once you're happy it's in the right place.</div></div>
                <Switch on={lock} onChange={setLock} label="Lock tag" />
              </div>
            )}

            {state.step === 'idle' && <button className="btn primary block" style={{ marginTop: 16 }} disabled={!online} onClick={program}><Nfc size={18} />{sel.tag_uid ? 'Replace tag' : 'Write tag'}</button>}
            {(state.step === 'write' || state.step === 'save') && (
              <div style={{ display: 'grid', placeItems: 'center', marginTop: 12 }}>
                {state.step === 'write' ? <NfcPulse size={130} /> : <Loader2 className="spin" size={36} />}
                <p style={{ marginTop: 10, textAlign: 'center', color: 'var(--text)', fontWeight: 600 }}>{state.prompt}</p>
              </div>
            )}
            {state.step === 'ok' && (
              <div className="banner good" style={{ marginTop: 14 }}><CheckCircle2 size={18} /><div><b>Tag written and registered.</b><div>Chip {state.uid}{state.locked ? ' · locked' : ''}. Fix it on or next to the meter.</div></div></div>
            )}
            {state.step === 'error' && (
              <>
                <div className="banner bad" style={{ marginTop: 14 }}><AlertTriangle size={18} />{state.error}</div>
                <button className="btn block" style={{ marginTop: 10 }} onClick={program}>Try again</button>
              </>
            )}
            {state.step === 'ok' && <button className="btn block" style={{ marginTop: 10 }} onClick={() => setSel(null)}>Next meter</button>}
          </>
        )}
      </Sheet>
    </>
  );
}
