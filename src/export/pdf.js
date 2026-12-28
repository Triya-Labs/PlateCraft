/**
 * A small PDF writer. Everything is in millimetres with the origin at the
 * lower left of the page, like the drawings, and lines come out as vectors at
 * true size. The app writes its own PDF because the browser's print command
 * rescales pages.
 *
 * Text uses the PDF base fonts, which hold Western European letters only. Any
 * other line of text is drawn by a painter with the device's own fonts and
 * placed as a sharp one-colour picture, so every script prints and nothing is
 * downloaded. Without a painter such letters become '?'.
 *
 * @module export/pdf
 */

const K = 72 / 25.4;
const f = (v) => String(Number((Number.isFinite(v) ? v : 0).toFixed(4)));
const mm = (v) => f(v * K);

/** Longest page side a PDF reader must accept (14 400 points). */
export const MAX_PAGE_MM = 5080;

/* Advance widths of characters 32–126, from the Adobe font metrics. */
const W = {
  regular: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
  bold: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584',
};
for (const k of Object.keys(W)) W[k] = W[k].split(' ').map(Number);

/** The part of Windows-1252 that is not Latin-1. */
const CP1252 = { '€': 128, '‚': 130, '„': 132, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153 };
const SAY = { 'α': 'alpha', 'θ': 'theta', 'ρ': 'rho', '−': '-', '→': '>', '′': "'", '″': '"', '\u2009': ' ', '\u202f': ' ' };

/** Text as Windows-1252 character codes. */
export function encode(s) {
  const out = [];
  for (const ch of String(s).normalize('NFC')) {
    const c = ch.codePointAt(0);
    if (SAY[ch]) out.push(...[...SAY[ch]].map((x) => x.charCodeAt(0)));
    else if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) out.push(c);
    else if (CP1252[ch]) out.push(CP1252[ch]);
    else out.push(/\s/.test(ch) ? 32 : 63);
  }
  return out;
}

/**
 * @typedef {object} Painter
 * @property {(s:string, bold:boolean) => number} width of a line, in ems
 * @property {(s:string, bold:boolean) => {w:number, h:number, base:number, left:number, em:number, bits:Uint8Array}} paint
 *   a picture of a line: `w` × `h` pixels, rows of bits from the top with 1 for ink, `em` pixels to the font
 *   size; the text starts `left` pixels in, on a baseline `base` pixels below the top
 */
/** @type {Painter|null} */
let painter = null;
/** Set what draws text the base fonts cannot. @param {Painter|null} p */
export const setTextPainter = (p) => { painter = p; };
const plain = (s) => encode(s).filter((c) => c === 63).length === (String(s).match(/\?/g) || []).length;

/** Width of a line of text in mm, for a font size in mm. */
export function textWidth(s, size, bold = false) {
  if (painter && !plain(s)) return painter.width(String(s), bold) * size;
  const w = W[bold ? 'bold' : 'regular'];
  return encode(s).reduce((t, c) => t + (c <= 126 ? w[c - 32] : 556), 0) * size / 1000;
}

/** Letters as a reader sees them: a Hindi letter keeps its vowel signs. */
const letters = (s) => (Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].map((x) => x.segment) : Array.from(s));

/** Cut a line short so that it fits, ending in '…'. */
export function fitText(s, size, width, bold = false) {
  const t = String(s);
  if (textWidth(t, size, bold) <= width) return t;
  const parts = letters(t);
  let lo = 0, hi = parts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(`${parts.slice(0, mid).join('')}…`, size, bold) <= width) lo = mid; else hi = mid - 1;
  }
  return `${parts.slice(0, lo).join('')}…`;
}

/** Font size at which a line fits `width`, but never under 60% of `size`. */
export const sizeToFit = (s, size, width, bold = false) => size * Math.max(0.6, Math.min(1, width / (textWidth(s, size, bold) || 1)));

/* Chinese and Japanese may break after any letter, but not before a closing mark. */
const HAN = '\\u3005-\\u3007\\u3040-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef';
const WORDS = new RegExp(`(\\s*)([${HAN}][\\u3001\\u3002\\u300d\\u300f\\u30fc\\uff01\\uff09\\uff0c\\uff0e\\uff1a\\uff1b\\uff1f]*|[^\\s${HAN}]+)`, 'gu');

