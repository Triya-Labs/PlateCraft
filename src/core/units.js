/**
 * Length and weight units. Parts are always stored and calculated in
 * millimetres and kilograms; these functions only change how a number is read
 * out or typed in, so switching units can never change a part.
 *
 * @module core/units
 */

export const LENGTH_UNITS = [
  { id: 'mm', name: 'Millimetres', short: 'mm' },
  { id: 'cm', name: 'Centimetres', short: 'cm' },
  { id: 'm', name: 'Metres', short: 'm' },
  { id: 'in', name: 'Inches and fractions', short: 'in' },
  { id: 'dec', name: 'Decimal inches', short: 'in' },
  { id: 'ft', name: 'Feet and inches', short: 'ft in' },
];
export const WEIGHT_UNITS = [
  { id: 'kg', name: 'Kilograms' },
  { id: 'lb', name: 'Pounds' },
];

const INCH = 25.4;
const trim = (v, dp) => String(+v.toFixed(dp));

/** Nearest fraction of an inch, reduced: 1200 mm → 47 1/4″. */
function fraction(inches, den) {
  const total = Math.round(Math.abs(inches) * den);
  const whole = Math.floor(total / den);
  let a = total % den, b = den;
  while (a && a % 2 === 0) { a /= 2; b /= 2; }
  const sign = inches < 0 && total ? '-' : '';
  if (!a) return `${sign}${whole}″`;
  return `${sign}${whole ? `${whole} ` : ''}${a}/${b}″`;
}

function feet(inches, den) {
  const total = Math.round(Math.abs(inches) * den) / den;
  const ft = Math.floor(total / 12);
  const sign = inches < 0 && total ? '-' : '';
  return `${sign}${ft ? `${ft}′ ` : ''}${fraction(total - ft * 12, den)}`;
}

/**
 * @param {number} mm
 * @param {string} unit an id from LENGTH_UNITS
 * @param {number} [dp] decimals of a millimetre to keep (other units follow)
 * @param {number} [den] smallest fraction of an inch: 16, 32 or 64
 */
export function formatLength(mm, unit = 'mm', dp = 0, den = 16) {
  if (!Number.isFinite(mm)) return '—';
  switch (unit) {
    case 'cm': return trim(mm / 10, dp + 1);
    case 'm': return trim(mm / 1000, dp + 3);
    case 'in': return fraction(mm / INCH, den);
    case 'dec': return `${(mm / INCH).toFixed(dp ? 3 : 2)}″`;
    case 'ft': return feet(mm / INCH, den);
    default: return trim(mm, dp);
  }
}

export function formatWeight(kg, unit = 'kg', dp = 1) {
  if (!Number.isFinite(kg)) return '—';
  return unit === 'lb' ? `${(kg * 2.2046226).toFixed(dp)} lb` : `${kg.toFixed(dp)} kg`;
}

export const isImperial = (unit) => unit === 'in' || unit === 'dec' || unit === 'ft';

/** What a typed number means: the unit shown beside it, its size in mm and a sensible step. */
export function entryUnit(unit) {
  if (isImperial(unit)) return { label: 'in', mm: INCH, step: 0.25 };
  if (unit === 'm') return { label: 'm', mm: 1000, step: 0.01 };
  if (unit === 'cm') return { label: 'cm', mm: 10, step: 1 };
  return { label: 'mm', mm: 1, step: 10 };
}

/** Area given in mm². */
export function formatArea(mm2, unit = 'mm', dp = 3) {
  if (!Number.isFinite(mm2)) return '—';
  return isImperial(unit) ? `${(mm2 / 92903.04).toFixed(Math.max(0, dp - 1))} ft²` : `${(mm2 / 1e6).toFixed(dp)} m²`;
}

/** Volume given in mm³. */
export function formatVolume(mm3, unit = 'mm', dp = 3) {
  if (!Number.isFinite(mm3)) return '—';
  return isImperial(unit) ? `${(mm3 / 28316846.592).toFixed(Math.max(0, dp - 1))} ft³` : `${(mm3 / 1e9).toFixed(dp)} m³`;
}

/** Length with its unit written out, for sentences: `600 mm`, `23 5/8″`. */
export function lengthText(mm, unit = 'mm', dp = 1, den = 16) {
  const s = formatLength(mm, unit, dp, den);
  return isImperial(unit) || s === '—' ? s : `${s} ${unit}`;
}

/* ------------------------------------------------------------------ typing */

const NUM = String.raw`(?:\d+(?:[.,\s]\d+)*|[.,]\d+)`;
const VULGAR = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅓': '1/3', '⅔': '2/3' };
const SIZE_OF = { mm: 1, cm: 10, m: 1000, in: INCH, ft: 12 * INCH };
const WORDS = {
  mm: 'mm', cm: 'cm', m: 'm', in: 'in', inch: 'in', inches: 'in', '"': 'in', ft: 'ft', foot: 'ft', feet: 'ft', "'": 'ft',
};

/**
 * A number as people type it, with a decimal point or a decimal comma.
 * @returns {{value:number|null, problem:string}}
 */
