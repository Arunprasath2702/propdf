// Headless verification of the core PDF engine without a browser.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { createCanvas } from '@napi-rs/canvas';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell } from 'docx';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  loadPdfLib, newPdf, savePdf, applyAnnotations, rotatePage, deletePages,
  duplicatePage, insertBlankPage, movePage, extractPages, mergeDocuments,
  splitByRanges, addWatermark, addHeaderFooter, addPageNumbers, cropPages,
  getFormFields, fillFormFields, flattenForm, setMetadata
} from '../src/core/pdfLibEditor.js';
import { wordToPdfBytes, pdfToWordBytes } from '../src/core/wordConverter.js';
import { pdfPagesToImages, buildImagesZipBytes } from '../src/core/pdfToImage.js';
import {
  recordFileAccess, recordFileModification, getFileHistory, getFileHistoryCounts,
  getHistoryEntryBytes, removeFileHistoryEntry, clearFileHistory
} from '../src/core/fileHistory.js';
import {
  recognizeImageText, renderEditedImageToCanvas,
  createSearchablePdfFromEditedImage, sampleRegionColors
} from '../src/core/imageTextEditor.js';

async function createSamplePdfBytes() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([612, 792]);
  const p2 = doc.addPage([612, 792]);
  p1.drawText('PRO PDF Test Page 1', { x: 50, y: 720, size: 18, font });
  p2.drawText('PRO PDF Test Page 2', { x: 50, y: 720, size: 18, font });

  const form = doc.getForm();
  const nameField = form.createTextField('full_name');
  nameField.setText('');
  nameField.addToPage(p1, { x: 50, y: 640, width: 200, height: 24 });

  const agreeField = form.createCheckBox('agree_terms');
  agreeField.addToPage(p1, { x: 50, y: 600, width: 18, height: 18 });

  const roleField = form.createDropdown('role_select');
  roleField.addOptions(['Viewer', 'Editor', 'Admin']);
  roleField.addToPage(p2, { x: 50, y: 640, width: 180, height: 24 });

  return savePdf(doc);
}

const samplePath = [
  'C:/Users/DELL/Downloads/Arunprasath_Resume_Updated.pdf',
  'C:/Users/DELL/Downloads/board_certificate.pdf'
].find(p => fs.existsSync(p));

const bytes = samplePath
  ? new Uint8Array(fs.readFileSync(samplePath))
  : await createSamplePdfBytes();

const assert = (cond, msg) => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`PASS: ${msg}`);
};

const blank = await newPdf(612, 792, 2);
assert(blank.getPageCount() === 2, 'newPdf creates requested page count');

const doc = await loadPdfLib(bytes.slice());
const originalPages = doc.getPageCount();
assert(originalPages > 0, `opened PDF (${originalPages} pages)`);

// Tiny valid 1x1 PNG for image/signature baking verification
const tinyPng = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
), c => c.charCodeAt(0));

// Annotations
await applyAnnotations(doc, [
  { type: 'highlight', page: 1, x: 40, y: 40, width: 180, height: 18, color: '#ffd600' },
  { type: 'underline', page: 1, x: 40, y: 70, width: 180, height: 14, color: '#ff0000', lineWidth: 2 },
  { type: 'strikeout', page: 1, x: 40, y: 85, width: 180, height: 14, color: '#ff0000', lineWidth: 2 },
  { type: 'rect', page: 1, x: 40, y: 100, width: 120, height: 60, color: '#00aa00', lineWidth: 2 },
  { type: 'ellipse', page: 1, x: 180, y: 100, width: 80, height: 50, color: '#0000ff', lineWidth: 2 },
  { type: 'line', page: 1, points: [{ x: 40, y: 170 }, { x: 180, y: 170 }], color: '#333333', lineWidth: 2 },
  { type: 'ink', page: 1, points: [{ x: 40, y: 190 }, { x: 80, y: 205 }, { x: 120, y: 190 }], color: '#333333', lineWidth: 2 },
  { type: 'note', page: 1, x: 260, y: 180, text: 'Review note', color: '#e6a23c', fontSize: 12 },
  { type: 'stamp', page: 1, x: 260, y: 220, text: 'APPROVED', color: '#e05260', fontSize: 14 },
  { type: 'text', page: 1, x: 50, y: 260, width: 220, height: 24, text: 'Hello from PRO PDF', fontSize: 14 },
  { type: 'signature', page: 1, x: 50, y: 300, width: 60, height: 30, image: { data: tinyPng, type: 'image/png' } }
]);
const saved = await savePdf(doc);
assert(saved.length > bytes.length, 'all annotation types baked and saved');

