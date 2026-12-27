/**
 * QR codes (ISO/IEC 18004), byte mode, versions 1 to 40, correction levels L
 * and M. Small and self-contained, because the app loads nothing from outside.
 *
 * @module export/qr
 */

const PER_BLOCK = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
};
const BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
};
const LEVEL_BITS = { L: 1, M: 0 };

/** Modules left for data and correction after the fixed patterns. */
function rawModules(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}
const dataBytes = (v, level) => Math.floor(rawModules(v) / 8) - PER_BLOCK[level][v - 1] * BLOCKS[level][v - 1];

/* Arithmetic in GF(256) with polynomial 0x11D */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function generator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    g.forEach((c, k) => { next[k] ^= c; next[k + 1] ^= times(c, EXP[i]); });
    g = next;
  }
  return g.slice(1);
}
function correction(data, gen) {
  const r = new Array(gen.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    gen.forEach((g, i) => { r[i] ^= times(g, f); });
  }
  return r;
}

const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

/**
 * @param {string} text
 * @param {'L'|'M'} [level] how much damage the code survives: about 7% or 15%
 * @returns {{size:number, version:number, rows:boolean[][]}} rows[y][x] is true for dark
 */
export function qrCode(text, level = 'M') {
  const bytes = [...new TextEncoder().encode(text)];
  let version = 1;
  const need = (v) => 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
  while (version <= 40 && need(version) > dataBytes(version, level) * 8) version++;
  if (version > 40) throw new Error('This is too long for a QR code.');

  // Bit stream: mode, length, bytes, terminator, padding
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const room = dataBytes(version, level) * 8;
  put(0, Math.min(4, room - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < room; p ^= 0xec ^ 0x11) put(p, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));

  // Split into blocks, add correction, interleave
  const nb = BLOCKS[level][version - 1], ne = PER_BLOCK[level][version - 1];
  const total = Math.floor(rawModules(version) / 8), short = nb - (total % nb), len = Math.floor(total / nb) - ne;
  const gen = generator(ne), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = data.slice(k, k + len + (i < short ? 0 : 1));
    k += d.length;
    blocks.push({ d, e: correction(d, gen) });
  }
  const code = [];
  for (let i = 0; i <= len; i++) for (const b of blocks) if (i < b.d.length) code.push(b.d[i]);
  for (let i = 0; i < ne; i++) for (const b of blocks) code.push(b.e[i]);

  // Fixed patterns
  const size = version * 4 + 17;
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, on) => { dark[y][x] = !!on; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, r = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, r !== 2 && r !== 4);
    }
  }
  const spots = [];
  if (version > 1) {
    const n = Math.floor(version / 7) + 2;
    const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
    spots.push(6);
    for (let i = n - 2; i >= 0; i--) spots.push(size - 7 - i * step);
  }
  spots.forEach((cx, i) => spots.forEach((cy, j) => {
    const last = spots.length - 1;
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask) => {
    const v = (LEVEL_BITS[level] << 3) | mask;
    let r = v;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((v << 10) | r) ^ 0x5412, bit = (i) => (b >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
  };
  format(0);
  if (version >= 7) {
    let r = version;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (version << 12) | r;
    for (let i = 0; i < 18; i++) {
      const x = size - 11 + (i % 3), y = Math.floor(i / 3), on = (b >>> i) & 1;
      set(x, y, on); set(y, x, on);
    }
  }

  // Data runs up and down in pairs of columns, from the right
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
        if (!fixed[y][x] && k < code.length * 8) { dark[y][x] = ((code[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k++; }
      }
    }
  }

  // The mask that reads best
  const flip = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[m](x, y) === 0) dark[y][x] = !dark[y][x]; };
  let best = 0, low = Infinity;
  for (let m = 0; m < 8; m++) {
    flip(m); format(m);
    const p = penalty(dark, size);
    if (p < low) { low = p; best = m; }
    flip(m);
  }
  flip(best); format(best);
  return { size, version, rows: dark };
}

function penalty(d, n) {
  let p = 0, count = 0;
  for (const get of [(a, b) => d[a][b], (a, b) => d[b][a]]) {
    for (let a = 0; a < n; a++) {
      let run = 0, last = null, line = '';
      for (let b = 0; b < n; b++) {
        const v = get(a, b);
        line += v ? '1' : '0';
        if (v === last) { run++; if (run === 5) p += 3; else if (run > 5) p += 1; } else { run = 1; last = v; }
      }
      for (let i = 0; i + 11 <= n; i++) { const s = line.substr(i, 11); if (s === '10111010000' || s === '00001011101') p += 40; }
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (d[y][x]) count++;
    if (x && y && d[y][x] === d[y - 1][x] && d[y][x] === d[y][x - 1] && d[y][x] === d[y - 1][x - 1]) p += 3;
  }
  return p + Math.floor(Math.abs((count / (n * n)) * 100 - 50) / 5) * 10;
}
