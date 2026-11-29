// Offline OCR + visual Image Text Editor engine (tesseract.js + canvas + pdf-lib).
import { createWorker } from 'tesseract.js';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

function rgbToHex(r, g, b) {
  const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}

function median(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Sample background color from a 2px perimeter around bbox and text color
 * from the pixels inside bbox with strongest contrast against that background.
 */
export function sampleRegionColors(imageData, bbox) {
  const { data, width, height } = imageData;
  if (!data || !width || !height) {
    return { bgColor: '#ffffff', textColor: '#111111' };
  }
  const x0 = Math.max(0, Math.floor(bbox.x));
  const y0 = Math.max(0, Math.floor(bbox.y));
  const x1 = Math.min(width - 1, Math.ceil(bbox.x + bbox.width));
  const y1 = Math.min(height - 1, Math.ceil(bbox.y + bbox.height));

  const bgR = [];
  const bgG = [];
  const bgB = [];

  const pushPx = (x, y, rArr, gArr, bArr) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    if (data[i + 3] < 20) return;
    rArr.push(data[i]);
    gArr.push(data[i + 1]);
    bArr.push(data[i + 2]);
  };

  for (let x = Math.max(0, x0 - 2); x <= Math.min(width - 1, x1 + 2); x += 2) {
    pushPx(x, Math.max(0, y0 - 2), bgR, bgG, bgB);
    pushPx(x, Math.min(height - 1, y1 + 2), bgR, bgG, bgB);
  }
  for (let y = y0; y <= y1; y += 2) {
    pushPx(Math.max(0, x0 - 2), y, bgR, bgG, bgB);
    pushPx(Math.min(width - 1, x1 + 2), y, bgR, bgG, bgB);
  }

  const mBgR = bgR.length ? median(bgR) : 255;
  const mBgG = bgG.length ? median(bgG) : 255;
  const mBgB = bgB.length ? median(bgB) : 255;

  const fgSamples = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 40));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 16));
  for (let y = y0; y <= y1; y += stepY) {
    for (let x = x0; x <= x1; x += stepX) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 20) continue;
      const dist = Math.abs(data[i] - mBgR) + Math.abs(data[i + 1] - mBgG) + Math.abs(data[i + 2] - mBgB);
      if (dist > 45) fgSamples.push({ r: data[i], g: data[i + 1], b: data[i + 2], dist });
    }
  }

  fgSamples.sort((a, b) => b.dist - a.dist);
  const topFg = fgSamples.slice(0, Math.max(1, Math.floor(fgSamples.length * 0.4)));
  const fgR = topFg.length ? median(topFg.map(s => s.r)) : (mBgR > 128 ? 17 : 255);
  const fgG = topFg.length ? median(topFg.map(s => s.g)) : (mBgG > 128 ? 17 : 255);
  const fgB = topFg.length ? median(topFg.map(s => s.b)) : (mBgB > 128 ? 17 : 255);

  return {
    bgColor: rgbToHex(mBgR, mBgG, mBgB),
    textColor: rgbToHex(fgR, fgG, fgB)
  };
}

export async function recognizeImageText(imageSource, options = {}) {
  const { onProgress, imageData = null, nodeLangPath = null } = options;
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

  const workerOptions = isBrowser
    ? {
        workerPath: '/tesseract/worker.min.js',
        corePath: '/tesseract/core',
        langPath: '/tesseract/lang',
        workerBlobURL: false,
        logger: m => onProgress?.(m)
      }
    : {
        ...(nodeLangPath ? { langPath: nodeLangPath } : {}),
        logger: m => onProgress?.(m)
      };

  const worker = await createWorker('eng', 1, workerOptions);
  try {
    const res = await worker.recognize(imageSource, {}, { blocks: true, text: true });
    const regions = [];
    let seq = 0;

    for (const block of res.data.blocks || []) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const text = String(line.text || '').replace(/\r?\n/g, ' ').trim();
          if (!text || !line.bbox) continue;
          const x = Math.max(0, line.bbox.x0);
          const y = Math.max(0, line.bbox.y0);
          const width = Math.max(8, line.bbox.x1 - line.bbox.x0);
          const height = Math.max(8, line.bbox.y1 - line.bbox.y0);
          const colors = imageData
            ? sampleRegionColors(imageData, { x, y, width, height })
            : { bgColor: '#ffffff', textColor: '#111111' };

          regions.push({
            id: `ocr-${++seq}`,
            x,
            y,
            width,
            height,
            originalText: text,
            text,
            confidence: Math.round(line.confidence || 0),
            fontSize: Math.max(8, Math.min(180, Math.round(height * 0.78))),
            fontFamily: 'sans-serif',
            bold: false,
            italic: false,
            align: 'left',
            bgColor: colors.bgColor,
            textColor: colors.textColor,
            maskOriginal: true,
            edited: false,
            isNew: false
          });
        }
      }
    }

    return {
      text: String(res.data.text || '').trim(),
      regions
    };
  } finally {
    await worker.terminate();
  }
}

