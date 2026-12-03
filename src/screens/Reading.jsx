import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Camera, RotateCcw, Nfc, Link2, Hand, AlertTriangle, Info, CheckCircle2, ClipboardCheck, MapPin, KeyRound,
  ChevronRight, StickyNote, WifiOff, Maximize2,
} from 'lucide-react';
import { useApp } from '../App.jsx';
import { Glyph, Odometer, Keypad, Sheet, Viewer, UTIL, Switch, ago } from '../components/ui.jsx';
import { validateReading } from '../shared/validation.js';
import { toBase, unitDef, formatNumber, BASE_LABEL, DIAL_UNITS } from '../shared/units.js';
import { takeEvidencePhoto, quickLocation, haptic, deviceInfo, uuid } from '../lib/device.js';
import { enqueue } from '../lib/sync.js';
import { kv } from '../lib/store.js';
import { CONFIG } from '../lib/config.js';

const METHOD = {
  nfc: { label: 'NFC tap', Icon: Nfc, cls: 'good' },
  url: { label: 'Tag link', Icon: Link2, cls: 'blue' },
  manual: { label: 'Picked from list', Icon: Hand, cls: 'warn' },
};

export default function Reading({ meterId, method: initialMethod, uid: initialUid }) {
  const { bundle, setBundle, contract, nav, readingGuard, showToast, openMeter, user } = useApp();
  const meter = bundle?.meters.find((m) => m.id === meterId);
  const settings = (bundle?.contracts || []).find((c) => c.id === meter?.contract_id)?.settings || contract?.settings || {};

  const [method, setMethod] = useState(initialMethod || 'manual');
  const [uid, setUid] = useState(initialUid || null);
  const [photo, setPhoto] = useState(null);
  const [values, setValues] = useState({});
  const [active, setActive] = useState(null);
  const [keypad, setKeypad] = useState(false);
  const [notes, setNotes] = useState('');
  const [isReset, setIsReset] = useState(false);
  const [survey, setSurvey] = useState(null);
  const [sheet, setSheet] = useState(null); // 'survey' | 'confirm' | 'discard' | 'more'
  const [viewer, setViewer] = useState(false);
  const [done, setDone] = useState(null);
  const [saving, setSaving] = useState(false);
  const loc = useRef(null);
  const openedAt = useRef(new Date());

  const registers = meter?.registers || [];
  const accent = (UTIL[meter?.utility] || UTIL.other).color;
  const dirty = !!photo || Object.values(values).some((v) => v !== '') || !!survey;

  useEffect(() => { quickLocation().then((l) => { loc.current = l; }); }, []);
  useEffect(() => { if (registers.length && active == null) setActive(registers[0].id); }, [registers, active]);
  // keep the register being typed into visible above the keypad
  useEffect(() => {
    if (!keypad) return;
    const t = setTimeout(() => document.querySelector('.reg.active')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, [keypad, active]);

  // tell App about this screen (same-tag upgrade, unsaved-changes guard, Android back)
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const stateRef = useRef({});
  stateRef.current = { keypad, sheet, viewer, done };
  useEffect(() => {
    readingGuard.current = {
      meterId,
      isDirty: () => dirtyRef.current && !stateRef.current.done,
      onSameTag: ({ method: m, uid: u }) => {
        if (m === 'nfc') { setMethod('nfc'); setUid(u); haptic.tag(); showToast('Tag confirmed - reading will be NFC-verified', 'good'); }
      },
      onBack: () => {
        const s = stateRef.current;
        if (s.viewer) return setViewer(false);
        if (s.sheet) return setSheet(null);
        if (s.keypad) return setKeypad(false);
        if (dirtyRef.current && !s.done) return setSheet('discard');
        nav.pop();
      },
    };
    return () => { readingGuard.current = null; };
  }, [meterId, nav, readingGuard, showToast]);

  const checks = useMemo(() => Object.fromEntries(registers.map((r) => [r.id, validateReading(
    r, meter.history?.[r.id] || [], values[r.id] ?? '', new Date(),
    { highRatio: settings.anomaly_high_ratio, lowRatio: settings.anomaly_low_ratio, isReset },
  )])), [registers, meter, values, isReset, settings]);

  if (!meter) {
    return (
      <>
        <div className="topbar"><button className="icon-btn" onClick={nav.pop} aria-label="Close"><X size={20} /></button><h1>Meter</h1></div>
        <div className="empty">This meter is no longer on your list. Pull to sync and try again.</div>
      </>
    );
  }

  const filled = registers.filter((r) => values[r.id] !== undefined && values[r.id] !== '');
  const warnings = filled.flatMap((r) => (checks[r.id]?.flags || []).filter((f) => f.severity === 'warn').map((f) => ({ ...f, reg: r.name })));
  const photoRequired = meter.photo_required && settings.require_photo !== 0;
  const negative = warnings.some((w) => w.code === 'negative');
  const canSave = filled.length > 0 && (!photoRequired || photo) && !negative && !saving;
  const missing = registers.length - filled.length;
  const m = METHOD[method] || METHOD.manual;

  // ---------------------------------------------------------------- keypad
  const regDisplay = (r) => {
    const s = survey?.registers?.find((x) => x.registerId === r.id);
    return { digits: s?.digits ?? r.digits, decimals: s?.decimals ?? r.decimals };
  };
  const onKey = (k) => {
    haptic.tap();
    if (k === 'hide') return setKeypad(false);
    if (k === 'go') {
      const idx = registers.findIndex((r) => r.id === active);
      const next = registers.slice(idx + 1).find((r) => !values[r.id]) || registers[idx + 1];
      if (next) setActive(next.id); else setKeypad(false);
      return;
    }
    setValues((v) => {
      const cur = v[active] ?? '';
      let nv = cur;
      if (k === 'back') nv = cur.slice(0, -1);
      else if (k === 'clear') nv = '';
      else if (k === '.') nv = cur.includes('.') ? cur : (cur || '0') + '.';
      else {
        const [i, d] = cur.split('.');
        if (d !== undefined && d.length >= 3) return v;
        if (d === undefined && i.length >= 10) return v;
        nv = cur === '0' ? k : cur + k;
      }
      return { ...v, [active]: nv };
    });
  };

  // ---------------------------------------------------------------- photo
  const capture = async () => {
    try {
      const when = new Date();
      const lines = [
        `${meter.name} · ${meter.location || ''}`,
        `${meter.contract_ref} · ${meter.building_code} · ${meter.ref}${meter.serial_number ? ` · S/N ${meter.serial_number}` : ''}`,
        `${when.toLocaleString('en-GB')} · ${user?.name || ''} · ${m.label}${method === 'nfc' && uid ? ' ✓' : ''}`,
      ];
      const p = await takeEvidencePhoto(lines);
      if (!p) return;
      if (photo?.preview) URL.revokeObjectURL(photo.preview);
      setPhoto(p);
      haptic.success();
      if (!filled.length) { setActive(registers[0]?.id); setKeypad(true); }
    } catch (e) {
      showToast(e.message || 'Camera unavailable', 'bad');
    }
  };

  // ---------------------------------------------------------------- save
  const save = async () => {
    setSaving(true);
    try {
      const readAt = new Date().toISOString();
      const item = {
        uuid: uuid(),
        meterId: meter.id,
        readAt,
        method,
        tagUid: uid,
        lat: loc.current?.lat ?? null,
        lng: loc.current?.lng ?? null,
        accuracy: loc.current?.accuracy ?? null,
        capturedOffline: !navigator.onLine,
        device: await deviceInfo(),
        appVersion: CONFIG.appVersion,
        isReset,
        notes: notes.trim() || null,
        values: filled.map((r) => ({ registerId: r.id, raw: Number(values[r.id]), base: toBase(Number(values[r.id]), r), name: r.name, unit: r.dial_unit, consumption: checks[r.id]?.consumption ?? null })),
        survey: survey ? { ...survey, takenAt: readAt } : null,
        meta: { name: meter.name, location: meter.location, building: meter.building_name, utility: meter.utility, ref: meter.ref },
        warnings: warnings.map((w) => w.code),
      };
      await enqueue(item, photo);
      setBundle(await kv.get('bundle'));
      haptic.success();
      setKeypad(false);
      setSheet(null);
      setDone(item);
    } catch (e) {
      showToast(`Could not save: ${e.message}`, 'bad');
    } finally {
      setSaving(false);
    }
  };
  const trySave = () => (warnings.length ? setSheet('confirm') : save());

  // ---------------------------------------------------------------- done
  if (done) {
    const next = (bundle?.meters || [])
      .filter((x) => x.id !== meter.id && x.building_id === meter.building_id && x.active && x.due !== 'done')
      .sort((a, b) => (a.location || '').localeCompare(b.location || ''))
      .slice(0, 3);
    return (
      <>
        <div className="done">
          <div className={`tick ${done.warnings.length ? 'warn' : ''}`}>
            <svg width="56" height="56" viewBox="0 0 56 56"><path className="check-path" d="M14 29l9 9 19-21" stroke="#fff" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <h2>Reading saved</h2>
          <p>{meter.location} · {meter.name}</p>
          <div className="row" style={{ marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
            {done.capturedOffline || !navigator.onLine ? <span className="chip warn"><WifiOff size={13} />Stored on phone - sends when back online</span> : <span className="chip good">Sending to Quality Hub</span>}
            {done.warnings.length > 0 && <span className="chip warn">A supervisor will double-check it</span>}
          </div>
          <div className="card" style={{ width: '100%', marginTop: 20, textAlign: 'left' }}>
            {done.values.map((v) => (
              <div className="kv" key={v.registerId}>
                <span>{v.name}</span>
                <span className="tabular"><b>{formatNumber(v.raw, 3)}</b> {unitDef(v.unit).short}{v.consumption != null && v.consumption >= 0 && <span className="muted"> · {formatNumber(v.consumption, 1)} used</span>}</span>
              </div>
            ))}
          </div>
          {next.length > 0 && (
            <div style={{ width: '100%', marginTop: 18, textAlign: 'left' }}>
              <div className="section-title" style={{ marginTop: 0 }}>Next in {meter.building_name.replace(/^.*~\s*/, '')}</div>
              {next.map((x) => (
                <button key={x.id} className="meter-row" onClick={() => openMeter({ meterId: x.id, method: 'manual' })}>
                  <Glyph utility={x.utility} size={36} />
                  <div className="main"><div className="loc">{x.location}</div><div className="meta">{x.name} · tap its tag to open</div></div>
                  <ChevronRight size={18} className="faint" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div style={{ padding: '0 18px calc(18px + var(--safe-bottom))' }}>
          <button className="btn primary block" onClick={nav.home}>Back to the round</button>
        </div>
      </>
    );
  }

  // ---------------------------------------------------------------- edit
  return (
    <>
      <div className="topbar">
        <button className="icon-btn" onClick={() => (dirty ? setSheet('discard') : nav.pop())} aria-label="Close"><X size={20} /></button>
        <h1>New reading</h1>
        <span className={`chip ${m.cls}`}><m.Icon size={13} />{m.label}{method === 'nfc' && uid && meter.tag_uid && uid === meter.tag_uid ? ' ✓' : ''}</span>
      </div>

      <div className="scroll" style={{ paddingBottom: keypad ? 'calc(330px + var(--safe-bottom))' : 'calc(110px + var(--safe-bottom))' }}>
        <div className="meter-hero" style={{ '--accent': accent }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bld">{meter.building_name}</div>
              <div className="loc">{meter.location || meter.name}</div>
              <div className="nm">{meter.name} · {meter.ref}{meter.serial_number && <> · S/N <span className="tabular">{meter.serial_number}</span></>}</div>
            </div>
            <Glyph utility={meter.utility} size={48} />
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <span className="chip">{meter.frequency}</span>
            <span className="chip">Last read {meter.last_read ? ago(meter.last_read.read_at) : 'never'}</span>
          </div>
          {meter.access_notes && <div className="row muted" style={{ marginTop: 10, fontSize: 14 }}><KeyRound size={15} />{meter.access_notes}</div>}
        </div>

        {method === 'manual' && (
          <div className="banner info" style={{ marginTop: 12 }}><Nfc size={18} /><div>Tap the meter's tag now to confirm you're at the right meter.{settings.require_nfc ? ' Readings without a tap are flagged for review.' : ''}</div></div>
        )}
        {method === 'nfc' && meter.tag_uid && uid && uid !== meter.tag_uid && (
          <div className="banner bad" style={{ marginTop: 12 }}><AlertTriangle size={18} /><div>This tag's chip doesn't match the one registered to this meter. Check you're at {meter.location}; the reading will be flagged.</div></div>
        )}

        {!meter.verified && !meter.survey_pending && (
          <button className={`banner ${survey ? 'good' : 'warn'}`} style={{ marginTop: 12, width: '100%', textAlign: 'left' }} onClick={() => setSheet('survey')}>
            {survey ? <CheckCircle2 size={18} /> : <ClipboardCheck size={18} />}
            <div style={{ flex: 1 }}>
              <b>{survey ? 'Meter details captured' : 'First visit: confirm the meter details'}</b>
              <div style={{ opacity: 0.85 }}>{survey ? 'A supervisor will check them against your photo.' : 'Unit on the dial, multiplier and number of wheels - takes 20 seconds and stops conversion errors for good.'}</div>
            </div>
            <ChevronRight size={18} />
          </button>
        )}

        {/* photo */}
        <button className={`photo-slot ${photo ? 'has' : ''}`} onClick={photo ? () => setViewer(true) : capture}>
          {photo ? (
            <>
              <img src={photo.preview} alt="Evidence" />
              <div className="overlay">
                <span className="chip"><Maximize2 size={13} />Zoom to read</span>
                <span className="chip" onClick={(e) => { e.stopPropagation(); capture(); }}><RotateCcw size={13} />Retake</span>
              </div>
            </>
          ) : (
            <div className="cta">
              <span className="cam"><Camera size={28} /></span>
              <b>Photograph the dial</b>
              <small>{photoRequired ? 'Required - the client sees this photo' : 'Recommended'} · fill the frame with the digits</small>
            </div>
          )}
        </button>

        {/* registers */}
        {registers.map((r) => {
          const c = checks[r.id] || {};
          const u = unitDef(survey?.registers?.find((x) => x.registerId === r.id)?.dial_unit || r.dial_unit);
          const mult = Number(r.multiplier) || 1;
          const disp = regDisplay(r);
          const isActive = active === r.id && keypad;
          const hist = meter.history?.[r.id] || [];
          const last = hist[hist.length - 1];
          const lastDial = last ? last.base / (mult * unitDef(r.dial_unit).factor) : null;
          const baseLabel = BASE_LABEL[unitDef(r.dial_unit).base] || '';
          return (
            <button key={r.id} className={`reg ${isActive ? 'active' : ''}`} style={{ '--accent': accent }} onClick={() => { setActive(r.id); setKeypad(true); }}>
              <div className="head">
                <b>{r.name}{r.reading_type === 'demand' && <span className="muted" style={{ fontWeight: 500 }}> · demand</span>}</b>
                <div className="row" style={{ gap: 6 }}>
                  <span className="unit-tag">{u.short}</span>
                  {mult !== 1 && <span className="mult">×{formatNumber(mult, 4)}</span>}
                </div>
              </div>
              <Odometer value={values[r.id] ?? ''} digits={disp.digits} decimals={disp.decimals} active={isActive} accent={accent} />
              <div className="feedback">
                {(values[r.id] ?? '') === '' ? (
                  <span>{last ? <>Last: <b className="tabular" style={{ color: 'var(--text)' }}>{formatNumber(lastDial, 3)}</b> {unitDef(r.dial_unit).short} · {ago(last.at)}</> : 'No previous reading'}{mult !== 1 && ' · type the dial only, the multiplier is applied for you'}</span>
                ) : (
                  <>
                    {mult !== 1 && c.base != null && <span>Recorded as <b className="tabular" style={{ color: 'var(--text)' }}>{formatNumber(c.base, 1)} {baseLabel}</b> (×{formatNumber(mult, 4)})</span>}
                    {c.consumption != null && c.level !== 'warn' && (
                      <span className="ok">+{formatNumber(c.consumption, 1)} {baseLabel} in {formatNumber(c.days, 0)} days{c.expected && ` · usual ${formatNumber(c.expected.low, 0)}–${formatNumber(c.expected.high, 0)}`}</span>
                    )}
                    {(c.flags || []).filter((f) => f.code !== 'first_read' || hist.length === 0).map((f) => (
                      <div key={f.code} className={`banner ${f.severity === 'warn' ? 'warn' : 'info'}`} style={{ padding: '10px 12px', fontSize: 13.5 }}>
                        {f.severity === 'warn' ? <AlertTriangle size={16} /> : <Info size={16} />}<span>{f.message}</span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </button>
          );
        })}

        <button className="list-btn" style={{ marginTop: 12 }} onClick={() => setSheet('more')}>
          <StickyNote size={18} className="muted" />
          <div className="grow"><b>Notes & meter exchange</b><div className="muted" style={{ fontSize: 13 }}>{notes ? notes.slice(0, 60) : isReset ? 'Marked as replaced / reset' : 'Optional'}</div></div>
          <ChevronRight size={18} className="faint" />
        </button>
        {loc.current && <div className="row faint" style={{ fontSize: 12, marginTop: 10, justifyContent: 'center' }}><MapPin size={12} />Location attached (±{loc.current.accuracy} m)</div>}
      </div>

      {!keypad && (
        <div className="footer-bar">
          <button className="btn primary block" disabled={!canSave} onClick={trySave}>
            {saving ? 'Saving…' : !photo && photoRequired ? 'Take the photo to continue' : filled.length === 0 ? 'Enter the reading' : missing > 0 ? `Save (${missing} register${missing > 1 ? 's' : ''} left blank)` : 'Save reading'}
          </button>
        </div>
      )}
      <Keypad
        visible={keypad}
        onKey={onKey}
        label={registers.find((r) => r.id === active)?.name}
        nextLabel={registers.findIndex((r) => r.id === active) < registers.length - 1 ? 'Next' : 'Done'}
      />

      {/* ---------------- sheets */}
      <Sheet open={sheet === 'confirm'} onClose={() => setSheet(null)}>
        <h2>Double-check the dial</h2>
        <p>This reading looks unusual. If it matches the meter, save it - a supervisor will verify it against your photo.</p>
        {warnings.map((w, i) => <div key={i} className="banner warn" style={{ marginBottom: 8 }}><AlertTriangle size={16} /><div><b>{w.reg}:</b> {w.message}</div></div>)}
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => { setSheet(null); setKeypad(true); }}>Fix it</button>
          <button className="btn primary" style={{ flex: 1.4 }} onClick={save} disabled={saving}>It's right - save</button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'discard'} onClose={() => setSheet(null)}>
        <h2>Discard this reading?</h2>
        <p>The photo and numbers you entered will be lost.</p>
        <div className="row">
          <button className="btn" style={{ flex: 1 }} onClick={() => setSheet(null)}>Keep editing</button>
          <button className="btn danger" style={{ flex: 1 }} onClick={() => { readingGuard.current = null; nav.pop(); }}>Discard</button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)}>
        <h2>Notes</h2>
        <textarea className="input" rows={3} placeholder="e.g. display faulty, reading estimated from photo, access issue…" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="between" style={{ marginTop: 18 }}>
          <div><b>Meter replaced / reset</b><div className="muted" style={{ fontSize: 13 }}>Starts a new baseline - no usage is calculated from the last reading.</div></div>
          <Switch on={isReset} onChange={setIsReset} label="Meter replaced or reset" />
        </div>
        <button className="btn primary block" style={{ marginTop: 18 }} onClick={() => setSheet(null)}>Done</button>
      </Sheet>

      <SurveySheet open={sheet === 'survey'} meter={meter} value={survey} onClose={() => setSheet(null)} onSave={(s) => { setSurvey(s); setSheet(null); if (!photo) capture(); }} />
      {viewer && <Viewer src={photo?.preview} onClose={() => setViewer(false)} />}
    </>
  );
}

const UNIT_CHOICES = {
  electricity: ['kWh', 'MWh', 'kVA', 'kW', 'kvarh', 'TBC'],
  gas: ['m3', 'ft3', '100ft3', 'TBC'],
  water: ['m3', 'litres', 'TBC'],
  heat: ['kWh', 'MWh', 'TBC'],
  oil: ['litres', 'TBC'],
  other: Object.keys(DIAL_UNITS),
};
const MULTS = [1, 10, 20, 40, 50, 80, 100, 200, 400];

function SurveySheet({ open, meter, value, onClose, onSave }) {
  const init = () => value || {
    serial_ok: true,
    serial_seen: meter.serial_number || '',
    notes: '',
    registers: meter.registers.map((r) => ({ registerId: r.id, name: r.name, dial_unit: r.dial_unit, multiplier: Number(r.multiplier) || 1, digits: r.digits ?? 6, decimals: r.decimals ?? 1 })),
  };
  const [s, setS] = useState(init);
  useEffect(() => { if (open) setS(init()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const setReg = (i, k, v) => setS((x) => ({ ...x, registers: x.registers.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  const units = UNIT_CHOICES[meter.utility] || UNIT_CHOICES.other;
  return (
    <Sheet open={open} onClose={onClose}>
      <h2>What does the meter show?</h2>
      <p>Look at the meter face, not the register. Your answers go to a supervisor with your photo before they change anything.</p>
      {s.registers.map((r, i) => (
        <div key={r.registerId} className="card" style={{ marginBottom: 10 }}>
          {s.registers.length > 1 && <b style={{ display: 'block', marginBottom: 8 }}>{r.name}</b>}
          <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>Unit printed on the dial</div>
          <div className="options">{units.map((u) => <button key={u} className={`opt ${r.dial_unit === u ? 'on' : ''}`} onClick={() => setReg(i, 'dial_unit', u)}>{DIAL_UNITS[u].short}</button>)}</div>
          <div className="muted" style={{ fontSize: 13, margin: '14px 0 6px' }}>Multiplier on the label (e.g. "×40", "CT 200/5" = ×40)</div>
          <div className="options">
            {MULTS.map((x) => <button key={x} className={`opt ${Number(r.multiplier) === x ? 'on' : ''}`} onClick={() => setReg(i, 'multiplier', x)}>×{x}</button>)}
            <input className="input" style={{ width: 110, height: 44 }} inputMode="decimal" placeholder="Other" value={MULTS.includes(Number(r.multiplier)) ? '' : r.multiplier} onChange={(e) => setReg(i, 'multiplier', e.target.value.replace(/[^0-9.]/g, ''))} />
          </div>
          <div className="between" style={{ marginTop: 14 }}>
            <span className="muted" style={{ fontSize: 13 }}>Black / white wheels</span>
            <Stepper value={r.digits} min={3} max={10} onChange={(v) => setReg(i, 'digits', v)} />
          </div>
          <div className="between" style={{ marginTop: 10 }}>
            <span className="muted" style={{ fontSize: 13 }}>Red / decimal wheels</span>
            <Stepper value={r.decimals} min={0} max={3} onChange={(v) => setReg(i, 'decimals', v)} />
          </div>
        </div>
      ))}
      <div className="card">
        <div className="between"><span>Serial number matches <b className="tabular">{meter.serial_number || '(none recorded)'}</b></span><Switch on={s.serial_ok} onChange={(v) => setS((x) => ({ ...x, serial_ok: v }))} label="Serial matches" /></div>
        {!s.serial_ok && <input className="input" style={{ marginTop: 10 }} placeholder="Serial on the meter" value={s.serial_seen} onChange={(e) => setS((x) => ({ ...x, serial_seen: e.target.value }))} />}
        <textarea className="input" rows={2} style={{ marginTop: 10 }} placeholder="Anything else? (e.g. CT ratio 400/5 on label)" value={s.notes} onChange={(e) => setS((x) => ({ ...x, notes: e.target.value }))} />
      </div>
      <button className="btn primary block" style={{ marginTop: 14 }} onClick={() => onSave({ ...s, registers: s.registers.map((r) => ({ ...r, multiplier: Number(r.multiplier) || 1 })) })}>Save meter details</button>
    </Sheet>
  );
}

function Stepper({ value, min, max, onChange }) {
  return (
    <span className="stepper">
      <button onClick={() => onChange(Math.max(min, Number(value) - 1))} aria-label="Fewer">−</button>
      <b>{value}</b>
      <button onClick={() => onChange(Math.min(max, Number(value) + 1))} aria-label="More">+</button>
    </span>
  );
}
