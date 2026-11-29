// pdf-lib powered writing operations: annotations, page management, forms,
// merging/splitting, watermarks, headers/footers, page numbers, crop, metadata, and export helpers.
import {
  PDFDocument,
  PDFName,
  PDFArray,
  StandardFonts,
  rgb,
  degrees,
  PageSizes
} from 'pdf-lib';

export { PageSizes };

export async function loadPdfLib(bytes) {
  return PDFDocument.load(bytes, { ignoreEncryption: true });
}

export async function newPdf(width = 612, height = 792, pageCount = 1) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < Math.max(1, pageCount); i++) {
    doc.addPage([width, height]);
  }
  return doc;
}

function hexToRgb(hex = '#000000') {
  const clean = String(hex).replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return rgb(0, 0, 0);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function fontFor(name = 'Helvetica') {
  if (/bold/i.test(name)) return StandardFonts.HelveticaBold;
  if (/times/i.test(name)) return StandardFonts.TimesRoman;
  if (/courier|mono/i.test(name)) return StandardFonts.Courier;
  return StandardFonts.Helvetica;
}

async function embedFontsFor(doc, annotations) {
  const wanted = new Set(['Helvetica', 'HelveticaBold']);
  for (const a of annotations) {
    if (a.type === 'text' || a.type === 'stamp' || a.type === 'note' || a.type === 'header' || a.type === 'footer') {
      wanted.add(a.font || 'Helvetica');
    }
  }
  const cache = {};
  for (const name of wanted) cache[name] = await doc.embedFont(fontFor(name), { subset: true });
  return cache;
}

function pdfPoint(page, x, yTop) {
  return { x, y: page.getHeight() - yTop };
}

function safeWinAnsi(text) {
  return String(text || '').replace(/[^\x20-\x7E\n\r]/g, '?');
}

function targetPagesForRange(doc, pageRange) {
  const total = doc.getPageCount();
  if (!pageRange || !String(pageRange).trim()) {
    return doc.getPages().map((page, index) => ({ page, number: index + 1 }));
  }
  const nums = parsePageRanges(String(pageRange), total);
  return nums.map(n => ({ page: doc.getPage(n - 1), number: n }));
}

/** Bake the working annotation list into the PDF document. */
export async function applyAnnotations(doc, annotations) {
  if (!annotations.length) return;
  const fonts = await embedFontsFor(doc, annotations);
  for (const a of annotations) {
    const pageIndex = (a.page || 1) - 1;
    if (pageIndex < 0 || pageIndex >= doc.getPageCount()) continue;
    const page = doc.getPage(pageIndex);
    const color = hexToRgb(a.color || '#000000');
    const x = a.x || 0;
    const y = a.y || 0;
    const w = a.width || 0;
    const h = a.height || 0;
    const sw = a.lineWidth || 2;

    switch (a.type) {
      case 'highlight':
        page.drawRectangle({
          x, y: page.getHeight() - (y + h), width: w, height: h,
          color, opacity: a.opacity ?? 0.38
        });
        break;
      case 'underline': {
        const yy = page.getHeight() - (y + h);
        page.drawLine({ start: { x, y: yy }, end: { x: x + w, y: yy }, thickness: sw, color });
        break;
      }
      case 'strikeout': {
        const yy = page.getHeight() - (y + h / 2);
        page.drawLine({ start: { x, y: yy }, end: { x: x + w, y: yy }, thickness: sw, color });
        break;
      }
      case 'rect':
        page.drawRectangle({
          x, y: page.getHeight() - (y + h), width: w, height: h,
          borderColor: color, borderWidth: sw, opacity: a.opacity ?? 1
        });
        break;
      case 'ellipse':
        page.drawEllipse({
          x: x + w / 2, y: page.getHeight() - (y + h / 2),
          xScale: Math.max(1, w / 2), yScale: Math.max(1, h / 2),
          borderColor: color, borderWidth: sw
        });
        break;
      case 'line': {
        const pts = a.points || [{ x, y }, { x: x + w, y: y + h }];
        if (pts.length >= 2) {
          page.drawLine({
            start: pdfPoint(page, pts[0].x, pts[0].y),
            end: pdfPoint(page, pts[pts.length - 1].x, pts[pts.length - 1].y),
            thickness: sw, color
          });
        }
        break;
      }
      case 'ink': {
        const pts = a.points || [];
        for (let i = 1; i < pts.length; i++) {
          page.drawLine({
            start: pdfPoint(page, pts[i - 1].x, pts[i - 1].y),
            end: pdfPoint(page, pts[i].x, pts[i].y),
            thickness: sw, color
          });
        }
        break;
      }
      case 'stamp': {
        const font = fonts.HelveticaBold || fonts.Helvetica;
        const size = a.fontSize || 14;
        const label = safeWinAnsi(a.text || 'APPROVED').toUpperCase();
        const padX = 8;
        const boxW = Math.max(w || 0, font.widthOfTextAtSize(label, size) + padX * 2);
        const boxH = Math.max(h || 0, size + 10);
        const boxY = page.getHeight() - (y + boxH);
        page.drawRectangle({
          x, y: boxY, width: boxW, height: boxH,
          borderColor: color, borderWidth: 2,
          color: rgb(1, 1, 1), opacity: 0.9
        });
        page.drawText(label, {
          x: x + padX,
          y: boxY + (boxH - size) / 2 + 2,
          size,
          font,
          color
        });
        break;
      }
      case 'text':
      case 'note': {
        const font = fonts[a.font || 'Helvetica'] || fonts.Helvetica;
        const size = a.fontSize || 14;
        const text = safeWinAnsi(a.text || (a.type === 'note' ? 'Comment' : ''));
        const lines = text.split(/\r?\n/);
        const lineHeight = size * 1.3;
        if (a.type === 'note') {
          const maxLineW = Math.max(...lines.map(l => font.widthOfTextAtSize(l || ' ', size)), 36);
          const boxW = Math.min(280, maxLineW + 12);
          const boxH = lines.length * lineHeight + 8;
          const topY = page.getHeight() - y;
          page.drawRectangle({
            x: x - 2, y: topY - boxH, width: boxW, height: boxH,
            color: hexToRgb(a.backgroundColor || '#fff3b0'),
            borderColor: color, borderWidth: 1, opacity: 0.92
          });
        }
        lines.forEach((line, idx) => {
          const pos = pdfPoint(page, x + 2, y + size + idx * lineHeight);
          page.drawText(line, { x: pos.x, y: pos.y, size, font, color });
        });
        break;
      }
      case 'image':
      case 'signature': {
        let img = a.image;
        if (!img) break;
        if (!img.data && img.dataUrl) {
          img = await embedImageFromDataUrl(img.dataUrl);
        }
        if (!img?.data) break;
        const embedded = img.type === 'image/png'
          ? await doc.embedPng(img.data)
          : await doc.embedJpg(img.data);
        page.drawImage(embedded, {
          x, y: page.getHeight() - (y + h), width: w, height: h, opacity: a.opacity ?? 1
        });
        break;
      }
      default:
        break;
    }
  }
}

export function rotatePage(doc, pageNumber, degreesValue) {
  const page = doc.getPage(pageNumber - 1);
  page.setRotation(degrees((page.getRotation().angle + degreesValue + 360) % 360));
}

export function deletePages(doc, pageNumbers) {
  const indices = pageNumbers.map(n => n - 1).filter(i => i >= 0 && i < doc.getPageCount()).sort((a, b) => b - a);
  for (const i of indices) doc.removePage(i);
}

export async function duplicatePage(doc, pageNumber, copies = 1) {
  const idx = pageNumber - 1;
  for (let c = 0; c < copies; c++) {
    const [copied] = await doc.copyPages(doc, [idx]);
    doc.insertPage(idx + 1 + c, copied);
  }
}

export async function insertBlankPage(doc, index, size = PageSizes.A4) {
  const target = Math.max(0, Math.min(index - 1, doc.getPageCount()));
  doc.insertPage(target, size);
  return doc;
}

/** Move a page and return a rebuilt document (pdf-lib has no in-place movePage). */
export async function movePage(doc, fromIndex, toIndex) {
  const order = doc.getPageIndices();
  const from = Math.max(0, Math.min(fromIndex, order.length - 1));
  const to = Math.max(0, Math.min(toIndex, order.length - 1));
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, order);
  copied.forEach(p => out.addPage(p));
  return out;
}

