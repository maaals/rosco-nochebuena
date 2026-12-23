// Genera los iconos PNG de la app sin dependencias: node tools/make-icons.mjs
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
fs.mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

function icon(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const N = 25, cx = size / 2, cy = size / 2, R = size * 0.33, dot = size * 0.038;
  const dots = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * 2 * Math.PI - Math.PI / 2;
    return [cx + R * Math.cos(a), cy + R * Math.sin(a), i < 9 ? [34, 197, 94] : i === 9 ? [255, 209, 102] : i < 12 ? [239, 68, 68] : [79, 157, 255]];
  });
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const t = Math.hypot(x - cx, y - size * 0.2) / size;
      let col = [Math.round(27 - 20 * t), Math.round(63 - 45 * t), Math.round(150 - 100 * t)];
      for (const [dx, dy, c] of dots) if (Math.hypot(x - dx, y - dy) <= dot) col = c;
      if (Math.hypot(x - cx, y - cy) <= size * 0.12) col = [255, 209, 102];
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = Math.max(0, col[0]); raw[o + 1] = Math.max(0, col[1]); raw[o + 2] = Math.max(0, col[2]); raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const s of [192, 512]) fs.writeFileSync(path.join(out, `icon-${s}.png`), icon(s));
console.log('Iconos creados en', out);
