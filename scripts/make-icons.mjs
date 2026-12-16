// Draws Pulse's app icons as PNG files (no dependencies): `node scripts/make-icons.mjs`.
// Same design as public/pulse.svg: a red-orange gradient square with a white pulse line.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = new URL('../public/icons/', import.meta.url);
mkdirSync(OUT, { recursive: true });

// The pulse line in the SVG's 64×64 space.
const LINE = [
  [10, 34],
  [21, 34],
  [26, 22],
  [34, 44],
  [40, 29],
  [43, 34],
  [54, 34],
];
const A = [0xff, 0x4d, 0x6d];
const B = [0xff, 0x8a, 0x4c];

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * size: pixels. rounded: transparent rounded corners (false = full square, for maskable and
 * Apple icons, which get their shape from the system). scale: line size (maskable needs room).
 */
function draw(size, { rounded, scale = 1 }) {
  const px = Buffer.alloc(size * size * 4);
  const SS = 4; // supersampling
  const r = 18;
  const half = 2.5; // stroke width 5
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = 0;
      let onLine = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((x + (sx + 0.5) / SS) / size) * 64;
          const v = ((y + (sy + 0.5) / SS) / size) * 64;
          let ok = true;
          if (rounded) {
            const cx = Math.min(Math.max(u, r), 64 - r);
            const cy = Math.min(Math.max(v, r), 64 - r);
            ok = Math.hypot(u - cx, v - cy) <= r;
          }
          if (!ok) continue;
          inside++;
          const lu = 32 + (u - 32) / scale;
          const lv = 32 + (v - 32) / scale;
          for (let i = 0; i < LINE.length - 1; i++) {
            if (segDist(lu, lv, LINE[i], LINE[i + 1]) <= half) {
              onLine++;
              break;
            }
          }
        }
      }
      const n = SS * SS;
      const t = (x + y) / (2 * size);
      const bg = A.map((a, i) => a + (B[i] - a) * t);
      const w = inside ? onLine / inside : 0;
      const o = (y * size + x) * 4;
      for (let i = 0; i < 3; i++) px[o + i] = Math.round(bg[i] * (1 - w) + 255 * w);
      px[o + 3] = Math.round((inside / n) * 255);
    }
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgba) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head[8] = 8; // bit depth
  head[9] = 6; // RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const files = {
  'icon-192.png': draw(192, { rounded: true }),
  'icon-512.png': draw(512, { rounded: true }),
  // Maskable: the system crops it to a circle or squircle, so keep the line in the middle 80%.
  'maskable-512.png': draw(512, { rounded: false, scale: 0.78 }),
  'apple-touch-icon.png': draw(180, { rounded: false, scale: 0.9 }),
  'favicon-32.png': draw(32, { rounded: true }),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(new URL(name, OUT), data);
  console.log(name, data.length, 'bytes');
}