export async function extractPages(doc, pageNumbers) {
  const indices = pageNumbers.map(n => n - 1).filter(i => i >= 0 && i < doc.getPageCount());
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, indices);
  copied.forEach(p => out.addPage(p));
  return out;
}

export async function mergeDocuments(target, sources) {
  for (const bytes of sources) {
    const src = await loadPdfLib(bytes);
    const pages = await target.copyPages(src, src.getPageIndices());
    pages.forEach(p => target.addPage(p));
  }
  return target;
}

export function parsePageRanges(input, maxPage) {
  const result = new Set();
  if (!input?.trim()) return [...result];
  for (const part of input.split(/[,\s]+/)) {
    if (!part) continue;
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const start = Math.max(1, parseInt(m[1], 10));
    const end = Math.min(maxPage, parseInt(m[2] || m[1], 10));
    if (start <= end) for (let i = start; i <= end; i++) result.add(i);
  }
  return [...result].sort((a, b) => a - b);
}

export async function splitByRanges(doc, rangesString) {
  const groups = (rangesString || '').split(';').map(s => s.trim()).filter(Boolean);
  const outputs = [];
  for (const group of groups) {
    const pages = parsePageRanges(group, doc.getPageCount());
    if (!pages.length) continue;
    const out = await extractPages(doc, pages);
    outputs.push({ name: `pages-${group.replace(/[^\d-]+/g, '_')}.pdf`, bytes: await out.save() });
  }
  return outputs;
}