export function readNumber(text) {
  const s = String(text).trim();
  const fail = (problem = 'Type a number') => ({ value: null, problem });
  const m = /^([-+])?(.+)$/.exec(s.replace('−', '-'));
  if (!m) return fail();
  const sign = m[1] === '-' ? -1 : 1;
  const t = m[2].trim();
  const done = (v) => ({ value: sign * Number(v), problem: '' });
  if (/^(\d+\.?\d*|\.\d+)$/.test(t)) return done(t);
  if (/^\d{1,3}(,\d{3}){2,}$/.test(t) || /^\d{1,3}(,\d{3})+\.\d+$/.test(t)) return done(t.replaceAll(',', ''));
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(t) || /^\d{1,3}(\.\d{3})+,\d+$/.test(t)) return done(t.replaceAll('.', '').replace(',', '.'));
  if (/^\d{1,3}(\s\d{3})+([.,]\d+)?$/.test(t)) return done(t.replace(/\s/g, '').replace(',', '.'));
  // 1,250 is 1250 to one reader and 1.25 to another, so ask instead of guessing.
  if (/^[1-9]\d{0,2},\d{3}$/.test(t)) return fail(`Is that ${t.replace(',', '')} or ${Number(t.replace(',', '.'))}? Type it without the comma`);
  if (/^\d*,\d+$/.test(t)) return done(t.replace(',', '.'));
  return fail();
}

/** `7/8`, `2 3/8` or a plain number. */
function readValue(text) {
  const f = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(text);
  if (!f) return readNumber(text);
  if (Number(f[3]) === 0) return { value: null, problem: 'Type a number' };
  return { value: Number(f[1] || 0) + Number(f[2]) / Number(f[3]), problem: '' };
}

/**
 * A length as typed, in any unit: `600`, `12,5`, `30 cm`, `2 3/8`, `1' 2 3/8"`,
 * `4'-6"`. A number without a unit is in the unit shown (see entryUnit).
 *
 * @param {string} text
 * @param {string} [unit] an id from LENGTH_UNITS
 * @returns {{mm:number|null, problem:string}}
 */
export function readLength(text, unit = 'mm') {
  const fail = (problem = 'Type a length, such as 600, 30 cm or 2 3/8"') => ({ mm: null, problem });
  let s = String(text ?? '').replace(/[½¼¾⅛⅜⅝⅞⅓⅔]/g, (c) => ` ${VULGAR[c]}`)
    .replace(/[′’‘]/g, "'").replace(/[″”“]|''/g, '"').replace(/−/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!s) return fail();
  const sign = s.startsWith('-') ? -1 : 1;
  s = s.replace(/^[-+]\s*/, '')
    .replace(/(['t])\s*-\s*(?=\d)/g, '$1 ')        // 4'-6"
    .replace(/(\d)\s*-\s*(?=\d+\/\d)/g, '$1 ');   // 2-3/8
  const term = new RegExp(String.raw`^(\d+ \d+/\d+|\d+/\d+|${NUM})\s*(mm|cm|m|inches|inch|in|ft|feet|foot|"|')?\.?(?=$|[\s\d])\s*`);
  const terms = [];
  while (s) {
    const m = term.exec(s);
    if (!m) return fail();
    const { value, problem } = readValue(m[1]);
    if (value === null) return fail(problem);
    terms.push({ value, unit: m[2] ? WORDS[m[2]] : '' });
    s = s.slice(m[0].length);
  }
  const [a, b] = terms;
  let mm;
  if (terms.length === 1) mm = a.value * (a.unit ? SIZE_OF[a.unit] : entryUnit(unit).mm);
  else if (terms.length === 2 && a.unit === 'ft' && (b.unit === 'in' || !b.unit) && b.value < 12) mm = a.value * SIZE_OF.ft + b.value * INCH;
  else return fail();
  if (!Number.isFinite(mm) || mm > 1e7) return fail('That is too long');
  return { mm: sign * Math.round(mm * 1e6) / 1e6 + 0, problem: '' };
}

/** The same, as millimetres or null. */
export const parseLength = (text, unit) => readLength(text, unit).mm;

/* ----------------------------------------------------------------- outputs */

export const METRIC = { length: 'mm', weight: 'kg', den: 16 };

/**
 * Formatter for one choice of units, used by sheets, reports and CSV.
 * @param {{length?:string, weight?:string, den?:number}} [choice]
 */
export function formatter(choice = {}) {
  const u = { ...METRIC, ...choice };
  const f = {
    units: u,
    /** The bare number, or feet and inches with their marks. */
    len: (mm, dp = 1) => (u.length === 'mm' && Number.isFinite(mm) ? (Math.abs(mm) < 5e-4 ? 0 : mm).toFixed(dp) : formatLength(mm, u.length, dp, u.den)),
    lenText: (mm, dp = 1) => lengthText(mm, u.length, dp, u.den),
    area: (mm2, dp = 3) => formatArea(mm2, u.length, dp),
    volume: (mm3, dp = 3) => formatVolume(mm3, u.length, dp),
    weight: (kg, dp = 2) => formatWeight(kg, u.weight, dp),
    /** Any value of a report, by its kind. */
    value(v, kind = 'text', dp) {
      if (v === null || v === undefined || v === '') return '';
      switch (kind) {
        case 'length': return f.len(v, dp ?? 1);
        case 'area': return f.area(v, dp ?? 4);
        case 'volume': return f.volume(v, dp ?? 4);
        case 'weight': return f.weight(v, dp ?? 2);
        case 'angle': return Number.isFinite(v) ? `${v.toFixed(dp ?? 1)}°` : '—';
        case 'percent': return Number.isFinite(v) ? `${v.toFixed(dp ?? 1)}%` : '—';
        case 'count': case 'number': return Number.isFinite(v) ? String(+v.toFixed(dp ?? (kind === 'count' ? 0 : 3))) : '—';
        default: return String(v);
      }
    },
  };
  return f;
}
