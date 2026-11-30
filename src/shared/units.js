// Shared between the Quality Hub (server + browser) and the Capacitor app.
// Keep this file dependency-free. The app has an identical copy at app/src/shared/units.js.

export const UTILITIES = {
  electricity: { label: 'Electricity', base: 'kWh', energy: true },
  gas:         { label: 'Gas',         base: 'm3',  energy: true },
  water:       { label: 'Water',       base: 'm3',  energy: false },
  heat:        { label: 'Heat',        base: 'kWh', energy: true },
  oil:         { label: 'Oil',         base: 'litres', energy: true },
  other:       { label: 'Other',       base: null,  energy: false },
};

// Dial units -> base unit + factor. "What the dial shows" x multiplier x factor = base value.
export const DIAL_UNITS = {
  kWh:      { base: 'kWh',    factor: 1,            label: 'kWh',               short: 'kWh' },
  MWh:      { base: 'kWh',    factor: 1000,         label: 'MWh',               short: 'MWh' },
  m3:       { base: 'm3',     factor: 1,            label: 'cubic metres (m³)', short: 'm³' },
  ft3:      { base: 'm3',     factor: 0.0283168466, label: 'cubic feet (ft³)',  short: 'ft³' },
  '100ft3': { base: 'm3',     factor: 2.83168466,   label: 'hundreds of ft³',   short: '×100 ft³' },
  litres:   { base: 'm3',     factor: 0.001,        label: 'litres',            short: 'L' },
  kW:       { base: 'kW',     factor: 1,            label: 'kW (demand)',       short: 'kW' },
  kVA:      { base: 'kVA',    factor: 1,            label: 'kVA (demand)',      short: 'kVA' },
  kvarh:    { base: 'kvarh',  factor: 1,            label: 'kvarh (reactive)',  short: 'kvarh' },
  TBC:      { base: null,     factor: 1,            label: 'Unit to be confirmed', short: '?' },
};

export const BASE_LABEL = { kWh: 'kWh', m3: 'm³', kVA: 'kVA', kW: 'kW', kvarh: 'kvarh', litres: 'L' };

export function unitDef(dialUnit) {
  return DIAL_UNITS[dialUnit] || DIAL_UNITS.TBC;
}

export function baseUnitOf(register) {
  return unitDef(register.dial_unit).base;
}

/** Dial value -> base value (kWh / m3 / kVA). Never round here; display layers round. */
export function toBase(raw, register) {
  const mult = Number(register.multiplier ?? 1) || 1;
  return Number(raw) * mult * unitDef(register.dial_unit).factor;
}

/** Explain the conversion in words, for the app and the web form. */
export function explainConversion(register) {
  const u = unitDef(register.dial_unit);
  const mult = Number(register.multiplier ?? 1) || 1;
  const parts = [];
  if (mult !== 1) parts.push(`×${formatNumber(mult, 4)} multiplier`);
  if (u.factor !== 1) parts.push(`${u.short} → ${BASE_LABEL[u.base] || u.base}`);
  return parts.join(' · ');
}

/** Roll-over value in BASE units, or null when the number of dial wheels is unknown. */
export function rolloverBase(register) {
  if (register.digits == null || register.digits === '') return null;
  const dialMax = Math.pow(10, Number(register.digits));
  return toBase(dialMax, register);
}

/** Gas m3 -> kWh (UK: volume x correction x CV / 3.6). */
export function gasM3ToKwh(m3, settings = {}) {
  const cv = Number(settings.gas_cv_mj_m3 ?? 39.5);
  const corr = Number(settings.gas_correction ?? 1.02264);
  return (m3 * corr * cv) / 3.6;
}

/** Base value -> energy kWh, where meaningful (electricity/heat already kWh; gas converted). */
export function toEnergyKwh(utility, baseValue, baseUnit, settings) {
  if (baseUnit === 'kWh') return baseValue;
  if (utility === 'gas' && baseUnit === 'm3') return gasM3ToKwh(baseValue, settings);
  return null;
}

const nfCache = {};
export function formatNumber(n, maxFrac = 0, minFrac = 0) {
  if (n == null || Number.isNaN(Number(n))) return '–';
  const key = `${maxFrac}-${minFrac}`;
  nfCache[key] ||= new Intl.NumberFormat('en-GB', { maximumFractionDigits: maxFrac, minimumFractionDigits: minFrac });
  return nfCache[key].format(Number(n));
}

/** Compact: 1.2k, 34.5k, 1.23M. */
export function formatCompact(n) {
  if (n == null || Number.isNaN(Number(n))) return '–';
  const a = Math.abs(n);
  if (a >= 1e6) return `${formatNumber(n / 1e6, 2)}M`;
  if (a >= 1e4) return `${formatNumber(n / 1e3, 1)}k`;
  if (a >= 100) return formatNumber(n, 0);
  return formatNumber(n, 1);
}

export function formatQty(n, baseUnit, digits) {
  const label = BASE_LABEL[baseUnit] || baseUnit || '';
  const d = digits ?? (Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 1 ? 1 : 3);
  return `${formatNumber(n, d)} ${label}`.trim();
}
