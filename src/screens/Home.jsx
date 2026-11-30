import { useMemo, useState } from 'react';
import { Search, ChevronRight, WifiOff, CloudUpload, AlertTriangle, Nfc, ScanLine } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useApp } from '../App.jsx';
import { Glyph, NfcPulse, ProgressRing, ago, DUE } from '../components/ui.jsx';
import { openNfcSettings } from '../lib/nfc.js';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const { bundle, contract, contracts, setContractId, online, sync, nav, openMeter, scan, nfc, user } = useApp();
  const [q, setQ] = useState('');
  const [view, setView] = useState('todo');
  const [building, setBuilding] = useState('all');
  const ios = Capacitor.getPlatform() === 'ios';

  const meters = useMemo(() => (bundle?.meters || []).filter((m) => m.contract_id === contract?.id && m.active), [bundle, contract]);
  const stats = useMemo(() => ({
    total: meters.length,
    done: meters.filter((m) => m.due === 'done').length,
    overdue: meters.filter((m) => m.due === 'overdue').length,
  }), [meters]);

  const buildings = useMemo(() => {
    const ids = [...new Set(meters.map((m) => m.building_id))];
    return ids.map((id) => {
      const ms = meters.filter((m) => m.building_id === id);
      return { id, name: ms[0].building_name, todo: ms.filter((m) => m.due !== 'done').length };
    }).sort((a, b) => b.todo - a.todo || a.name.localeCompare(b.name));
  }, [meters]);

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const order = { overdue: 0, never: 1, due: 2, done: 3 };
    return meters
      .filter((m) => (view === 'todo' ? m.due !== 'done' : view === 'done' ? m.due === 'done' : true))
      .filter((m) => building === 'all' || m.building_id === building)
      .filter((m) => !qq || `${m.name} ${m.location} ${m.ref} ${m.serial_number || ''} ${m.building_name}`.toLowerCase().includes(qq))
      .sort((a, b) => (order[a.due] ?? 9) - (order[b.due] ?? 9) || (a.location || '').localeCompare(b.location || ''));
  }, [meters, view, building, q]);

  const groups = useMemo(() => {
    const g = new Map();
    for (const m of list) {
      if (!g.has(m.building_id)) g.set(m.building_id, { name: m.building_name, meters: [] });
      g.get(m.building_id).meters.push(m);
    }
    return [...g.values()];
  }, [list]);

  const first = (user?.name || '').split(' ')[0];
  const pillClass = !online ? 'offline' : sync.failed ? 'error' : '';

  return (
    <>
      <div className="home-head">
        <div className="who">
          <div className="hello">{greeting()}{first ? ',' : ''}</div>
          <div className="name">{first || 'Vertex Meters'}</div>
        </div>
        <button className={`sync-pill ${pillClass}`} onClick={() => nav.tab('history')}>
          <span className="dot" />
          {!online ? <><WifiOff size={14} />Offline</> : sync.running ? <><CloudUpload size={14} />Syncing</> : 'Online'}
          {sync.pending > 0 && <span className="faint">· {sync.pending} to send</span>}
        </button>
      </div>

      <div className="scroll">
        {contracts.length > 1 && (
          <div className="chips" style={{ marginTop: 14 }}>
            {contracts.map((c) => <button key={c.id} className={`chip ${c.id === contract?.id ? 'on' : ''}`} onClick={() => setContractId(c.id)}>{c.ref} · {c.name}</button>)}
          </div>
        )}

        <button className="hero" style={{ display: 'block', width: '100%', textAlign: 'left' }} onClick={scan}>
          <h2>{ios ? 'Tap to scan a meter' : 'Hold the phone to a meter tag'}</h2>
          <p>{ios ? 'Then hold the top of the iPhone near the tag.' : 'The meter opens instantly - no searching, no typing the wrong meter.'}</p>
          <div className="row" style={{ marginTop: 14, gap: 8 }}>
            <span className="chip blue"><Nfc size={14} />NFC {ios ? 'ready' : 'listening'}</span>
            {!online && <span className="chip warn"><WifiOff size={13} />Works offline</span>}
          </div>
          <div className="pulse"><NfcPulse active={nfc === 'ok'} /></div>
        </button>

        {nfc === 'disabled' && (
          <div className="banner warn" style={{ marginTop: 12 }}>
            <AlertTriangle size={18} />
            <div>NFC is switched off. <button className="link" onClick={openNfcSettings}>Turn it on</button> to tap meter tags.</div>
          </div>
        )}
        {sync.failed > 0 && (
          <button className="banner bad" style={{ marginTop: 12, width: '100%', textAlign: 'left' }} onClick={() => nav.tab('history')}>
            <AlertTriangle size={18} /><div>{sync.failed} reading{sync.failed > 1 ? 's' : ''} could not be sent. Tap to see why.</div>
          </button>
        )}
        {sync.authExpired && (
          <div className="banner warn" style={{ marginTop: 12 }}><AlertTriangle size={18} /><div>Your sign-in has expired. Readings are safe on the phone - sign in again from More to send them.</div></div>
        )}

        {meters.length > 0 ? (
          <>
            <div className="card round" style={{ marginTop: 14 }}>
              <ProgressRing value={stats.done} total={stats.total} />
              <div style={{ flex: 1 }}>
                <div className="big tabular">{stats.done}<span className="muted" style={{ fontSize: 18 }}> / {stats.total}</span></div>
                <div className="sub">meters read in their current cycle</div>
                {stats.overdue > 0 && <div style={{ marginTop: 6 }}><span className="chip bad">{stats.overdue} overdue</span></div>}
              </div>
            </div>

            <div className="search">
              <Search size={18} />
              <input className="input" placeholder="Find a meter, room or serial" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>

            <div className="chips" style={{ marginTop: 12 }}>
              {[['todo', 'To read'], ['all', 'All'], ['done', 'Done']].map(([k, l]) => <button key={k} className={`chip ${view === k ? 'on' : ''}`} onClick={() => setView(k)}>{l}</button>)}
              <span style={{ width: 1, background: 'var(--line-2)', margin: '4px 2px' }} />
              <button className={`chip ${building === 'all' ? 'on' : ''}`} onClick={() => setBuilding('all')}>All buildings</button>
              {buildings.map((b) => (
                <button key={b.id} className={`chip ${building === b.id ? 'on' : ''}`} onClick={() => setBuilding(b.id)}>
                  {b.name.replace(/^.*~\s*/, '')}{b.todo > 0 && <span className="faint"> {b.todo}</span>}
                </button>
              ))}
            </div>

            {groups.map((g) => (
              <div className="bgroup" key={g.name}>
                <h3><span>{g.name}</span><span>{g.meters.length}</span></h3>
                {g.meters.map((m) => (
                  <button key={m.id} className="meter-row" onClick={() => openMeter({ meterId: m.id, method: 'manual' })}>
                    <Glyph utility={m.utility} />
                    <div className="main">
                      <div className="loc">{m.location || m.name}</div>
                      <div className="meta">{m.name} · {m.ref} · {m.last_read ? ago(m.last_read.read_at) : 'never read'}</div>
                    </div>
                    <span className={`chip ${DUE[m.due]?.cls || ''}`}>{DUE[m.due]?.label || m.due}</span>
                    <ChevronRight size={18} className="faint" />
                  </button>
                ))}
              </div>
            ))}
            {!groups.length && <div className="empty">{view === 'todo' ? 'Everything on this round is read. Nice work.' : 'No meters match.'}</div>}
          </>
        ) : (
          <div className="empty">
            <ScanLine size={30} style={{ marginBottom: 8 }} />
            <div>{bundle ? 'No meters are assigned to your contracts yet.' : online ? 'Loading your meters…' : 'Connect once to download your meter list - after that the app works without signal.'}</div>
          </div>
        )}
      </div>
    </>
  );
}
