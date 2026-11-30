import { useEffect, useState } from 'react';
import { CloudUpload, CheckCircle2, AlertTriangle, Clock, RefreshCw, Trash2, Flag, WifiOff } from 'lucide-react';
import { useApp } from '../App.jsx';
import { Glyph, ago, Sheet } from '../components/ui.jsx';
import { run, retry, remove } from '../lib/sync.js';
import { photos } from '../lib/store.js';
import { formatNumber, unitDef } from '../shared/units.js';

function Thumb({ uuid }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u;
    photos.get(`${uuid}:thumb`).then((buf) => { if (buf) { u = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' })); setUrl(u); } });
    return () => u && URL.revokeObjectURL(u);
  }, [uuid]);
  return url ? <img className="thumb" src={url} alt="" /> : <div className="thumb" />;
}

function status(it) {
  if (it.status === 'synced' && it.result?.status === 'flagged') return { cls: 'warn', Icon: Flag, label: 'Sent · flagged for review' };
  if (it.status === 'synced') return { cls: 'good', Icon: CheckCircle2, label: 'Sent' };
  if (it.status === 'failed') return { cls: 'bad', Icon: AlertTriangle, label: 'Not sent' };
  if (it.status === 'retry') return { cls: 'warn', Icon: Clock, label: 'Waiting to retry' };
  return { cls: 'blue', Icon: CloudUpload, label: 'Waiting to send' };
}

export default function History() {
  const { sync, online } = useApp();
  const [sel, setSel] = useState(null);
  const items = [...sync.items].reverse();
  const waiting = sync.pending;

  return (
    <>
      <div className="topbar"><h1>Readings on this phone</h1></div>
      <div className="scroll">
        <div className="card between">
          <div>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{waiting ? `${waiting} waiting to send` : 'Everything is sent'}</div>
            <div className="muted" style={{ fontSize: 13.5 }}>{online ? (sync.running ? 'Sending now…' : 'Sends automatically') : <span className="row" style={{ gap: 6 }}><WifiOff size={13} />Offline - sends when you have signal</span>}</div>
          </div>
          <button className="btn small" disabled={!online || sync.running} onClick={() => run({ force: true })}><RefreshCw size={16} className={sync.running ? 'spin' : ''} />Send</button>
        </div>
        {sync.lastError && online && <div className="banner warn" style={{ marginTop: 10 }}><AlertTriangle size={16} />{sync.lastError}</div>}

        <div className="section-title">Last 30 days</div>
        {items.map((it) => {
          const st = status(it);
          return (
            <button key={it.uuid} className="hist" style={{ width: '100%', textAlign: 'left' }} onClick={() => setSel(it)}>
              {it.hasPhoto ? <Thumb uuid={it.uuid} /> : <Glyph utility={it.meta?.utility} size={54} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 650, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.meta?.location || it.meta?.name}</div>
                <div className="muted" style={{ fontSize: 13 }}>{it.values.map((v) => `${formatNumber(v.raw, 3)} ${unitDef(v.unit).short}`).join(' · ')}</div>
                <div className="row" style={{ marginTop: 4, gap: 6 }}><span className={`chip ${st.cls}`} style={{ padding: '2px 8px', fontSize: 11.5 }}><st.Icon size={12} />{st.label}</span><span className="faint" style={{ fontSize: 12 }}>{ago(it.readAt)}</span></div>
              </div>
            </button>
          );
        })}
        {!items.length && <div className="empty">Readings you take appear here until they're safely on Quality Hub.</div>}
      </div>

      <Sheet open={!!sel} onClose={() => setSel(null)}>
        {sel && (
          <>
            <h2>{sel.meta?.location}</h2>
            <p>{sel.meta?.name} · {sel.meta?.ref} · {new Date(sel.readAt).toLocaleString('en-GB')}</p>
            {sel.error && <div className="banner bad" style={{ marginBottom: 10 }}><AlertTriangle size={16} />{sel.error}</div>}
            {sel.result?.status === 'flagged' && <div className="banner warn" style={{ marginBottom: 10 }}><Flag size={16} />Received. The server flagged it for a supervisor to check ({(sel.result.flags || []).join(', ').replace(/_/g, ' ')}).</div>}
            <div className="card">
              {sel.values.map((v) => <div className="kv" key={v.registerId}><span>{v.name}</span><span className="tabular">{formatNumber(v.raw, 3)} {unitDef(v.unit).short}</span></div>)}
              <div className="kv"><span>How</span><span>{sel.method === 'nfc' ? 'NFC tap' : sel.method === 'url' ? 'Tag link' : 'Picked from list'}</span></div>
              {sel.notes && <div className="kv"><span>Notes</span><span>{sel.notes}</span></div>}
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              {(sel.status === 'failed' || sel.status === 'retry') && <button className="btn" style={{ flex: 1 }} onClick={() => { retry(sel.uuid); setSel(null); }}><RefreshCw size={16} />Try again</button>}
              {sel.status !== 'synced' && <button className="btn danger" style={{ flex: 1 }} onClick={() => { if (window.confirm('Delete this reading from the phone? It has NOT been sent.')) { remove(sel.uuid); setSel(null); } }}><Trash2 size={16} />Delete</button>}
              {sel.status === 'synced' && <button className="btn block" onClick={() => setSel(null)}>Close</button>}
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}
