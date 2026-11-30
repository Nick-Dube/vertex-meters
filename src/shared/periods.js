// Shared period maths: reading cycles (due / overdue) and comparison buckets
// (calendar / financial / contract years, quarters, meteorological seasons).
// Identical copy lives in the app at app/src/shared/periods.js.

const DAY = 86400000;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const SEASONS = ['Winter', 'Spring', 'Summer', 'Autumn'];

// ------------------------------------------------------------------ reading cycles
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfIsoWeek(d) {
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - dow);
  return x;
}
const FORTNIGHT_ANCHOR = new Date(2024, 0, 1); // a Monday

/** Current reading cycle for a frequency: { start, end, label }. Local time. */
export function cycleBounds(frequency, at = new Date()) {
  const d = new Date(at);
  if (frequency === 'weekly' || frequency === 'fortnightly') {
    let start = startOfIsoWeek(d);
    if (frequency === 'fortnightly') {
      const weeks = Math.floor((start - FORTNIGHT_ANCHOR) / (7 * DAY));
      if (weeks % 2 !== 0) start = new Date(start.getTime() - 7 * DAY);
    }
    const end = new Date(start);
    end.setDate(end.getDate() + (frequency === 'weekly' ? 7 : 14));
    const lastDay = new Date(end.getTime() - DAY);
    return { start, end, label: `${start.getDate()} ${MONTHS[start.getMonth()]} – ${lastDay.getDate()} ${MONTHS[lastDay.getMonth()]}` };
  }
  if (frequency === 'quarterly') {
    const q = Math.floor(d.getMonth() / 3);
    const start = new Date(d.getFullYear(), q * 3, 1);
    const end = new Date(d.getFullYear(), q * 3 + 3, 1);
    return { start, end, label: `Q${q + 1} ${d.getFullYear()}` };
  }
  const start = new Date(d.getFullYear(), d.getMonth(), 1);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return { start, end, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` };
}

export function previousCycleStart(frequency, at = new Date()) {
  const { start } = cycleBounds(frequency, at);
  return cycleBounds(frequency, new Date(start.getTime() - DAY)).start;
}

/**
 * done     – read within the current cycle
 * due      – not yet read this cycle, but the previous cycle was covered
 * overdue  – the previous cycle was missed too (or never read)
 */
export function dueStatus(frequency, lastReadAt, at = new Date()) {
  const { start, end } = cycleBounds(frequency, at);
  if (lastReadAt) {
    const t = new Date(lastReadAt);
    if (t >= start) return { status: 'done', cycleStart: start, cycleEnd: end };
    if (t >= previousCycleStart(frequency, at)) return { status: 'due', cycleStart: start, cycleEnd: end };
  }
  return { status: lastReadAt ? 'overdue' : 'never', cycleStart: start, cycleEnd: end };
}

// ------------------------------------------------------------------ month keys
export function monthKey(d) {
  const x = new Date(d);
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function parseMonthKey(k) {
  const [y, m] = k.split('-').map(Number);
  return { y, m }; // m = 1..12
}
export function monthKeyAdd(k, n) {
  const { y, m } = parseMonthKey(k);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export function monthRange(fromKey, toKey) {
  const out = [];
  for (let k = fromKey; k <= toKey; k = monthKeyAdd(k, 1)) out.push(k);
  return out;
}

// ------------------------------------------------------------------ comparison buckets
/**
 * Map a month to its "year series" under a basis:
 *   calendar  – Jan..Dec
 *   fy        – financial year starting fyStartMonth (UK public sector: April)
 *   contract  – contract years from contractStart (Year 1, Year 2 ...; earlier months = "Pre-contract")
 * Returns { seriesKey, seriesLabel, idx } where idx is the month's 0..11 position in that year.
 */
export function yearSeries(mk, { basis = 'calendar', fyStartMonth = 4, contractStart = null } = {}) {
  const { y, m } = parseMonthKey(mk);
  if (basis === 'fy') {
    const startY = m >= fyStartMonth ? y : y - 1;
    const idx = (m - fyStartMonth + 12) % 12;
    return { seriesKey: String(startY), seriesLabel: fyStartMonth === 1 ? String(startY) : `FY${String(startY).slice(2)}/${String(startY + 1).slice(2)}`, idx };
  }
  if (basis === 'contract' && contractStart) {
    const cs = new Date(contractStart);
    const csY = cs.getUTCFullYear();
    const csM = cs.getUTCMonth() + 1;
    const offset = (y * 12 + m) - (csY * 12 + csM);
    const yearNo = Math.floor(offset / 12) + 1; // 1-based; <=0 is pre-contract
    const idx = ((offset % 12) + 12) % 12;
    const startY = csY + yearNo - 1;
    const span = csM === 1 ? `${startY}` : `${String(startY).slice(2)}/${String(startY + 1).slice(2)}`;
    const label = yearNo >= 1 ? `Year ${yearNo} (${span})` : `Pre-contract (${span})`;
    return { seriesKey: String(1000 + yearNo).padStart(4, '0'), seriesLabel: label, idx };
  }
  return { seriesKey: String(y), seriesLabel: String(y), idx: m - 1 };
}

/** Position labels for a granularity under a basis (e.g. FY months start at Apr). */
export function positionLabels(granularity, { basis = 'calendar', fyStartMonth = 4, contractStart = null } = {}) {
  if (granularity === 'year') return ['Total'];
  if (granularity === 'season') return SEASONS;
  let first = 1;
  if (basis === 'fy') first = fyStartMonth;
  if (basis === 'contract' && contractStart) first = new Date(contractStart).getUTCMonth() + 1;
  const months = Array.from({ length: 12 }, (_, i) => MONTHS[(first - 1 + i) % 12]);
  if (granularity === 'quarter') {
    return [0, 1, 2, 3].map((q) => `${months[q * 3]}–${months[q * 3 + 2]}`);
  }
  return months;
}

/** Meteorological season. December belongs to the FOLLOWING year's winter. */
export function seasonOf(mk) {
  const { y, m } = parseMonthKey(mk);
  if (m === 12) return { seasonYear: y + 1, idx: 0 };
  if (m <= 2) return { seasonYear: y, idx: 0 };
  if (m <= 5) return { seasonYear: y, idx: 1 };
  if (m <= 8) return { seasonYear: y, idx: 2 };
  return { seasonYear: y, idx: 3 };
}

/** Where a month lands for (granularity, basis): { seriesKey, seriesLabel, pos }. */
export function placeMonth(mk, granularity, opts = {}) {
  if (granularity === 'season') {
    const { seasonYear, idx } = seasonOf(mk);
    return { seriesKey: String(seasonYear), seriesLabel: String(seasonYear), pos: idx };
  }
  const s = yearSeries(mk, opts);
  const pos = granularity === 'year' ? 0 : granularity === 'quarter' ? Math.floor(s.idx / 3) : s.idx;
  return { seriesKey: s.seriesKey, seriesLabel: s.seriesLabel, pos };
}

export function seasonLabel(seasonIdx, seasonYear) {
  if (seasonIdx === 0) return `Winter ${String(seasonYear - 1).slice(2)}/${String(seasonYear).slice(2)}`;
  return `${SEASONS[seasonIdx]} ${seasonYear}`;
}
