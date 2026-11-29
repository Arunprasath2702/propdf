// Resize the source logo into public/logo.png, public/app-icon.png, and multi-size public/app-icon.ico.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const defaultSrc = 'C:/Users/DELL/.gemini/antigravity/brain/bc7cf4e6-7834-4902-af71-462d62306c0c/.user_uploaded/media_1795837260634_86a4b390.png';
const srcPath = process.argv[2] || defaultSrc;
const publicDir = path.join(process.cwd(), 'public');
fs.mkdirSync(publicDir, { recursive: true });

const img = await loadImage(srcPath);

function renderPng(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size, size);
  return canvas.toBuffer('image/png');
}

const logo128 = renderPng(128);
const icon256 = renderPng(256);

// Pack multi-resolution PNG-compressed ICO (256, 64, 48, 32, 16)
const icoSizes = [256, 64, 48, 32, 16];
const pngBuffers = icoSizes.map(s => (s === 256 ? icon256 : renderPng(s)));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // ICO
header.writeUInt16LE(icoSizes.length, 4);

const entries = [];
let offset = 6 + 16 * icoSizes.length;
for (let i = 0; i < icoSizes.length; i++) {
  const s = icoSizes[i];
  const buf = pngBuffers[i];
  const entry = Buffer.alloc(16);
  entry[0] = s >= 256 ? 0 : s;
  entry[1] = s >= 256 ? 0 : s;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(buf.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += buf.length;
}

const ico = Buffer.concat([header, ...entries, ...pngBuffers]);

fs.writeFileSync(path.join(publicDir, 'logo.png'), logo128);
fs.writeFileSync(path.join(publicDir, 'app-icon.png'), icon256);
fs.writeFileSync(path.join(publicDir, 'app-icon.ico'), ico);
console.log(`Generated logo.png (${logo128.length} B), app-icon.png (${icon256.length} B), app-icon.ico (${ico.length} B)`);
