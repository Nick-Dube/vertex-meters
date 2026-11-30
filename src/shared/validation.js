// Reading validation - runs live in the app as the engineer types, and again on the server
// (authoritative) when the reading is submitted. Identical copy: app/src/shared/validation.js
//
// The checks target the real-world mistakes seen on the RMG spreadsheet:
//   * multiplier applied by the engineer (or ignored)          -> 'multiplier'
//   * ft3 vs m3 confusion on gas / water                        -> 'unit'
//   * red decimal wheel included / dropped                      -> 'decimal_shift'
//   * digits mistyped                                           -> 'backwards', 'high', 'low'
import { toBase, rolloverBase, unitDef, formatNumber, BASE_LABEL } from './units.js';

const DAY = 86400000;

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function near(ratio, target, tol = 0.06) {
  return Math.abs(ratio - target) / target <= tol;
}

/** Typical daily consumption from history (median of recent intervals). */
export function typicalDailyRate(history, register) {
  const roll = rolloverBase(register);
  const rates = [];
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1];
    const b = history[i];
    if (b.reset) continue;
    const days = (new Date(b.at) - new Date(a.at)) / DAY;
    if (days < 0.5) continue;
    let c = b.base - a.base;
    if (c < 0 && roll) c += roll;
    if (c < 0) continue;
    rates.push(c / days);
  }
  return { rate: median(rates.slice(-6)), samples: rates.length };
}

/**
 * @param register  { dial_unit, multiplier, digits, reading_type }
 * @param history   previous values for THIS register, oldest first: [{ at, base, reset }]
 * @param raw       value as shown on the dial
 * @param at        when the reading is being taken
 * @param opts      { highRatio, lowRatio, isReset }
 */
export function validateReading(register, history, raw, at = new Date(), opts = {}) {
  const highRatio = Number(opts.highRatio ?? 2.5);
  const lowRatio = Number(opts.lowRatio ?? 0.3);
  const flags = [];
  const add = (code, severity, message) => flags.push({ code, severity, message });

  const u = unitDef(register.dial_unit);
  const unitLabel = BASE_LABEL[u.base] || u.short;
  const value = Number(raw);
  const result = { base: null, prev: null, consumption: null, days: null, dailyRate: null, typical: null, expected: null, flags, level: 'ok' };

  if (raw === '' || raw == null || Number.isNaN(value)) {
    result.level = 'empty';
    return result;
  }
  if (value < 0) {
    add('negative', 'warn', 'Meter readings cannot be negative.');
  }

  const base = toBase(value, register);
  result.base = base;
  if (!u.base) add('unit_tbc', 'info', 'The unit for this register is still to be confirmed - the value will be stored as read.');

  const prev = history.length ? history[history.length - 1] : null;
  if (!prev) {
    add('first_read', 'info', 'First reading for this register - nothing to compare against yet.');
    return finish(result);
  }
  result.prev = prev;
  const days = Math.max((new Date(at) - new Date(prev.at)) / DAY, 0);
  result.days = days;

  // ---------------------------------------------------------------- demand registers
  if (register.reading_type === 'demand') {
    const maxPrev = Math.max(...history.map((h) => h.base));
    if (maxPrev > 0 && base > maxPrev * 1.5) {
      add('demand_high', 'warn', `Higher than any previous demand reading (max ${formatNumber(maxPrev, 1)} ${unitLabel}).`);
    }
    return finish(result);
  }

  // ---------------------------------------------------------------- mistake signatures (raw vs previous raw)
  const unitFactor = toBase(1, register) || 1;
  const prevRaw = prev.base / unitFactor;
  const mult = Number(register.multiplier ?? 1) || 1;
  if (prevRaw >= 10 && value > 0 && !opts.isReset) {
    const r = value / prevRaw;
    if (mult > 1 && near(r, mult)) {
      add('multiplier', 'warn', `This looks ${formatNumber(mult)}× the last reading. Enter the number exactly as shown on the dial - the ×${formatNumber(mult)} multiplier is applied automatically.`);
    } else if (near(r, 10) || near(r, 100)) {
      add('decimal_shift', 'warn', 'This is about 10× (or 100×) the last reading. Have you included the red decimal wheel(s) as whole numbers?');
    } else if (near(r, 0.1) || near(r, 0.01)) {
      add('decimal_shift', 'warn', 'This is about a tenth of the last reading. Have you missed a digit or put the decimal point in the wrong place?');
    } else if ((register.dial_unit === 'm3' || register.dial_unit === 'ft3' || register.dial_unit === '100ft3') && (near(r, 35.315, 0.08) || near(r, 1 / 35.315, 0.08))) {
      add('unit', 'warn', 'The jump matches the cubic feet ↔ cubic metres ratio. Check the unit printed on the dial.');
    }
  }

  // ---------------------------------------------------------------- consumption
  let consumption = base - prev.base;
  if (opts.isReset) {
    add('reset', 'info', 'Marked as meter replaced / reset - no consumption is calculated across this reading.');
    return finish(result);
  }
  if (consumption < 0) {
    const roll = rolloverBase(register);
    if (roll && prev.base > roll * 0.8 && base < roll * 0.2) {
      consumption += roll;
      add('rollover', 'info', `The dial has rolled over past ${formatNumber(Math.pow(10, register.digits) - 1)} - consumption calculated across the roll-over.`);
    } else {
      add('backwards', 'warn', `Lower than the last reading (${formatNumber(prev.base / unitFactor, 2)} on ${new Date(prev.at).toLocaleDateString('en-GB')}). Check the digits, or tick "Meter replaced / reset".`);
      result.consumption = consumption;
      return finish(result);
    }
  }
  result.consumption = consumption;
  if (days >= 0.5) result.dailyRate = consumption / days;

  const { rate: typical, samples } = typicalDailyRate(history, register);
  result.typical = typical;
  if (typical != null && samples >= 2 && days >= 0.5) {
    result.expected = { low: typical * days * lowRatio, mid: typical * days, high: typical * days * highRatio };
    const ratio = typical > 0 ? result.dailyRate / typical : (result.dailyRate > 0 ? Infinity : 1);
    result.ratio = ratio;
    if (typical > 0 && ratio > highRatio && !flags.some((f) => f.severity === 'warn')) {
      add('high', 'warn', `About ${ratio === Infinity ? 'many' : formatNumber(ratio, 1)}× the usual daily use. Please double-check the reading.`);
    } else if (typical > 0 && ratio < lowRatio && consumption > 0 && !flags.some((f) => f.severity === 'warn')) {
      add('low', 'warn', `Only ${formatNumber(ratio * 100)}% of the usual daily use. Please double-check the reading.`);
    }
  }
  if (consumption === 0 && days >= 1) {
    add('zero', 'info', 'No consumption since the last reading.');
  }
  return finish(result);
}

function finish(result) {
  result.level = result.flags.some((f) => f.severity === 'warn') ? 'warn' : result.flags.length ? 'info' : 'ok';
  return result;
}
