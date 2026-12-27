/**
 * A small PDF writer. Everything is in millimetres with the origin at the
 * lower left of the page, like the drawings, and lines come out as vectors at
 * true size. The app writes its own PDF because the browser's print command
 * rescales pages.
 *
 * Text uses the PDF base fonts, so nothing is embedded; characters outside
 * Western European are replaced by '?'.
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

/** Width of a line of text in mm, for a font size in mm. */
export function textWidth(s, size, bold = false) {
  const w = W[bold ? 'bold' : 'regular'];
  return encode(s).reduce((t, c) => t + (c <= 126 ? w[c - 32] : 556), 0) * size / 1000;
}

/** Cut a line short so that it fits, ending in '…'. */
export function fitText(s, size, width, bold = false) {
  let t = String(s);
  if (textWidth(t, size, bold) <= width) return t;
  while (t && textWidth(`${t}…`, size, bold) > width) t = t.slice(0, -1);
  return `${t}…`;
}

/** Break text into lines no wider than `width`. */
export function wrapText(s, size, width, bold = false) {
  const lines = [];
  let cur = '';
  for (const word of String(s).split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size, bold) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const rgb = (c, op) => `${f(parseInt(c.slice(1, 3), 16) / 255)} ${f(parseInt(c.slice(3, 5), 16) / 255)} ${f(parseInt(c.slice(5, 7), 16) / 255)} ${op}`;

class Page {
  constructor(w, h) { this.w = w; this.h = h; this.ops = []; }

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
  constructor(title = '') { this.title = title; this.pages = []; }

  addPage(w, h) {
    const p = new Page(w, h);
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
    for (const p of this.pages) {
      const id = objs.length + 1;
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${mm(p.w)} ${mm(p.h)}] /Contents ${id + 1} 0 R `
        + '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>');
      const body = `1 j 1 J\n${p.ops.join('\n')}`;
      add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    }
    const info = add(`<< /Title ${utf16(this.title)} /Producer (OET) >>`);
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