/** Break text into lines no wider than `width`. */
export function wrapText(s, size, width, bold = false) {
  const lines = [];
  let cur = '';
  for (const [, gap, word] of String(s).matchAll(WORDS)) {
    const next = cur ? `${cur}${gap ? ' ' : ''}${word}` : word;
    if (cur && textWidth(next, size, bold) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const rgb = (c, op) => `${f(parseInt(c.slice(1, 3), 16) / 255)} ${f(parseInt(c.slice(3, 5), 16) / 255)} ${f(parseInt(c.slice(5, 7), 16) / 255)} ${op}`;

/** Bytes packed the way RunLengthDecode reads them, as a string of byte values. */
export function runLengths(b) {
  const out = [];
  for (let i = 0; i < b.length;) {
    let n = 1;
    while (n < 128 && i + n < b.length && b[i + n] === b[i]) n++;
    if (n > 1) { out.push(String.fromCharCode(257 - n, b[i])); i += n; continue; }
    const from = i;
    while (i < b.length && i - from < 128 && b[i] !== b[i + 1]) i++;
    if (i === from) i++;
    out.push(String.fromCharCode(i - from - 1, ...b.subarray(from, i)));
  }
  out.push(String.fromCharCode(128));
  return out.join('');
}

class Page {
  /** @param {number} w @param {number} h @param {Map<string, Record<string, any>>} pictures shared by the whole file */
  constructor(w, h, pictures = new Map()) { this.w = w; this.h = h; this.ops = []; this.pictures = pictures; this.used = new Set(); }

  #stroke(o) {
    this.ops.push(`${mm(o.width ?? 0.2)} w ${rgb(o.color || '#000000', 'RG')} [${(o.dash || []).map(mm).join(' ')}] 0 d`);
  }

  #path(pts, closed) {
    this.ops.push(pts.map((p, i) => `${mm(p[0])} ${mm(p[1])} ${i ? 'l' : 'm'}`).join(' ') + (closed ? ' h' : ''));
  }

  line(a, b, o = {}) { return this.poly([a, b], { ...o, closed: false }); }

  /** @param {Record<string, any>} o {width, color, dash, closed, fill} */
  poly(pts, o = {}) {
    if (pts.length < 2) return this;
    if (o.fill) this.ops.push(rgb(o.fill, 'rg'));
    const stroke = o.width !== 0;
    if (stroke) this.#stroke(o);
    this.#path(pts, o.closed);
    this.ops.push(o.fill ? (stroke ? 'B' : 'f') : 'S');
    return this;
  }

  rect(x, y, w, h, o = {}) { return this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], { ...o, closed: true }); }

  /** @param {Record<string, any>} o {bold, align:'start'|'middle'|'end', rot, color} size is the font size in mm */
  text(x, y, s, size, o = {}) {
    const w = textWidth(s, size, o.bold);
    const back = o.align === 'middle' ? w / 2 : o.align === 'end' ? w : 0;
    const a = ((o.rot || 0) * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
    if (painter && !plain(s)) {
      const key = `${o.bold ? 'b' : 'r'}${s}`;
      if (!this.pictures.has(key)) this.pictures.set(key, { ...painter.paint(String(s), !!o.bold), name: `I${this.pictures.size + 1}` });
      const p = this.pictures.get(key), k = size / p.em, pw = p.w * k, ph = p.h * k;
      this.used.add(p);
      // Lower left corner of the picture, from where the text starts on its baseline.
      const dx = -back - p.left * k, dy = -(p.h - p.base) * k;
      this.ops.push(`q ${rgb(o.color || '#000000', 'rg')} ${mm(pw * c)} ${mm(pw * n)} ${mm(-ph * n)} ${mm(ph * c)} `
        + `${mm(x + dx * c - dy * n)} ${mm(y + dx * n + dy * c)} cm /${p.name} Do Q`);
      return this;
    }
    const hex = encode(s).map((v) => v.toString(16).padStart(2, '0')).join('');
    this.ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${mm(size)} Tf ${rgb(o.color || '#000000', 'rg')} `
      + `${f(c)} ${f(n)} ${f(-n)} ${f(c)} ${mm(x - back * c)} ${mm(y - back * n)} Tm <${hex}> Tj ET`);
    return this;
  }

  /** Draw inside a window only: `fn` runs with everything outside it hidden. */
  clip(x, y, w, h, fn) {
    this.ops.push(`q ${mm(x)} ${mm(y)} ${mm(w)} ${mm(h)} re W n`);
    fn(this);
    this.ops.push('Q');
    return this;
  }
}

export class PDF {
  constructor(title = '') { this.title = title; this.pages = []; this.pictures = new Map(); }

  addPage(w, h) {
    const p = new Page(w, h, this.pictures);
    this.pages.push(p);
    return p;
  }

  /** The file as bytes. */
  toBytes() {
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    const utf16 = (s) => `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
    const kids = this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
    // Ask the reader not to scale, and to pick the tray by page size.
    add('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None /PickTrayByPDFSize true >> >>');
    add(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>`);
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    // Pictures come after the pages, which sit at fixed numbers.
    const first = 5 + this.pages.length * 2;
    const number = new Map([...this.pictures.values()].map((p, i) => [p, first + i]));
    for (const p of this.pages) {
      const id = objs.length + 1;
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${mm(p.w)} ${mm(p.h)}] /Contents ${id + 1} 0 R `
        + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${p.used.size ? ` /XObject << ${[...p.used].map((q) => `/${q.name} ${number.get(q)} 0 R`).join(' ')} >>` : ''} >> >>`);
      const body = `1 j 1 J\n${p.ops.join('\n')}`;
      add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    }
    for (const p of this.pictures.values()) {
      const data = runLengths(p.bits);
      add(`<< /Type /XObject /Subtype /Image /ImageMask true /Width ${p.w} /Height ${p.h} /BitsPerComponent 1 /Decode [1 0] /Filter /RunLengthDecode /Length ${data.length} >>\nstream\n${data}\nendstream`);
    }
    const info = add(`<< /Title ${utf16(this.title)} /Producer (PlateCraft) >>`);
    let out = '%PDF-1.7\n%\xE2\xE3\xCF\xD3\n';
    const at = objs.map((s, i) => { const o = out.length; out += `${i + 1} 0 obj\n${s}\nendobj\n`; return o; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
      + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
    return bytes;
  }
}
