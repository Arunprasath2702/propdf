// Generate public/app-icon.png (256x256) and public/app-icon.ico using pure Node.js.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const rgba = new Uint8Array(SIZE * SIZE * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  if (a === 255) {
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    return;
  }
  const srcA = a / 255;
  const invA = 1 - srcA;
  rgba[i] = Math.round(r * srcA + rgba[i] * invA);
  rgba[i + 1] = Math.round(g * srcA + rgba[i + 1] * invA);
  rgba[i + 2] = Math.round(b * srcA + rgba[i + 2] * invA);
  rgba[i + 3] = Math.min(255, Math.round(a + rgba[i + 3] * invA));
}

function insideRoundedRect(x, y, rx, ry, rw, rh, rad) {
  if (x < rx || y < ry || x >= rx + rw || y >= ry + rh) return false;
  const cx = x < rx + rad ? rx + rad : (x >= rx + rw - rad ? rx + rw - rad - 1 : x);
  const cy = y < ry + rad ? ry + rad : (y >= ry + rh - rad ? ry + rh - rad - 1 : y);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rad * rad;
}

// Background rounded app tile with teal -> royal blue gradient
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    if (!insideRoundedRect(x, y, 12, 12, 232, 232, 48)) continue;
    const t = (x + y) / (2 * SIZE);
    const r = Math.round(47 * (1 - t) + 74 * t);
    const g = Math.round(158 * (1 - t) + 108 * t);
    const b = Math.round(143 * (1 - t) + 247 * t);
    setPixel(x, y, r, g, b, 255);
  }
}

// White document sheet with folded top-right corner
for (let y = 46; y < 210; y++) {
  for (let x = 62; x < 194; x++) {
    if (!insideRoundedRect(x, y, 62, 46, 132, 164, 14)) continue;
    const foldEdge = (x - 154) + (86 - y);
    if (x >= 154 && y <= 86 && foldEdge > 0) continue;
    setPixel(x, y, 250, 252, 255, 255);
  }
}

// Folded corner triangle
for (let y = 46; y <= 86; y++) {
  for (let x = 154; x <= 194; x++) {
    if ((x - 154) <= (y - 46) && insideRoundedRect(x, y, 62, 46, 132, 164, 14)) {
      setPixel(x, y, 210, 222, 240, 255);
    }
  }
}

// Accent red/coral PDF ribbon bar + stylized text lines
for (let y = 112; y < 148; y++) {
  for (let x = 76; x < 180; x++) {
    if (insideRoundedRect(x, y, 76, 112, 104, 36, 8)) {
      setPixel(x, y, 224, 82, 96, 255);
    }
  }
}

// Crisp "PDF" pixel-vector glyphs inside the red ribbon
const glyphs = {
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000']
};
['P', 'D', 'F'].forEach((ch, idx) => {
  const ox = 95 + idx * 24;
  const oy = 120;
  glyphs[ch].forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] !== '1') continue;
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          setPixel(ox + rx * 3 + sx, oy + ry * 3 + sy, 255, 255, 255, 255);
        }
      }
    }
  });
});

// Subtle document lines below the badge
for (const [lx, ly, lw] of [[78, 164, 96], [78, 178, 76], [78, 192, 86]]) {
  for (let y = ly; y < ly + 6; y++) {
    for (let x = lx; x < lx + lw; x++) {
      setPixel(x, y, 160, 174, 196, 255);
    }
  }
}

// Encode RGBA buffer as PNG
const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (1 + SIZE * 4);
  raw[rowStart] = 0; // filter type 0
  rgba.copyWithin(0, 0, 0);
  raw.set(rgba.subarray(y * SIZE * 4, (y + 1) * SIZE * 4), rowStart + 1);
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0))
]);

// Wrap the 256x256 PNG inside a valid Windows ICO container
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(0, 0);     // reserved
icoHeader.writeUInt16LE(1, 2);     // ICO type
icoHeader.writeUInt16LE(1, 4);     // 1 image
icoHeader[6] = 0;                  // 256 width (0 means 256)
icoHeader[7] = 0;                  // 256 height
icoHeader[8] = 0;                  // color palette
icoHeader[9] = 0;                  // reserved
icoHeader.writeUInt16LE(1, 10);    // color planes
icoHeader.writeUInt16LE(32, 12);   // bits per pixel
icoHeader.writeUInt32LE(png.length, 14);
icoHeader.writeUInt32LE(22, 18);   // image data offset

const ico = Buffer.concat([icoHeader, png]);

fs.mkdirSync(path.join(process.cwd(), 'public'), { recursive: true });
fs.writeFileSync(path.join(process.cwd(), 'public', 'app-icon.png'), png);
fs.writeFileSync(path.join(process.cwd(), 'public', 'app-icon.ico'), ico);
console.log(`Generated app-icon.png (${png.length} B) and app-icon.ico (${ico.length} B)`);
