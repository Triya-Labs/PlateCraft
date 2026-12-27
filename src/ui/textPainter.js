/**
 * Draws a line of text with the device's own fonts, for PDFs. The browser
 * shapes the letters, so Hindi joins correctly and Chinese and Japanese print
 * without the app carrying a font.
 *
 * @module ui/textPainter
 */

const EM = 96;   // pixels to the font size: about 700 dpi at the usual 3.4 mm
const PAD = 8;

const HAN = {
  ja: '"Hiragino Sans", "Yu Gothic", Meiryo, "Noto Sans JP", "Noto Sans CJK JP"',
  zh: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC"',
};

/** @returns {import('../export/pdf.js').Painter|null} null where there is no canvas */
export function textPainter() {
  if (typeof document === 'undefined') return null;
  let ctx = null;
  const widths = new Map();
  const ready = (bold) => {
    ctx ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    // The same character is written differently in Chinese and Japanese, so the page language picks the font.
    const [a, b] = document.documentElement.lang.startsWith('ja') ? ['ja', 'zh'] : ['zh', 'ja'];
    ctx.font = `${bold ? 'bold ' : ''}${EM}px Helvetica, Arial, ${HAN[a]}, ${HAN[b]}, "Nirmala UI", "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif`;
    return ctx;
  };
  return {
    width(s, bold) {
      const key = `${document.documentElement.lang}|${bold}|${s}`;
      if (!widths.has(key)) widths.set(key, ready(bold).measureText(s).width / EM);
      return widths.get(key);
    },
    paint(s, bold) {
      const m = ready(bold).measureText(s);
      const left = Math.ceil(Math.max(0, m.actualBoundingBoxLeft)) + PAD;
      const base = Math.ceil(Math.max(EM * 0.8, m.actualBoundingBoxAscent)) + PAD;
      const w = left + Math.ceil(Math.max(m.width, m.actualBoundingBoxRight)) + PAD;
      const h = base + Math.ceil(Math.max(EM * 0.2, m.actualBoundingBoxDescent)) + PAD;
      ctx.canvas.width = w; ctx.canvas.height = h;   // this also clears it and forgets the font
      ready(bold).fillText(s, left, base);
      const { data } = ctx.getImageData(0, 0, w, h);
      const row = Math.ceil(w / 8), bits = new Uint8Array(row * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 127) bits[y * row + (x >> 3)] |= 128 >> (x & 7);
      return { w, h, base, left, em: EM, bits };
    },
  };
}