export async function addHeaderFooter(doc, options) {
  const {
    header = '', footer = '', pageNumbers = false,
    startNumber = 1, fontSize = 10, margin = 24,
    fontName = 'Helvetica', color = '#333333', pageRange = ''
  } = options || {};
  const font = await doc.embedFont(fontFor(fontName), { subset: true });
  const rgbColor = hexToRgb(color);
  const total = doc.getPageCount();
  const targets = targetPagesForRange(doc, pageRange);
  for (const { page, number } of targets) {
    const width = page.getWidth();
    const height = page.getHeight();
    if (header) {
      const safeHeader = safeWinAnsi(header);
      const textWidth = font.widthOfTextAtSize(safeHeader, fontSize);
      page.drawText(safeHeader, { x: (width - textWidth) / 2, y: height - margin, size: fontSize, font, color: rgbColor });
    }
    if (footer) {
      const safeFooter = safeWinAnsi(footer);
      const textWidth = font.widthOfTextAtSize(safeFooter, fontSize);
      page.drawText(safeFooter, { x: (width - textWidth) / 2, y: margin, size: fontSize, font, color: rgbColor });
    }
    if (pageNumbers) {
      const label = `${number - 1 + Number(startNumber || 1)}`;
      const tw = font.widthOfTextAtSize(label, fontSize);
      page.drawText(label, { x: width - margin - tw, y: margin, size: fontSize, font, color: rgbColor });
    }
  }
  return total;
}

