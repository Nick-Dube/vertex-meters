import { useEffect, useRef, useState } from 'react';
import { Zap, Flame, Droplets, Thermometer, Fuel, Gauge, Nfc, X, Delete } from 'lucide-react';

export const UTIL = {
  electricity: { label: 'Electricity', color: '#ffc100', Icon: Zap },
  gas: { label: 'Gas', color: '#ff3d85', Icon: Flame },
  water: { label: 'Water', color: '#5b8cff', Icon: Droplets },
  heat: { label: 'Heat', color: '#ff8a4c', Icon: Thermometer },
  oil: { label: 'Oil', color: '#a58bff', Icon: Fuel },
  other: { label: 'Other', color: '#9aa0c6', Icon: Gauge },
};

export function Glyph({ utility, size = 42 }) {
  const u = UTIL[utility] || UTIL.other;
  return (
    <span className="glyph" style={{ width: size, height: size, background: `${u.color}22`, color: u.color }}>
      <u.Icon size={size * 0.48} strokeWidth={2.2} />
    </span>
  );
}

export function NfcPulse({ active = true, size = 150 }) {
  return (
    <div className={`nfc-pulse ${active ? '' : 'idle'}`} style={{ width: size, height: size }} aria-hidden>
      <span /><span /><span />
      <div className="core"><Nfc size={30} color="#fff" /></div>
    </div>
  );
}

export function ProgressRing({ value, total, size = 74, color = '#6c70ff' }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const pct = total ? value / total : 0;
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value} of ${total} read`}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.08)" strokeWidth="8" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="8" fill="none" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset .6s cubic-bezier(.2,.9,.2,1)' }} />
      <text x="50%" y="53%" textAnchor="middle" dominantBaseline="middle" fill="#fff" fontSize={size * 0.22} fontWeight="750">{Math.round(pct * 100)}%</text>
    </svg>
  );
}

/**
 * Mechanical-style register display. Whole-number wheels are dark, decimal wheels red - like the
 * real dial, so engineers can match wheel for wheel. Digits roll into place as they are typed.
 */
export function Odometer({ value = '', digits, decimals, active, accent }) {
  const [intPart, decPart = ''] = String(value).split('.');
  const hasDot = String(value).includes('.');
  const intDigits = intPart.replace(/^$/, '');
  const nInt = Math.max(digits || 5, intDigits.length || 0);
  const nDec = Math.max(decimals || 0, decPart.length, hasDot ? 1 : 0);
  const intCells = Array.from({ length: nInt }, (_, i) => {
    const idx = i - (nInt - intDigits.length);
    return idx >= 0 ? intDigits[idx] : null;
  });
  const decCells = Array.from({ length: nDec }, (_, i) => decPart[i] ?? null);
  const cursorOnDec = hasDot;
  return (
    <div className="odo" style={{ '--accent': accent }}>
      {intCells.map((d, i) => <Wheel key={`i${i}`} d={d} cursor={active && !cursorOnDec && i === nInt - 1 && d == null} />)}
      {nDec > 0 && <div className="dp">.</div>}
      {decCells.map((d, i) => <Wheel key={`d${i}`} d={d} red cursor={active && cursorOnDec && i === decPart.length} />)}
    </div>
  );
}

function Wheel({ d, red, cursor }) {
  const n = d == null ? 0 : Number(d);
  return (
    <div className={`wheel ${red ? 'red' : ''} ${d == null ? 'empty' : ''} ${cursor ? 'cursor' : ''}`}>
      <div className="strip" style={{ transform: `translateY(-${n * 10}%)` }}>
        {Array.from({ length: 10 }, (_, k) => <div key={k}>{k}</div>)}
      </div>
    </div>
  );
}

export function Keypad({ onKey, visible, label, nextLabel = 'Next' }) {
  const keys = ['1', '2', '3', 'back', '4', '5', '6', 'go', '7', '8', '9', '.', '0', 'clear'];
  return (
    <div className={`keypad-wrap ${visible ? '' : 'hidden'}`} aria-hidden={!visible}>
      <div className="keypad-top"><span>{label}</span><button className="link" onClick={() => onKey('hide')}>Hide</button></div>
      <div className="keypad">
        {keys.map((k) => {
          if (k === 'back') return <button key={k} className="key fn" onClick={() => onKey('back')} aria-label="Delete"><Delete size={22} style={{ margin: 'auto' }} /></button>;
          if (k === 'go') return <button key={k} className="key go" onClick={() => onKey('go')}>{nextLabel}</button>;
          if (k === 'clear') return <button key={k} className="key fn" onClick={() => onKey('clear')}>Clear</button>;
          return <button key={k} className="key" onClick={() => onKey(k)}>{k}</button>;
        })}
      </div>
    </div>
  );
}

export function Sheet({ open, onClose, children }) {
  if (!open) return null;
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true"><div className="grab" />{children}</div>
    </>
  );
}

/** Full-screen photo viewer with pinch-zoom and pan (to read small dial digits). */
export function Viewer({ src, onClose }) {
  const [t, setT] = useState({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map());
  const start = useRef(null);
  useEffect(() => { setT({ s: 1, x: 0, y: 0 }); }, [src]);
  if (!src) return null;
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); start.current = { t, pts: new Map(pts.current) }; };
  const move = (e) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s0 = start.current;
    const cur = [...pts.current.values()];
    const old = [...s0.pts.values()];
    if (cur.length >= 2 && old.length >= 2) {
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const s = Math.min(6, Math.max(1, s0.t.s * (dist(cur[0], cur[1]) / dist(old[0], old[1]))));
      setT({ ...s0.t, s });
    } else if (cur.length === 1 && old.length >= 1 && s0.t.s > 1) {
      setT({ ...s0.t, x: s0.t.x + (cur[0].x - old[0].x), y: s0.t.y + (cur[0].y - old[0].y) });
    }
  };
  const up = (e) => { pts.current.delete(e.pointerId); start.current = { t, pts: new Map(pts.current) }; };
  return (
    <div className="viewer" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={() => setT((v) => (v.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }))}>
      <button className="icon-btn close" onClick={onClose} onPointerDown={(e) => e.stopPropagation()} aria-label="Close"><X size={20} /></button>
      <img src={src} alt="Evidence" draggable={false} style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})` }} />
      <div className="hint">Pinch to zoom · double-tap to toggle</div>
    </div>
  );
}

export function Switch({ on, onChange, label }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />;
}

export function ago(iso) {
  if (!iso) return 'never';
  const d = (Date.now() - new Date(iso).getTime()) / 86400000;
  if (d < 1 / 24) return 'just now';
  if (d < 1) return `${Math.round(d * 24)}h ago`;
  if (d < 2) return 'yesterday';
  if (d < 45) return `${Math.round(d)}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const DUE = {
  done: { label: 'Read', cls: 'good' },
  due: { label: 'Due', cls: 'warn' },
  overdue: { label: 'Overdue', cls: 'bad' },
  never: { label: 'First read', cls: 'blue' },
};
