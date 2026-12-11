// Pure-JS PDF page to PNG / JPG / WebP image conversion and ZIP packaging.
import JSZip from 'jszip';

export const IMAGE_FORMATS = Object.freeze({
  png: { ext: 'png', mime: 'image/png', label: 'PNG (Lossless)' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg', label: 'JPG (Compact)' },
  webp: { ext: 'webp', mime: 'image/webp', label: 'WebP (Modern)' }
});

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function encodeCanvas(canvas, mime, quality) {
  // Node @napi-rs/canvas support
  if (typeof canvas.toBuffer === 'function' && typeof document === 'undefined') {
    const q = Math.round((quality ?? 0.92) * 100);
    const buf = mime === 'image/png'
      ? canvas.toBuffer('image/png')
      : canvas.toBuffer(mime, q);
    const bytes = new Uint8Array(buf);
    return { bytes, mime, dataUrl: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}` };
  }

  // Browser canvas.toBlob
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality));
    if (blob) {
      const actualMime = blob.type || mime;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return { bytes, mime: actualMime, dataUrl: `data:${actualMime};base64,${bytesToBase64(bytes)}` };
    }
  }

  // Fallback to dataURL
  const dataUrl = canvas.toDataURL(mime, quality);
  const actualMime = dataUrl.match(/^data:([^;]+);/)?.[1] || mime;
  const bin = atob(dataUrl.split(',')[1] || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime: actualMime, dataUrl };
}

/**
 * Render one PDF.js page into an encoded PNG, JPG, or WebP image.
 */
export async function renderPdfPageToImage(pdfjsDoc, pageNumber, {
  maxWidth = 1800,
  format = 'png',
  quality = 0.92,
  background = '#ffffff',
  createCanvas = null
} = {}) {
  const fmt = IMAGE_FORMATS[format] || IMAGE_FORMATS.png;
  const page = await pdfjsDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const targetWidth = Math.max(64, Number(maxWidth) || 1800);
  const scale = targetWidth / Math.max(1, baseViewport.width);
  const viewport = page.getViewport({ scale });

  const width = Math.max(1, Math.round(viewport.width));
  const height = Math.max(1, Math.round(viewport.height));

  const canvas = createCanvas
    ? createCanvas(width, height)
    : (() => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      return c;
    })();

  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  const encoded = await encodeCanvas(canvas, fmt.mime, quality);
  const resolvedFormat = Object.values(IMAGE_FORMATS).find(f => f.mime === encoded.mime) || fmt;

  return {
    page: pageNumber,
    width,
    height,
    ext: resolvedFormat.ext,
    mime: encoded.mime,
    bytes: encoded.bytes,
    dataUrl: encoded.dataUrl
  };
}

/**
 * Convert multiple PDF pages to encoded images.
 */
export async function pdfPagesToImages(pdfjsDoc, pageNumbers, options = {}) {
  const { onProgress, ...renderOpts } = options;
  const results = [];
  const list = [...(pageNumbers || [])];
  for (let i = 0; i < list.length; i++) {
    const img = await renderPdfPageToImage(pdfjsDoc, list[i], renderOpts);
    results.push(img);
    onProgress?.(i + 1, list.length, img);
  }
  return results;
}

/**
 * Package converted page images into a single ZIP archive.
 */
export async function buildImagesZipBytes(images, baseName = 'document') {
  const safeBase = String(baseName || 'document')
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim() || 'document';
  const zip = new JSZip();
  for (const img of images) {
    zip.file(`${safeBase}-page-${img.page}.${img.ext}`, img.bytes);
  }
  return zip.generateAsync({ type: 'uint8array' });
}