const reopened = await loadPdfLib(saved.slice());
assert(reopened.getPageCount() === originalPages, 'save/reopen preserves page count');

// Verify baked text & stamp are extractable with pdf.js
const pdfjsDoc = await pdfjs.getDocument({ data: saved.slice(), useSystemFonts: true }).promise;
const text = (await (await pdfjsDoc.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
assert(text.includes('Hello from PRO PDF'), 'baked text is present in PDF content');
assert(text.includes('APPROVED'), 'baked stamp is present in PDF content');

// Page operations on a fresh doc
const ops = await loadPdfLib(bytes.slice());
rotatePage(ops, 1, 90);
assert(ops.getPage(0).getRotation().angle === 90, 'rotate page');

await duplicatePage(ops, 1, 1);
assert(ops.getPageCount() === originalPages + 1, 'duplicate page');

await insertBlankPage(ops, 1);
const afterInsert = ops.getPageCount();
assert(afterInsert === originalPages + 2, 'insert blank page');

const reordered = await movePage(ops, 0, 2);
assert(reordered.getPageCount() === ops.getPageCount(), 'move page rebuilds document');

const extracted = await extractPages(ops, [1, 2]);
assert(extracted.getPageCount() === 2, 'extract pages');

const other = await loadPdfLib(bytes.slice());
await mergeDocuments(ops, [await savePdf(other)]);
assert(ops.getPageCount() > afterInsert, 'merge PDF');

const split = await splitByRanges(ops, '1-2; 3');
assert(split.length === 2 && split[0].bytes.length > 0, 'split PDF into groups');

await addWatermark(ops, 'CONFIDENTIAL', { fontSize: 40, opacity: 0.2, angle: 45, position: 'center' });
let opsBytes = await savePdf(ops);
assert(opsBytes.length > 0, 'watermark applied');

// Verify rotated watermark is centered on the page
const wmDoc = await newPdf(612, 792, 1);
await addWatermark(wmDoc, 'CONFIDENTIAL', { fontSize: 60, angle: 45, position: 'center' });
const wmBytes = await savePdf(wmDoc);
const wmPdfJs = await pdfjs.getDocument({ data: wmBytes, useSystemFonts: true }).promise;
const wmItems = (await (await wmPdfJs.getPage(1)).getTextContent()).items;
const wmItem = wmItems.find(i => i.str.includes('CONFIDENTIAL'));
const [, , , , tx, ty] = wmItem.transform;
const cx = tx + (wmItem.width * Math.cos(Math.PI / 4)) / 2;
const cy = ty + (wmItem.width * Math.sin(Math.PI / 4)) / 2;
assert(Math.abs(cx - 306) < 40 && Math.abs(cy - 396) < 40, `rotated watermark centered near (306,396), got (${cx.toFixed(1)},${cy.toFixed(1)})`);

const wmCornerDoc = await newPdf(612, 792, 1);
await addWatermark(wmCornerDoc, 'TOP', { fontSize: 24, angle: 0, position: 'top-right' });
await addWatermark(wmCornerDoc, 'CUSTOM', { fontSize: 24, angle: 0, position: 'custom', xPercent: 25, yPercent: 75 });
const wmCornerBytes = await savePdf(wmCornerDoc);
const wmCornerJs = await pdfjs.getDocument({ data: wmCornerBytes, useSystemFonts: true }).promise;
const wmCornerItems = (await (await wmCornerJs.getPage(1)).getTextContent()).items;
const topItem = wmCornerItems.find(i => i.str === 'TOP');
const customItem = wmCornerItems.find(i => i.str === 'CUSTOM');
assert(topItem.transform[4] > 400 && topItem.transform[5] > 700, 'top-right watermark placed near top-right');
assert(customItem.transform[4] < 200 && customItem.transform[5] < 250, 'custom watermark placed at (25%, 75%)');

let opsReloaded = await loadPdfLib(opsBytes);
await addHeaderFooter(opsReloaded, { header: 'Header', footer: 'Footer', pageNumbers: true });
opsBytes = await savePdf(opsReloaded);
assert(opsBytes.length > 0, 'header/footer applied');

opsReloaded = await loadPdfLib(opsBytes);
await addPageNumbers(opsReloaded, { startNumber: 5, position: 'bottom-center', format: 'page-of' });
const numberedBytes = await savePdf(opsReloaded);
const numberedPdfJs = await pdfjs.getDocument({ data: numberedBytes.slice(), useSystemFonts: true }).promise;
const numberedText = (await (await numberedPdfJs.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
assert(numberedText.includes('Page 5 of'), `page numbers applied with custom start number (got: ${numberedText})`);

opsReloaded = await loadPdfLib(numberedBytes);
cropPages(opsReloaded, { left: 10, right: 10, top: 10, bottom: 10 });
opsBytes = await savePdf(opsReloaded);
assert(opsBytes.length > 0, 'crop applied');

opsReloaded = await loadPdfLib(opsBytes);
setMetadata(opsReloaded, { title: 'Test Title', author: 'Test Author', subject: 'Testing', keywords: 'pdf, studio' });
assert(opsReloaded.getTitle() === 'Test Title', 'metadata updated');

deletePages(opsReloaded, [opsReloaded.getPageCount()]);
assert(opsReloaded.getPageCount() > 0, 'delete page');

// Form field inventory, fill, reset, and flatten on synthetic form PDF
const formBytes = await createSamplePdfBytes();
const formDoc = await loadPdfLib(formBytes);
const fields = getFormFields(formDoc);
assert(fields.length === 3, 'form field inventory detects text, checkbox, dropdown');
assert(fields.find(f => f.name === 'role_select')?.page === 2, 'form field resolves actual page number');

fillFormFields(formDoc, { full_name: 'Jane Doe', agree_terms: true, role_select: 'Editor' });
const afterFill = getFormFields(formDoc);
assert(afterFill.find(f => f.name === 'full_name')?.value === 'Jane Doe', 'text form field filled');
assert(afterFill.find(f => f.name === 'agree_terms')?.value === true, 'checkbox form field checked');
assert(afterFill.find(f => f.name === 'role_select')?.value === 'Editor', 'dropdown form field selected');

flattenForm(formDoc);
assert(getFormFields(formDoc).length === 0, 'flatten form converts fields to static page content');

// Word (.docx) -> PDF and PDF -> Word (.docx) round-trip
const wordDoc = new Document({
  sections: [{
    children: [
      new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Quarterly Summary')] }),
      new Paragraph({ children: [new TextRun({ text: 'Bold intro ', bold: true }), new TextRun('and body copy.')] }),
      new Table({
        rows: [
          new TableRow({
            children: [
              new TableCell({ children: [new Paragraph('Metric')] }),
              new TableCell({ children: [new Paragraph('Value')] })
            ]
          })
        ]
      })
    ]
  }]
});
const sampleDocxBytes = new Uint8Array(await Packer.toArrayBuffer(wordDoc));
const convertedPdfBytes = await wordToPdfBytes(sampleDocxBytes);
const convertedPdfJs = await pdfjs.getDocument({ data: convertedPdfBytes.slice(), useSystemFonts: true }).promise;
const convertedPdfText = (await (await convertedPdfJs.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
assert(convertedPdfText.includes('Quarterly Summary') && convertedPdfText.includes('Metric'), 'Word to PDF preserves headings and tables');

const roundTripDocxBytes = await pdfToWordBytes(convertedPdfJs, { mode: 'editable' });
const roundTripZip = await JSZip.loadAsync(roundTripDocxBytes);
const roundTripXml = await roundTripZip.file('word/document.xml').async('text');
assert(roundTripXml.includes('Quarterly Summary') && roundTripXml.includes('Bold intro'), 'PDF to Word generates valid .docx with extracted text');

// Image Text Editor: render sample image -> offline OCR -> edit region -> searchable PDF
const imgCanvas = createCanvas(480, 140);
const ictx = imgCanvas.getContext('2d');
ictx.fillStyle = '#ffffff';
ictx.fillRect(0, 0, 480, 140);
ictx.fillStyle = '#111111';
ictx.font = 'bold 34px Arial';
ictx.fillText('INVOICE 2026', 40, 82);
const samplePng = imgCanvas.toBuffer('image/png');
const sampleImgData = ictx.getImageData(0, 0, 480, 140);

const ocrResult = await recognizeImageText(samplePng, {
  imageData: sampleImgData,
  nodeLangPath: path.join(process.cwd(), 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int')
});
assert(ocrResult.regions.length >= 1 && ocrResult.text.toUpperCase().includes('INVOICE'), `OCR detected image text (got: ${ocrResult.text})`);

const sampled = sampleRegionColors(sampleImgData, ocrResult.regions[0]);
assert(sampled.bgColor.startsWith('#') && sampled.textColor.startsWith('#'), 'region background/text color sampling works');

ocrResult.regions[0].text = 'PAID 2026';
ocrResult.regions[0].edited = true;
const outCanvas = createCanvas(480, 140);
renderEditedImageToCanvas(imgCanvas, ocrResult.regions, outCanvas);
const editedPng = outCanvas.toBuffer('image/png');
const searchablePdf = await createSearchablePdfFromEditedImage(new Uint8Array(editedPng), 480, 140, ocrResult.regions);
const ocrPdfJs = await pdfjs.getDocument({ data: searchablePdf.slice(), useSystemFonts: true }).promise;
const ocrPdfText = (await (await ocrPdfJs.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
assert(ocrPdfText.includes('PAID 2026'), 'Image Text Editor produces searchable PDF with edited text');

// PDF to Image conversion (PNG, JPG, and ZIP packaging)
const sampleImgPdfBytes = await createSamplePdfBytes();
const sampleImgPdfJs = await pdfjs.getDocument({ data: sampleImgPdfBytes.slice(), useSystemFonts: true }).promise;
const pngImages = await pdfPagesToImages(sampleImgPdfJs, [1, 2], {
  maxWidth: 600,
  format: 'png',
  createCanvas: (w, h) => createCanvas(w, h)
});
assert(
  pngImages.length === 2 &&
  pngImages[0].width === 600 &&
  pngImages[0].bytes[0] === 0x89 && pngImages[0].bytes[1] === 0x50,
  'PDF to Image renders PNG pages at requested width'
);

const jpgImages = await pdfPagesToImages(sampleImgPdfJs, [1], {
  maxWidth: 400,
  format: 'jpeg',
  quality: 0.85,
  createCanvas: (w, h) => createCanvas(w, h)
});
assert(
  jpgImages.length === 1 &&
  jpgImages[0].ext === 'jpg' &&
  jpgImages[0].bytes[0] === 0xff && jpgImages[0].bytes[1] === 0xd8,
  'PDF to Image encodes JPEG pages'
);

const imagesZipBytes = await buildImagesZipBytes(pngImages, 'sample-doc');
const loadedImagesZip = await JSZip.loadAsync(imagesZipBytes);
assert(
  Boolean(loadedImagesZip.file('sample-doc-page-1.png')) &&
  Boolean(loadedImagesZip.file('sample-doc-page-2.png')),
  'PDF to Image packages multi-page exports into a valid ZIP archive'
);

// Recent & Modified Files tracking
await clearFileHistory();
const accEntry = await recordFileAccess({
  fileName: 'Contract.pdf',
  bytes: sampleImgPdfBytes,
  numPages: 2,
  actionLabel: 'Opened PDF'
});
const modEntry = await recordFileModification({
  fileName: 'Contract-edited.pdf',
  bytes: sampleImgPdfBytes,
  numPages: 2,
  actionLabel: 'Saved PDF'
});
const counts = getFileHistoryCounts();
assert(counts.total === 2 && counts.accessed === 1 && counts.modified === 1, 'fileHistory counts accessed and modified files');
assert(getFileHistory({ filter: 'modified' })[0].fileName === 'Contract-edited.pdf', 'fileHistory filters modified files');
const cached = await getHistoryEntryBytes(accEntry.id);
assert(cached.bytes && cached.bytes.length === sampleImgPdfBytes.length, 'fileHistory retrieves cached file bytes');
await removeFileHistoryEntry(modEntry.id);
assert(getFileHistoryCounts().total === 1, 'fileHistory removes individual entries');
await clearFileHistory();
assert(getFileHistoryCounts().total === 0, 'fileHistory clears all entries');

console.log('\nAll core engine tests passed.');