export function renderEditedImageToCanvas(baseImage, regions, targetCanvas) {
  const w = baseImage.naturalWidth || baseImage.width || 1;
  const h = baseImage.naturalHeight || baseImage.height || 1;
  targetCanvas.width = w;
  targetCanvas.height = h;
  const ctx = targetCanvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(baseImage, 0, 0, w, h);

  for (const r of regions) {
    if (!r.edited && !r.isNew) continue;
    if (r.maskOriginal && r.bgColor && r.bgColor !== 'transparent') {
      ctx.fillStyle = r.bgColor;
      ctx.fillRect(r.x - 2, r.y - 2, r.width + 4, r.height + 4);
    }

    const text = String(r.text || '');
    if (!text.trim()) continue;

    const fontFamily =
      r.fontFamily === 'serif'
        ? 'Georgia, "Times New Roman", serif'
        : r.fontFamily === 'mono'
          ? 'Consolas, "Courier New", monospace'
          : '"Segoe UI", Arial, sans-serif';
    const fontStyle = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}`;
    ctx.font = `${fontStyle}${r.fontSize || 16}px ${fontFamily}`;
    ctx.fillStyle = r.textColor || '#111111';
    ctx.textBaseline = 'middle';

    const lines = text.split(/\r?\n/);
    const lineHeight = (r.fontSize || 16) * 1.2;
    const totalH = lines.length * lineHeight;
    let startY = r.y + Math.max(lineHeight / 2, (r.height - totalH) / 2 + lineHeight / 2);

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x - 2, r.y - 4, r.width + 16, r.height + Math.max(8, totalH));
    ctx.clip();

    for (const ln of lines) {
      let drawX = r.x + 2;
      if (r.align === 'center') {
        ctx.textAlign = 'center';
        drawX = r.x + r.width / 2;
      } else if (r.align === 'right') {
        ctx.textAlign = 'right';
        drawX = r.x + r.width - 2;
      } else {
        ctx.textAlign = 'left';
      }
      ctx.fillText(ln, drawX, startY);
      startY += lineHeight;
    }
    ctx.restore();
  }
}

function safeWinAnsi(text) {
  return String(text || '').replace(/[^\x20-\x7E]/g, '?');
}

export async function createSearchablePdfFromEditedImage(pngBytes, imageWidth, imageHeight, regions = []) {
  const doc = await PDFDocument.create();
  const embedded = await doc.embedPng(pngBytes);
  const maxWidth = 612;
  const scale = imageWidth > maxWidth ? maxWidth / imageWidth : 1;
  const pageW = imageWidth * scale;
  const pageH = imageHeight * scale;
  const page = doc.addPage([pageW, pageH]);

  page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });

  const font = await doc.embedFont(StandardFonts.Helvetica, { subset: true });
  for (const r of regions) {
    const content = safeWinAnsi(r.text || '').trim();
    if (!content) continue;
    const size = Math.max(6, (r.fontSize || 14) * scale);
    const pdfX = r.x * scale;
    const pdfY = pageH - (r.y + r.height * 0.8) * scale;
    page.drawText(content, {
      x: Math.max(0, pdfX),
      y: Math.max(0, pdfY),
      size,
      font,
      color: rgb(0, 0, 0),
      opacity: 0
    });
  }

  return doc.save({ useObjectStreams: false });
}