export async function addPageNumbers(doc, options = {}) {
  const {
    startNumber = 1,
    position = 'bottom-center',
    format = 'number',
    fontSize = 10,
    margin = 24,
    color = '#333333',
    pageRange = ''
  } = options;
  const font = await doc.embedFont(StandardFonts.Helvetica, { subset: true });
  const rgbColor = hexToRgb(color);
  const targets = targetPagesForRange(doc, pageRange);
  const totalShown = doc.getPageCount() - 1 + Number(startNumber || 1);
  for (const { page, number } of targets) {
    const displayNum = number - 1 + Number(startNumber || 1);
    let label = String(displayNum);
    if (format === 'page-of') label = `Page ${displayNum} of ${totalShown}`;
    else if (format === 'slash') label = `${displayNum} / ${totalShown}`;
    const width = page.getWidth();
    const height = page.getHeight();
    const tw = font.widthOfTextAtSize(label, fontSize);
    const y = position.startsWith('top') ? height - margin : margin;
    let x = (width - tw) / 2;
    if (position.endsWith('left')) x = margin;
    else if (position.endsWith('right')) x = width - margin - tw;
    page.drawText(label, { x, y, size: fontSize, font, color: rgbColor });
  }
}

export async function addWatermark(doc, text, options = {}) {
  const {
    fontSize = 60,
    angle = 45,
    color = '#cccccc',
    opacity = 0.25,
    fontName = 'HelveticaBold',
    pageRange = '',
    position = 'center',
    xPercent = 50,
    yPercent = 50,
    offsetX = 0,
    offsetY = 0,
    margin = 36
  } = options;
  const font = await doc.embedFont(fontFor(fontName), { subset: true });
  const safeText = safeWinAnsi(text);
  const targets = targetPagesForRange(doc, pageRange);
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  for (const { page } of targets) {
    const box = page.getCropBox?.() || { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() };
    const w = font.widthOfTextAtSize(safeText, fontSize);
    const h = font.heightAtSize?.(fontSize, { descender: false }) ?? fontSize * 0.72;

    // Rotate the center of the unrotated text box (w/2, h/2) around baseline origin (0,0)
    const dx = (w / 2) * cos - (h / 2) * sin;
    const dy = (w / 2) * sin + (h / 2) * cos;
    const halfW = Math.abs((w / 2) * cos) + Math.abs((h / 2) * sin);
    const halfH = Math.abs((w / 2) * sin) + Math.abs((h / 2) * cos);

    let cx = box.x + box.width / 2;
    let cy = box.y + box.height / 2;

    if (position === 'custom') {
      const xp = Math.max(0, Math.min(100, Number(xPercent ?? 50))) / 100;
      const yp = Math.max(0, Math.min(100, Number(yPercent ?? 50))) / 100;
      cx = box.x + box.width * xp;
      cy = box.y + box.height * (1 - yp);
    } else {
      if (position.includes('left')) cx = box.x + Math.min(box.width / 2, margin + halfW);
      else if (position.includes('right')) cx = box.x + Math.max(box.width / 2, box.width - margin - halfW);

      if (position.startsWith('top')) cy = box.y + Math.max(box.height / 2, box.height - margin - halfH);
      else if (position.startsWith('bottom')) cy = box.y + Math.min(box.height / 2, margin + halfH);
    }

    cx += Number(offsetX) || 0;
    cy += Number(offsetY) || 0;

    page.drawText(safeText, {
      x: cx - dx,
      y: cy - dy,
      size: fontSize,
      font,
      color: hexToRgb(color),
      opacity,
      rotate: degrees(angle)
    });
  }
}

export async function cropPages(doc, options = {}) {
  const { left = 0, right = 0, top = 0, bottom = 0, pageRange = '' } = options;
  const targets = targetPagesForRange(doc, pageRange);
  for (const { page } of targets) {
    const w = page.getWidth();
    const h = page.getHeight();
    page.setCropBox(
      Math.max(0, left),
      Math.max(0, bottom),
      Math.max(10, w - left - right),
      Math.max(10, h - top - bottom)
    );
  }
}

