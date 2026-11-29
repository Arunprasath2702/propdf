// pdf.js powered rendering, selectable text layer, text extraction, links, outline and metadata.
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const renderTasks = new WeakMap();
const textLayerTasks = new WeakMap();

export async function loadPdfJs(bytes, password = '') {
  const data = bytes.slice(); // pdf.js detaches buffers
  const doc = await pdfjsLib.getDocument({
    data,
    password,
    useSystemFonts: true,
    isEvalSupported: false,
    cMapUrl: '/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/standard_fonts/'
  }).promise;
  return doc;
}

export function getViewport(page, scale) {
  return page.getViewport({ scale });
}

export async function renderPageToCanvas(page, canvas, scale) {
  const viewport = page.getViewport({ scale });
  const outputScale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(viewport.width * outputScale);
  canvas.height = Math.floor(viewport.height * outputScale);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.setTransform(outputScale, 0, 0, outputScale, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  if (renderTasks.has(canvas)) {
    try { renderTasks.get(canvas).cancel(); } catch { /* ignore */ }
  }
  const task = page.render({ canvasContext: ctx, viewport });
  renderTasks.set(canvas, task);
  try {
    await task.promise;
  } catch (err) {
    if (err?.name !== 'RenderingCancelledException') throw err;
  }
  return viewport;
}

export async function renderTextLayer(page, container, viewport) {
  if (!container || typeof pdfjsLib.TextLayer !== 'function') return;
  if (textLayerTasks.has(container)) {
    try { textLayerTasks.get(container).cancel(); } catch { /* ignore */ }
  }
  container.innerHTML = '';
  container.style.width = `${viewport.width}px`;
  container.style.height = `${viewport.height}px`;
  container.style.setProperty('--total-scale-factor', String(viewport.scale));
  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: page.streamTextContent(),
    container,
    viewport
  });
  textLayerTasks.set(container, textLayer);
  try {
    await textLayer.render();
  } catch (err) {
    if (err?.name !== 'AbortException' && err?.name !== 'RenderingCancelledException') {
      console.warn('TextLayer render skipped:', err?.message || err);
    }
  }
}

export async function renderThumbnail(doc, pageNumber, maxWidth = 150) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = maxWidth / base.width;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

export function pageRect(page, viewport, item) {
  const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
  const x = tx[4];
  const baseline = tx[5];
  const height = item.height || Math.hypot(tx[2], tx[3]);
  return {
    x,
    y: baseline - height,
    width: item.width || 0,
    height
  };
}

export async function getPageTextItems(page) {
  const content = await page.getTextContent();
  return content.items.filter(i => i.str && i.str.trim());
}

export async function getPageText(page) {
  const items = await getPageTextItems(page);
  return items.map(i => i.str).join(' ');
}

export async function getPageLinks(doc, pageNumber) {
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const annots = await page.getAnnotations();
    return annots
      .filter(a => a.subtype === 'Link' && Array.isArray(a.rect) && (a.url || a.dest))
      .map(a => {
        const [x1, y1, x2, y2] = pdfjsLib.Util.normalizeRect(
          viewport.convertToViewportRectangle(a.rect)
        );
        return {
          x: x1,
          y: y1,
          width: Math.max(4, x2 - x1),
          height: Math.max(4, y2 - y1),
          url: a.url || null,
          dest: a.dest || null
        };
      });
  } catch {
    return [];
  }
}

export async function resolveDestinationPage(doc, dest) {
  try {
    let resolved = dest;
    if (typeof resolved === 'string') resolved = await doc.getDestination(resolved);
    if (!Array.isArray(resolved) || !resolved.length) return null;
    const ref = resolved[0];
    if (typeof ref === 'number') return ref + 1;
    const idx = await doc.getPageIndex(ref);
    return idx + 1;
  } catch {
    return null;
  }
}

export async function searchDocument(doc, query, onProgress) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const items = await getPageTextItems(page);
    let row = [];
    let rowY = null;
    const flush = () => {
      if (!row.length) return;
      const text = row.map(r => r.text).join(' ');
      const index = text.toLowerCase().indexOf(needle);
      if (index >= 0) {
        const directHits = row.filter(r => r.text.toLowerCase().includes(needle)).map(r => r.rect);
        const rects = directHits.length ? directHits : row.filter(r => r.text.trim()).map(r => r.rect);
        results.push({ page: n, text: excerpt(text, needle), rects, rowY: rowY ?? rects[0]?.y ?? 0 });
      }
      row = [];
      rowY = null;
    };
    for (const item of items) {
      const rect = pageRect(page, viewport, item);
      if (rowY === null) rowY = rect.y;
      if (Math.abs(rect.y - rowY) > Math.max(3, rect.height * 0.6)) flush();
      row.push({ text: item.str, rect });
      rowY = rect.y;
    }
    flush();
    onProgress?.(n, doc.numPages);
  }
  return results;
}

function excerpt(text, needle) {
  const i = text.toLowerCase().indexOf(needle);
  if (i < 0) return text.slice(0, 120);
  const start = Math.max(0, i - 45);
  const end = Math.min(text.length, i + needle.length + 65);
  return `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export async function getOutline(doc) {
  try { return (await doc.getOutline()) || []; } catch { return []; }
}

export async function getMetadata(doc) {
  try {
    const info = await doc.getMetadata();
    return info?.info || {};
  } catch { return {}; }
}

export async function getAttachments(doc) {
  try { return (await doc.getAttachments()) || {}; } catch { return {}; }
}

export function transformRectForZoom(rect, zoomFactor) {
  return {
    x: rect.x * zoomFactor,
    y: rect.y * zoomFactor,
    width: rect.width * zoomFactor,
    height: rect.height * zoomFactor
  };
}
