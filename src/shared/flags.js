// Human wording for reading flags (hub review queue, client view, app history).
export const FLAG_TEXT = {
  backwards:      { label: 'Lower than last reading', tone: 'critical' },
  high:           { label: 'Unusually high use',       tone: 'serious' },
  low:            { label: 'Unusually low use',        tone: 'warning' },
  decimal_shift:  { label: 'Possible decimal slip',    tone: 'serious' },
  multiplier:     { label: 'Multiplier applied twice?', tone: 'serious' },
  unit:           { label: 'ft³ / m³ mix-up?',         tone: 'serious' },
  demand_high:    { label: 'Demand above previous max', tone: 'warning' },
  negative:       { label: 'Negative value',           tone: 'critical' },
  photo_mismatch: { label: 'Photo digits differ',      tone: 'serious' },
  tag_mismatch:   { label: 'Different NFC tag',        tone: 'critical' },
  manual_select:  { label: 'Selected without tag',     tone: 'warning' },
  rollover:       { label: 'Dial rolled over',         tone: 'info' },
  reset:          { label: 'Meter reset / exchanged',  tone: 'info' },
  zero:           { label: 'No consumption',           tone: 'info' },
  first_read:     { label: 'First reading',            tone: 'info' },
  unit_tbc:       { label: 'Unit to be confirmed',     tone: 'info' },
};

export function flagLabel(code) {
  return FLAG_TEXT[code]?.label || code.replace(/_/g, ' ');
}

export const METHOD_TEXT = {
  nfc: 'NFC tap',
  url: 'Tag link',
  manual: 'Selected in app',
  web: 'Web form',
  import: 'Imported',
};