function resolveFieldPageNumber(doc, field) {
  try {
    const widgets = field.acroField.getWidgets();
    if (!widgets.length) return 1;
    const pRef = widgets[0].P?.();
    const pages = doc.getPages();
    if (pRef) {
      const idx = pages.findIndex(p => p.ref === pRef);
      if (idx >= 0) return idx + 1;
    }
    const widgetRef = doc.context.getObjectRef?.(widgets[0].dict);
    if (widgetRef) {
      for (let i = 0; i < pages.length; i++) {
        const annots = pages[i].node.lookupMaybe(PDFName.of('Annots'), PDFArray);
        if (annots && annots.asArray().includes(widgetRef)) return i + 1;
      }
    }
  } catch { /* fallback */ }
  return 1;
}

export function getFormFields(doc) {
  try {
    const form = doc.getForm();
    return form.getFields().map(field => {
      const typeName = field.constructor.name;
      let kind = 'text';
      let value = '';
      let options = [];
      try {
        if (typeName === 'PDFCheckBox') {
          kind = 'checkbox';
          value = field.isChecked();
        } else if (typeName === 'PDFDropdown' || typeName === 'PDFOptionList') {
          kind = typeName === 'PDFDropdown' ? 'dropdown' : 'optionList';
          options = field.getOptions?.() || [];
          const sel = field.getSelected?.() || [];
          value = sel[0] ?? '';
        } else if (typeName === 'PDFRadioGroup') {
          kind = 'radio';
          options = field.getOptions?.() || [];
          value = field.getSelected?.() ?? '';
        } else if (typeName === 'PDFButton') {
          kind = 'button';
          value = field.getName();
        } else {
          value = field.getText?.() ?? '';
        }
      } catch { /* fallback */ }
      return {
        name: field.getName(),
        type: typeName,
        kind,
        value,
        options,
        page: resolveFieldPageNumber(doc, field)
      };
    });
  } catch {
    return [];
  }
}

export function fillFormFields(doc, values) {
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values || {})) {
    try {
      const field = form.getField(name);
      if (field.setText) {
        field.setText(String(value ?? ''));
      } else if (field.check && field.uncheck) {
        if (value) field.check();
        else field.uncheck();
      } else if (field.select) {
        if (value === '' || value === null || value === undefined) field.clear?.();
        else field.select(String(value));
      }
    } catch { /* field type mismatch — ignore */ }
  }
}

export function flattenForm(doc) {
  doc.getForm().flatten();
}

export function setMetadata(doc, meta = {}) {
  if (meta.title !== undefined) doc.setTitle(String(meta.title));
  if (meta.author !== undefined) doc.setAuthor(String(meta.author));
  if (meta.subject !== undefined) doc.setSubject(String(meta.subject));
  if (meta.keywords !== undefined) {
    const list = Array.isArray(meta.keywords)
      ? meta.keywords
      : String(meta.keywords).split(',').map(s => s.trim()).filter(Boolean);
    doc.setKeywords(list);
  }
}

export async function savePdf(doc, options = {}) {
  return doc.save({ useObjectStreams: false, ...options });
}

export async function downloadBytes(bytes, fileName) {
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'document.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function downloadDataUrl(dataUrl, fileName) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function embedImageFromDataUrl(dataUrl) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  if (blob.type === 'image/png' || blob.type === 'image/jpeg') {
    const buffer = await blob.arrayBuffer();
    return { data: new Uint8Array(buffer), type: blob.type };
  }
  return convertImageBlobToPng(blob);
}

export async function normalizeImageFileToBytes(file) {
  if (file.type === 'image/png' || file.type === 'image/jpeg') {
    return { data: new Uint8Array(await file.arrayBuffer()), type: file.type };
  }
  return convertImageBlobToPng(file);
}

function convertImageBlobToPng(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 1;
        canvas.height = img.naturalHeight || img.height || 1;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(async outBlob => {
          URL.revokeObjectURL(url);
          if (!outBlob) return reject(new Error('Could not encode image to PNG'));
          resolve({ data: new Uint8Array(await outBlob.arrayBuffer()), type: 'image/png' });
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Unsupported image format'));
    };
    img.src = url;
  });
}
