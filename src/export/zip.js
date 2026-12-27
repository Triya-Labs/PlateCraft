/**
 * A minimal ZIP writer (stored, not compressed), so several cut files can be
 * handed over as one download.
 * @module export/zip
 */

const CRC = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @param {{name:string, text?:string, bytes?:Uint8Array}[]} files
 * @returns {Uint8Array}
 */
export function toZip(files, when = new Date()) {
  const enc = new TextEncoder();
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const chunks = [], central = [];
  let at = 0;
  const record = (sig, fields) => {
    const size = fields.reduce((s, [n]) => s + n, 4);
    const dv = new DataView(new ArrayBuffer(size));
    dv.setUint32(0, sig, true);
    let o = 4;
    for (const [n, v] of fields) { if (n === 2) dv.setUint16(o, v, true); else dv.setUint32(o, v, true); o += n; }
    return new Uint8Array(dv.buffer);
  };
  for (const f of files) {
    const name = enc.encode(f.name), data = f.bytes || enc.encode(f.text), crc = crc32(data);
    // 0x0800: names are UTF-8
    const shared = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const head = record(0x04034b50, shared);
    chunks.push(head, name, data);
    central.push(record(0x02014b50, [[2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
    at += head.length + name.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  chunks.push(...central, record(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]]));
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
