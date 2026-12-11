// High-level application actions shared by the ribbon, tabs, keyboard, and menus.
import {
  state, set, Tool, pushUndo, undo, redo, setStatus, setTool, setActiveView, emitEvent,
  syncActiveDocRecord, loadDocRecordIntoState, clearActiveDocumentState
} from './core/state.js';
import { loadPdfJs, getOutline, getMetadata, searchDocument } from './core/pdfjsEngine.js';
import {
  loadPdfLib, newPdf, savePdf, downloadBytes, applyAnnotations, rotatePage, deletePages,
  duplicatePage, insertBlankPage, movePage, extractPages, mergeDocuments, parsePageRanges,
  splitByRanges, addHeaderFooter, addPageNumbers, addWatermark, cropPages, getFormFields,
  fillFormFields, flattenForm, setMetadata, normalizeImageFileToBytes, PageSizes
} from './core/pdfLibEditor.js';
import { wordToPdfBytes, pdfToWordBytes } from './core/wordConverter.js';
import { IMAGE_FORMATS, pdfPagesToImages, buildImagesZipBytes } from './core/pdfToImage.js';
import {
  recordFileAccess, recordFileModification, getFileHistory, getFileHistoryCounts,
  getHistoryEntryBytes, removeFileHistoryEntry, clearFileHistory, formatHistoryTime
} from './core/fileHistory.js';
import {
  renderDocument, refreshOverlays, scrollToPage, deleteSelectedAnnotation, clearSelection
} from './ui/viewer.js';
import { refreshAllPanels, renderSearchResults, renderProperties, renderFields } from './ui/panels.js';
import { toast, openModal, el, fileToBytes } from './ui/dom.js';

function requireDoc() {
  if (!state.pdfLibDoc) {
    toast('Open a PDF first');
    return false;
  }
  return true;
}

export async function reloadFromPdfLib({ preserveScroll = true, historyAction = 'Modified PDF' } = {}) {
  const bytes = await savePdf(state.pdfLibDoc);
  state.pdfBytes = bytes;
  state.pdfLibDoc = await loadPdfLib(bytes);
  const doc = await loadPdfJs(bytes, state.password);
  state.formFields = getFormFields(state.pdfLibDoc);
  set({
    pdfjsDoc: doc,
    numPages: doc.numPages,
    currentPage: Math.max(1, Math.min(state.currentPage, doc.numPages)),
    outline: await getOutline(doc),
    metadata: await getMetadata(doc),
    fileSize: bytes.length,
    isDirty: true
  });
  await renderDocument({ preserveScroll });
  await refreshAllPanels();
  recordFileModification({
    fileName: state.fileName,
    bytes,
    numPages: doc.numPages,
    actionLabel: historyAction,
    fileType: 'pdf',
    mime: 'application/pdf'
  });
  return bytes;
}

export async function commitAnnotations({ skipUndo = false } = {}) {
  if (!state.annotations.length || !state.pdfLibDoc) return false;
  if (!skipUndo) pushUndo();
  await applyAnnotations(state.pdfLibDoc, state.annotations);
  state.annotations = [];
  state.selection = null;
  await reloadFromPdfLib({ historyAction: 'Applied annotations' });
  setStatus('Annotations applied');
  return true;
}

export function showHome() {
  setActiveView('home');
}

export function showWorkspace() {
  setActiveView('workspace');
}

export function activateRibbonTab(tab) {
  state.toolbarTab = tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  setActiveView('workspace');
  emitEvent('ribbon-refresh');
}

async function createAndActivateDocTab({
  fileName, bytes, libDoc, pdfjsDoc, password = '', isDirty = false,
  historyAction = 'Opened PDF', alsoRecordModified = false
}) {
  syncActiveDocRecord();
  const id = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const record = {
    id,
    fileName,
    fileSize: bytes.length,
    pdfBytes: bytes,
    pdfjsDoc,
    pdfLibDoc: libDoc,
    numPages: pdfjsDoc.numPages,
    currentPage: 1,
    zoom: state.zoom,
    zoomFactor: state.zoomFactor,
    viewMode: state.viewMode,
    annotations: [],
    formFields: getFormFields(libDoc),
    searchQuery: '',
    searchResults: [],
    searchIndex: -1,
    outline: await getOutline(pdfjsDoc),
    metadata: await getMetadata(pdfjsDoc),
    password,
    isDirty,
    historyStack: [],
    futureStack: []
  };
  state.docs.push(record);
  loadDocRecordIntoState(record);
  setActiveView('workspace');
  emitEvent('docs-changed');
  set({
    fileName: record.fileName,
    fileSize: record.fileSize,
    pdfjsDoc: record.pdfjsDoc,
    numPages: record.numPages,
    currentPage: 1
  });
  await renderDocument();
  await refreshAllPanels();
  setStatus(`${state.fileName} · ${state.numPages} page${state.numPages === 1 ? '' : 's'}`);
  recordFileAccess({
    fileName: record.fileName,
    bytes,
    numPages: record.numPages,
    actionLabel: historyAction,
    mime: 'application/pdf'
  });
  if (alsoRecordModified) {
    recordFileModification({
      fileName: record.fileName,
      bytes,
      numPages: record.numPages,
      actionLabel: historyAction,
      fileType: 'pdf',
      mime: 'application/pdf'
    });
  }
}

export async function switchDocTab(id) {
  const target = state.docs.find(d => d.id === id);
  if (!target) return;
  if (id === state.activeDocId) {
    setActiveView('workspace');
    return;
  }
  syncActiveDocRecord();
  loadDocRecordIntoState(target);
  setActiveView('workspace');
  emitEvent('docs-changed');
  set({
    fileName: target.fileName,
    fileSize: target.fileSize,
    pdfjsDoc: target.pdfjsDoc,
    numPages: target.numPages,
    currentPage: target.currentPage,
    zoom: target.zoom,
    zoomFactor: target.zoomFactor,
    isDirty: target.isDirty
  });
  await renderDocument();
  await refreshAllPanels();
  setStatus(`${state.fileName} · ${state.numPages} page${state.numPages === 1 ? '' : 's'}`);
  recordFileAccess({
    fileName: record.fileName,
    bytes,
    numPages: record.numPages,
    actionLabel: historyAction,
    mime: 'application/pdf'
  });
  if (alsoRecordModified) {
    recordFileModification({
      fileName: record.fileName,
      bytes,
      numPages: record.numPages,
      actionLabel: historyAction,
      fileType: 'pdf',
      mime: 'application/pdf'
    });
  }
}

export async function closeDocTab(id) {
  const idx = state.docs.findIndex(d => d.id === id);
  if (idx < 0) return;
  const closing = state.docs[idx];
  try { closing.pdfjsDoc?.destroy?.(); } catch { /* ignore */ }
  state.docs.splice(idx, 1);
  if (!state.docs.length) {
    clearActiveDocumentState();
    setActiveView('home');
    emitEvent('docs-changed');
    set({ numPages: 0, currentPage: 1, isDirty: false });
    await renderDocument();
    await refreshAllPanels();
    setStatus('Ready — open a PDF to begin');
    return;
  }
  if (state.activeDocId === id) {
    const next = state.docs[Math.min(idx, state.docs.length - 1)];
    loadDocRecordIntoState(next);
    emitEvent('docs-changed');
    set({
      fileName: next.fileName,
      fileSize: next.fileSize,
      pdfjsDoc: next.pdfjsDoc,
      numPages: next.numPages,
      currentPage: next.currentPage,
      isDirty: next.isDirty
    });
    await renderDocument();
    await refreshAllPanels();
    setStatus(`${state.fileName} · ${state.numPages} page${state.numPages === 1 ? '' : 's'}`);
  } else {
    emitEvent('docs-changed');
  }
}

export async function openFiles(files) {
  const list = [...files].filter(f => /\.(pdf|docx)$/i.test(f.name) || f.type === 'application/pdf');
  if (!list.length) { toast('Please choose a PDF or .docx Word file'); return; }
  for (const file of list) {
    setStatus(`Opening ${file.name}…`);
    try {
      const raw = await fileToBytes(file);
      if (/\.docx$/i.test(file.name)) {
        const pdfBytes = await wordToPdfBytes(raw);
        const libDoc = await loadPdfLib(pdfBytes);
        const pdfjsDoc = await loadPdfJs(pdfBytes);
        const pdfName = file.name.replace(/\.docx$/i, '.pdf');
        await createAndActivateDocTab({
          fileName: pdfName,
          bytes: pdfBytes,
          libDoc,
          pdfjsDoc,
          isDirty: true,
          historyAction: 'Word → PDF',
          alsoRecordModified: true
        });
        toast(`Converted ${file.name} to PDF`);
        continue;
      }
      const bytes = raw;
      const auth = await tryOpenWithPassword(bytes, file.name);
      if (!auth) {
        setStatus('Open cancelled');
        continue;
      }
      const libDoc = await loadPdfLib(bytes);
      await createAndActivateDocTab({
        fileName: file.name,
        bytes,
        libDoc,
        pdfjsDoc: auth.doc,
        password: auth.password,
        isDirty: false
      });
      toast(`Opened ${file.name}`);
    } catch (err) {
      console.error(err);
      toast(`Could not open ${file.name}: ${err.message}`);
      setStatus(`Open failed: ${err.message}`);
    }
  }
}

async function tryOpenWithPassword(bytes, fileName) {
  let password = '';
  let attemptError = '';
  while (true) {
    try {
      const doc = await loadPdfJs(bytes.slice(), password);
      return { doc, password };
    } catch (err) {
      const msg = String(err?.message || '');
      if (!/password|encrypt/i.test(msg)) throw err;
      const entered = await promptPassword(fileName, attemptError);
      if (entered === null) return null;
      password = entered;
      attemptError = 'Incorrect password. Please try again.';
    }
  }
}

function promptPassword(fileName, errorText = '') {
  return new Promise(resolve => {
    let settled = false;
    const finish = val => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const input = el('input', { type: 'password', placeholder: 'Document password' });
    const children = [
      el('p', { class: 'modal-note', text: `${fileName} is password protected.` }),
      input
    ];
    if (errorText) {
      children.push(el('p', { class: 'modal-note', style: { color: 'var(--danger)' }, text: errorText }));
    }
    openModal({
      title: 'Password required',
      body: el('div', {}, children),
      confirmLabel: 'Unlock',
      onConfirm: () => { finish(input.value || ''); },
      onCancel: () => { finish(null); }
    });
    setTimeout(() => input.focus(), 40);
  });
}

export function newBlankPdfDialog() {
  openModal({
    title: 'Create blank PDF',
    body: (() => {
      const name = el('input', { type: 'text', value: 'Untitled.pdf' });
      const size = el('select', {}, [
        el('option', { value: 'Letter', text: 'US Letter (612 × 792 pt)' }),
        el('option', { value: 'A4', text: 'A4 (595 × 842 pt)' }),
        el('option', { value: 'Legal', text: 'US Legal (612 × 1008 pt)' })
      ]);
      const orientation = el('select', {}, [
        el('option', { value: 'portrait', text: 'Portrait' }),
        el('option', { value: 'landscape', text: 'Landscape' })
      ]);
      const pages = el('input', { type: 'number', min: 1, max: 100, value: 1 });
      const wrap = el('div', {}, [
        el('label', { text: 'File name' }), name,
        el('label', { text: 'Page size' }), size,
        el('label', { text: 'Orientation' }), orientation,
        el('label', { text: 'Pages' }), pages
      ]);
      wrap._name = name; wrap._size = size; wrap._orientation = orientation; wrap._pages = pages;
      return wrap;
    })(),
    confirmLabel: 'Create',
    onConfirm: async body => {
      const dims = PageSizes[body._size.value] || PageSizes.Letter;
      const landscape = body._orientation.value === 'landscape';
      const w = landscape ? dims[1] : dims[0];
      const h = landscape ? dims[0] : dims[1];
      const count = Math.max(1, Math.min(100, Number(body._pages.value) || 1));
      const libDoc = await newPdf(w, h, count);
      const bytes = await savePdf(libDoc);
      const pdfjsDoc = await loadPdfJs(bytes);
      const rawName = (body._name.value || 'Untitled.pdf').trim();
      const fileName = /\.pdf$/i.test(rawName) ? rawName : `${rawName}.pdf`;
      await createAndActivateDocTab({ fileName, bytes, libDoc, pdfjsDoc, isDirty: true, historyAction: 'Created Blank PDF', alsoRecordModified: true });
      toast(`Created ${fileName}`);
    }
  });
}

export async function saveDocument(customFileName) {
  if (!requireDoc()) return;
  setStatus('Preparing PDF…');
  try {
    const baseBytes = state.pdfBytes || await savePdf(state.pdfLibDoc);
    const copy = await loadPdfLib(baseBytes);
    if (state.annotations.length) await applyAnnotations(copy, state.annotations);
    const bytes = await savePdf(copy);
    const name = customFileName || (state.fileName.replace(/\.pdf$/i, '') + '-edited.pdf');
    await downloadBytes(bytes, name);
    recordFileModification({
      fileName: name,
      bytes,
      numPages: copy.getPageCount(),
      actionLabel: customFileName ? 'Saved PDF As' : 'Saved PDF',
      fileType: 'pdf',
      mime: 'application/pdf'
    });
    set({ isDirty: state.annotations.length > 0 }, 'dirty');
    setStatus(`Saved ${name}${state.annotations.length ? ' (annotations still editable)' : ''}`);
    toast(`Saved ${name}`);
  } catch (err) {
    console.error(err);
    toast(`Save failed: ${err.message}`);
    setStatus(`Save failed: ${err.message}`);
  }
}

export function saveAsDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Save PDF As',
    body: (() => {
      const defaultName = state.fileName.replace(/\.pdf$/i, '') + '-copy.pdf';
      const input = el('input', { type: 'text', value: defaultName });
      const bake = el('input', { type: 'checkbox', checked: true });
      const row = el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
        bake, ' Include pending annotations in saved PDF'
      ]);
      const wrap = el('div', {}, [el('label', { text: 'File name' }), input, row]);
      wrap._input = input; wrap._bake = bake;
      return wrap;
    })(),
    confirmLabel: 'Save',
    onConfirm: async body => {
      const raw = (body._input.value || 'document.pdf').trim();
      const fileName = /\.pdf$/i.test(raw) ? raw : `${raw}.pdf`;
      if (body._bake.checked) {
        await saveDocument(fileName);
      } else {
        const bytes = await savePdf(state.pdfLibDoc);
        await downloadBytes(bytes, fileName);
        recordFileModification({
          fileName,
          bytes,
          numPages: state.numPages,
          actionLabel: 'Saved PDF As',
          fileType: 'pdf',
          mime: 'application/pdf'
        });
        toast(`Saved ${fileName}`);
      }
    }
  });
}

export async function undoAction() {
  try {
    if (await undo()) { await reloadFromPdfLib({ historyAction: 'Undo edit' }); toast('Undo'); }
    else toast('Nothing to undo');
  } catch (err) {
    console.error(err);
    toast(`Undo failed: ${err.message}`);
  }
}

export async function redoAction() {
  try {
    if (await redo()) { await reloadFromPdfLib({ historyAction: 'Redo edit' }); toast('Redo'); }
    else toast('Nothing to redo');
  } catch (err) {
    console.error(err);
    toast(`Redo failed: ${err.message}`);
  }
}

export function setZoom(value) {
  if (value === 'fit-width' || value === 'fit-page') set({ zoom: value });
  else {
    const z = Math.max(0.25, Math.min(4, Number(value) || 1));
    set({ zoom: z, zoomFactor: z });
  }
  renderDocument({ preserveScroll: true });
}

export function zoomBy(factor) {
  const current = typeof state.zoom === 'number' ? state.zoom : state.zoomFactor || 1;
  setZoom(Math.max(0.25, Math.min(4, Number((current * factor).toFixed(2)))));
}

export function toggleViewMode() {
  const next = state.viewMode === 'continuous' ? 'single' : 'continuous';
  set({ viewMode: next });
  renderDocument();
  toast(next === 'single' ? 'Single page view' : 'Continuous scroll view');
  emitEvent('view-mode', next);
}

export function printDocument() {
  if (!requireDoc()) return;
  window.print();
}

export async function search(query) {
  if (!requireDoc()) return;
  state.searchQuery = query;
  setStatus(`Searching for “${query}”…`);
  const results = await searchDocument(state.pdfjsDoc, query);
  set({ searchResults: results, searchIndex: results.length ? 0 : -1 }, 'search');
  refreshOverlays();
  renderSearchResults();
  setStatus(`${results.length} result${results.length === 1 ? '' : 's'}`);
  if (results.length) scrollToPage(results[0].page);
}

export function stepSearchResult(delta) {
  if (!state.searchResults.length) return;
  const count = state.searchResults.length;
  const next = ((state.searchIndex < 0 ? 0 : state.searchIndex) + delta + count) % count;
  import('./ui/viewer.js').then(v => v.highlightSearchResult(next));
}

/* ---------------- Page / organize operations ---------------- */

async function mutatePages(fn, message) {
  if (!requireDoc()) return;
  pushUndo();
  if (state.annotations.length) {
    await applyAnnotations(state.pdfLibDoc, state.annotations);
    state.annotations = [];
    state.selection = null;
  }
  const result = await fn(state.pdfLibDoc);
  if (result && result !== state.pdfLibDoc) state.pdfLibDoc = result;
  await reloadFromPdfLib({ historyAction: message || 'Modified PDF' });
  setStatus(message);
  toast(message);
}

export function rotateSelected(degreesValue, pageNum = state.currentPage) {
  if (!requireDoc()) return;
  return mutatePages(doc => rotatePage(doc, pageNum, degreesValue), `Page ${pageNum} rotated`);
}

export function deletePagesDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Delete pages',
    body: (() => {
      const input = el('input', { type: 'text', value: String(state.currentPage), placeholder: 'e.g. 2, 5-7' });
      const wrap = el('div', {}, [el('label', { text: `Pages to delete (1-${state.numPages})` }), input]);
      wrap._input = input;
      return wrap;
    })(),
    confirmLabel: 'Delete',
    onConfirm: body => {
      const pages = parsePageRanges(body._input.value, state.numPages);
      if (!pages.length) { toast('Enter valid page numbers'); return false; }
      if (pages.length >= state.numPages) { toast('Cannot delete all pages'); return false; }
      return mutatePages(doc => deletePages(doc, pages), `Deleted ${pages.length} page(s)`);
    }
  });
}

export function duplicatePageDialog(defaultPage = state.currentPage) {
  if (!requireDoc()) return;
  openModal({
    title: 'Duplicate page',
    body: (() => {
      const page = el('input', { type: 'number', min: 1, max: state.numPages, value: defaultPage });
      const copies = el('input', { type: 'number', min: 1, max: 20, value: 1 });
      const wrap = el('div', {}, [
        el('label', { text: 'Page number' }), page,
        el('label', { text: 'Copies' }), copies
      ]);
      wrap._page = page; wrap._copies = copies;
      return wrap;
    })(),
    confirmLabel: 'Duplicate',
    onConfirm: body => mutatePages(
      doc => duplicatePage(doc, Number(body._page.value) || 1, Number(body._copies.value) || 1),
      'Page duplicated'
    )
  });
}

export function insertBlankDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Insert blank page',
    body: (() => {
      const page = el('input', { type: 'number', min: 1, max: state.numPages + 1, value: state.currentPage + 1 });
      const size = el('select', {}, [
        el('option', { value: 'match', text: 'Match current page size' }),
        el('option', { value: 'Letter', text: 'US Letter' }),
        el('option', { value: 'A4', text: 'A4' })
      ]);
      const wrap = el('div', {}, [
        el('label', { text: 'Insert before page' }), page,
        el('label', { text: 'Page size' }), size
      ]);
      wrap._input = page; wrap._size = size;
      return wrap;
    })(),
    confirmLabel: 'Insert',
    onConfirm: body => mutatePages(doc => {
      let dims = PageSizes.A4;
      if (body._size.value === 'match') {
        const refPage = doc.getPage(Math.max(0, state.currentPage - 1));
        dims = [refPage.getWidth(), refPage.getHeight()];
      } else if (PageSizes[body._size.value]) {
        dims = PageSizes[body._size.value];
      }
      return insertBlankPage(doc, Number(body._input.value) || 1, dims);
    }, 'Blank page inserted')
  });
}

export function extractPagesDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Extract pages',
    body: (() => {
      const input = el('input', { type: 'text', value: String(state.currentPage), placeholder: 'e.g. 1-3, 7' });
      const openTab = el('input', { type: 'checkbox', checked: true });
      const row = el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
        openTab, ' Open extracted PDF in a new tab (also downloads copy)'
      ]);
      const wrap = el('div', {}, [el('label', { text: `Pages to extract (1-${state.numPages})` }), input, row]);
      wrap._input = input; wrap._openTab = openTab;
      return wrap;
    })(),
    confirmLabel: 'Extract',
    onConfirm: async body => {
      const pages = parsePageRanges(body._input.value, state.numPages);
      if (!pages.length) { toast('Enter valid page numbers'); return false; }
      const out = await extractPages(state.pdfLibDoc, pages);
      const bytes = await savePdf(out);
      const name = `${state.fileName.replace(/\.pdf$/i, '')}-extracted.pdf`;
      await downloadBytes(bytes, name);
      recordFileModification({
        fileName: name,
        bytes,
        numPages: out.getPageCount(),
        actionLabel: 'Extracted pages',
        fileType: 'pdf',
        mime: 'application/pdf'
      });
      if (body._openTab.checked) {
        const pdfjsDoc = await loadPdfJs(bytes);
        await createAndActivateDocTab({ fileName: name, bytes, libDoc: out, pdfjsDoc, isDirty: false, historyAction: 'Extracted pages' });
      }
      toast(`Extracted ${pages.length} page(s)`);
    }
  });
}

export function mergeDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Merge PDF files',
    body: (() => {
      const input = el('input', { type: 'file', accept: '.pdf,application/pdf' });
      input.multiple = true;
      const wrap = el('div', {}, [
        el('p', { class: 'modal-note', text: 'Selected files will be appended after the current document.' }),
        input
      ]);
      wrap._input = input;
      return wrap;
    })(),
    confirmLabel: 'Merge',
    onConfirm: async body => {
      const files = [...body._input.files];
      if (!files.length) { toast('Select at least one PDF file'); return false; }
      const bytes = [];
      for (const f of files) bytes.push(await fileToBytes(f));
      await mutatePages(async doc => { await mergeDocuments(doc, bytes); }, `Merged ${files.length} file(s)`);
    }
  });
}

export function splitDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Split document',
    body: (() => {
      const input = el('input', { type: 'text', placeholder: '1-3; 4-6; 7' });
      const wrap = el('div', {}, [
        el('p', { class: 'modal-note', text: 'Use semicolons to separate output groups. Each group becomes a PDF.' }),
        el('label', { text: `Page groups (1-${state.numPages})` }), input
      ]);
      wrap._input = input;
      return wrap;
    })(),
    confirmLabel: 'Split',
    onConfirm: async body => {
      const outputs = await splitByRanges(state.pdfLibDoc, body._input.value);
      if (!outputs.length) { toast('No valid page groups'); return false; }
      for (const out of outputs) {
        const outName = `${state.fileName.replace(/\.pdf$/i, '')}-${out.name}`;
        await downloadBytes(out.bytes, outName);
        recordFileModification({
          fileName: outName,
          bytes: out.bytes,
          actionLabel: 'Split PDF',
          fileType: 'pdf',
          mime: 'application/pdf'
        });
      }
      toast(`Created ${outputs.length} PDFs`);
    }
  });
}

export function reorderPagesDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Move page',
    body: (() => {
      const from = el('input', { type: 'number', min: 1, max: state.numPages, value: state.currentPage });
      const to = el('input', { type: 'number', min: 1, max: state.numPages, value: 1 });
      const wrap = el('div', {}, [el('label', { text: 'From page' }), from, el('label', { text: 'To position' }), to]);
      wrap._from = from; wrap._to = to;
      return wrap;
    })(),
    confirmLabel: 'Move',
    onConfirm: body => mutatePages(
      doc => movePage(doc, (Number(body._from.value) || 1) - 1, (Number(body._to.value) || 1) - 1),
      'Page moved'
    )
  });
}

export function pageNumbersDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Add page numbers',
    body: (() => {
      const start = el('input', { type: 'number', value: 1, min: 1 });
      const position = el('select', {}, [
        el('option', { value: 'bottom-center', text: 'Bottom Center' }),
        el('option', { value: 'bottom-right', text: 'Bottom Right' }),
        el('option', { value: 'bottom-left', text: 'Bottom Left' }),
        el('option', { value: 'top-center', text: 'Top Center' }),
        el('option', { value: 'top-right', text: 'Top Right' }),
        el('option', { value: 'top-left', text: 'Top Left' })
      ]);
      const format = el('select', {}, [
        el('option', { value: 'number', text: '1, 2, 3…' }),
        el('option', { value: 'page-of', text: 'Page 1 of N' }),
        el('option', { value: 'slash', text: '1 / N' })
      ]);
      const fontSize = el('input', { type: 'number', value: 10, min: 6, max: 36 });
      const range = el('input', { type: 'text', placeholder: `All pages (1-${state.numPages})` });
      const wrap = el('div', {}, [
        el('label', { text: 'Start number' }), start,
        el('label', { text: 'Position' }), position,
        el('label', { text: 'Format' }), format,
        el('label', { text: 'Font size' }), fontSize,
        el('label', { text: 'Page range (optional)' }), range
      ]);
      wrap._start = start; wrap._position = position; wrap._format = format;
      wrap._fontSize = fontSize; wrap._range = range;
      return wrap;
    })(),
    confirmLabel: 'Add page numbers',
    onConfirm: body => mutatePages(
      doc => addPageNumbers(doc, {
        startNumber: Number(body._start.value) || 1,
        position: body._position.value,
        format: body._format.value,
        fontSize: Number(body._fontSize.value) || 10,
        pageRange: body._range.value
      }),
      'Page numbers added'
    )
  });
}

/* ---------------- Edit / convert operations ---------------- */

export function addImageDialog() {
  if (!requireDoc()) return;
  const input = el('input', { type: 'file', accept: 'image/*' });
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      set({ overlayImage: reader.result });
      setTool(Tool.IMAGE);
      toast('Click on a page to place the image');
    };
    reader.readAsDataURL(f);
  });
  input.click();
}

export function stampDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Choose stamp',
    body: (() => {
      const preset = el('select', {}, [
        el('option', { value: 'APPROVED', text: 'APPROVED' }),
        el('option', { value: 'CONFIDENTIAL', text: 'CONFIDENTIAL' }),
        el('option', { value: 'DRAFT', text: 'DRAFT' }),
        el('option', { value: 'REVIEWED', text: 'REVIEWED' }),
        el('option', { value: 'FINAL', text: 'FINAL' }),
        el('option', { value: 'VOID', text: 'VOID' }),
        el('option', { value: 'CUSTOM', text: 'Custom text…' })
      ]);
      preset.value = ['APPROVED', 'CONFIDENTIAL', 'DRAFT', 'REVIEWED', 'FINAL', 'VOID'].includes(state.stampText)
        ? state.stampText : 'CUSTOM';
      const custom = el('input', { type: 'text', value: state.stampText || 'APPROVED', placeholder: 'Stamp text' });
      const color = el('input', { type: 'color', value: state.toolColor === '#ffd600' ? '#e05260' : state.toolColor });
      preset.addEventListener('change', () => {
        if (preset.value !== 'CUSTOM') custom.value = preset.value;
      });
      const wrap = el('div', {}, [
        el('label', { text: 'Preset' }), preset,
        el('label', { text: 'Stamp text' }), custom,
        el('label', { text: 'Stamp color' }), color
      ]);
      wrap._custom = custom; wrap._color = color;
      return wrap;
    })(),
    confirmLabel: 'Use stamp',
    onConfirm: body => {
      const text = (body._custom.value || 'APPROVED').trim();
      if (!text) return false;
      state.stampText = text;
      state.toolColor = body._color.value;
      setTool(Tool.STAMP);
      toast(`Stamp "${text}" active — click on a page to place`);
    }
  });
}

export function createSignatureDialog() {
  openModal({
    title: 'Create signature',
    width: '540px',
    body: (() => {
      let mode = 'draw';
      let penColor = '#111111';

      const tabBar = el('div', { class: 'sig-tabs' });
      const btnDraw = el('button', { class: 'btn small primary', type: 'button', text: 'Draw' });
      const btnType = el('button', { class: 'btn small', type: 'button', text: 'Type' });
      const btnUpload = el('button', { class: 'btn small', type: 'button', text: 'Upload image' });
      tabBar.append(btnDraw, btnType, btnUpload);

      const drawPane = el('div', {});
      const drawCanvas = el('canvas', { width: 480, height: 150 });
      drawCanvas.style.cssText = 'background:#fff;border:1px solid #ccc;border-radius:6px;width:100%;cursor:crosshair;touch-action:none;';
      const dctx = drawCanvas.getContext('2d');
      dctx.lineCap = 'round';
      dctx.lineJoin = 'round';
      dctx.lineWidth = 2.6;
      dctx.strokeStyle = penColor;

      let drawingSig = false;
      let hasDrawn = false;
      const canvasPt = e => {
        const r = drawCanvas.getBoundingClientRect();
        return {
          x: (e.clientX - r.left) * (drawCanvas.width / r.width),
          y: (e.clientY - r.top) * (drawCanvas.height / r.height)
        };
      };
      drawCanvas.addEventListener('pointerdown', e => {
        drawingSig = true;
        hasDrawn = true;
        const p = canvasPt(e);
        dctx.strokeStyle = penColor;
        dctx.beginPath();
        dctx.moveTo(p.x, p.y);
        drawCanvas.setPointerCapture?.(e.pointerId);
      });
      drawCanvas.addEventListener('pointermove', e => {
        if (!drawingSig) return;
        const p = canvasPt(e);
        dctx.lineTo(p.x, p.y);
        dctx.stroke();
      });
      drawCanvas.addEventListener('pointerup', () => { drawingSig = false; });

      const colorRow = el('div', { class: 'sig-colors' });
      const clearBtn = el('button', {
        class: 'btn small', type: 'button', text: 'Clear',
        onclick: () => { dctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height); hasDrawn = false; }
      });
      ['#111111', '#1a4fd8', '#c62828'].forEach(c => {
        colorRow.appendChild(el('button', {
          class: 'btn small sig-swatch', type: 'button',
          style: { background: c, borderColor: '#666' },
          'aria-label': `Ink color ${c}`,
          title: c,
          onclick: () => { penColor = c; }
        }));
      });
      colorRow.appendChild(clearBtn);
      drawPane.append(el('p', { class: 'modal-note', text: 'Draw your signature below:' }), drawCanvas, colorRow);

      const typePane = el('div', { class: 'hidden' });
      const text = el('input', { type: 'text', placeholder: 'Type your name' });
      const fontSel = el('select', {}, [
        el('option', { value: 'italic 44px "Segoe Script", cursive', text: 'Script' }),
        el('option', { value: 'italic 44px Georgia, serif', text: 'Classic Serif' }),
        el('option', { value: 'bold 40px "Trebuchet MS", sans-serif', text: 'Clean Sans' })
      ]);
      const typeCanvas = el('canvas', { width: 480, height: 140 });
      typeCanvas.style.cssText = 'background:#fff;border:1px solid #ccc;border-radius:6px;width:100%;margin-top:8px;';
      const tctx = typeCanvas.getContext('2d');
      const drawTyped = () => {
        tctx.clearRect(0, 0, 480, 140);
        tctx.fillStyle = penColor;
        tctx.font = fontSel.value;
        tctx.textAlign = 'center';
        tctx.textBaseline = 'middle';
        tctx.fillText(text.value || 'Your signature', 240, 70);
      };
      drawTyped();
      text.addEventListener('input', drawTyped);
      fontSel.addEventListener('change', drawTyped);
      typePane.append(el('label', { text: 'Name' }), text, el('label', { text: 'Style' }), fontSel, typeCanvas);

      const uploadPane = el('div', { class: 'hidden' });
      let uploadedDataUrl = null;
      const uploadInput = el('input', { type: 'file', accept: 'image/*' });
      const uploadPreview = el('img', { style: { maxWidth: '100%', maxHeight: '140px', marginTop: '8px', display: 'none', background: '#fff', padding: '6px', borderRadius: '6px' } });
      uploadInput.addEventListener('change', () => {
        const f = uploadInput.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          uploadedDataUrl = r.result;
          uploadPreview.src = uploadedDataUrl;
          uploadPreview.style.display = 'block';
        };
        r.readAsDataURL(f);
      });
      uploadPane.append(el('p', { class: 'modal-note', text: 'Upload a PNG, JPG, or transparent signature image:' }), uploadInput, uploadPreview);

      const switchMode = next => {
        mode = next;
        drawPane.classList.toggle('hidden', mode !== 'draw');
        typePane.classList.toggle('hidden', mode !== 'type');
        uploadPane.classList.toggle('hidden', mode !== 'upload');
        btnDraw.classList.toggle('primary', mode === 'draw');
        btnType.classList.toggle('primary', mode === 'type');
        btnUpload.classList.toggle('primary', mode === 'upload');
      };
      btnDraw.onclick = () => switchMode('draw');
      btnType.onclick = () => switchMode('type');
      btnUpload.onclick = () => switchMode('upload');

      const wrap = el('div', {}, [tabBar, drawPane, typePane, uploadPane]);
      wrap.getSignatureUrl = () => {
        if (mode === 'draw') return hasDrawn ? drawCanvas.toDataURL('image/png') : null;
        if (mode === 'type') {
          drawTyped();
          return typeCanvas.toDataURL('image/png');
        }
        return uploadedDataUrl;
      };
      return wrap;
    })(),
    confirmLabel: 'Use signature',
    onConfirm: body => {
      const url = body.getSignatureUrl();
      if (!url) { toast('Draw, type, or upload a signature first'); return false; }
      set({ signatureImage: url });
      setTool(Tool.SIGNATURE);
      toast('Click on a page to place your signature');
    }
  });
}

export function watermarkDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Add watermark',
    width: '540px',
    body: (() => {
      const text = el('input', { type: 'text', value: 'CONFIDENTIAL' });
      const color = el('input', { type: 'color', value: '#b0b8c4' });
      const fontSize = el('input', { type: 'number', value: 60, min: 8, max: 200 });
      const opacity = el('input', { type: 'number', value: 0.25, min: 0.05, max: 1, step: 0.05 });
      const angle = el('input', { type: 'number', value: 45, min: -180, max: 180 });
      const range = el('input', { type: 'text', placeholder: `All pages (1-${state.numPages})` });

      const presets = [
        ['top-left', 'Top Left', 20, 15],
        ['top-center', 'Top Center', 50, 15],
        ['top-right', 'Top Right', 80, 15],
        ['middle-left', 'Middle Left', 20, 50],
        ['center', 'Center', 50, 50],
        ['middle-right', 'Middle Right', 80, 50],
        ['bottom-left', 'Bottom Left', 20, 85],
        ['bottom-center', 'Bottom Center', 50, 85],
        ['bottom-right', 'Bottom Right', 80, 85]
      ];

      const position = el('select', {}, [
        ...presets.map(([val, label]) => el('option', { value: val, text: label })),
        el('option', { value: 'custom', text: 'Custom position (%)' })
      ]);
      position.value = 'center';

      const xPercent = el('input', { type: 'number', value: 50, min: 0, max: 100 });
      const yPercent = el('input', { type: 'number', value: 50, min: 0, max: 100 });

      const grid = el('div', { class: 'wm-grid' });
      const gridButtons = new Map();

      const previewBox = el('div', {
        style: {
          position: 'relative',
          width: '126px',
          height: '164px',
          background: '#fff',
          border: '1px solid var(--border)',
          borderRadius: '4px',
          overflow: 'hidden',
          flexShrink: '0'
        }
      });
      const previewText = el('span', {
        style: {
          position: 'absolute',
          left: '50%',
          top: '50%',
          fontWeight: '700',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          userSelect: 'none',
          lineHeight: '1'
        }
      });
      previewBox.appendChild(previewText);

      const updatePreview = () => {
        const pos = position.value;
        const preset = presets.find(p => p[0] === pos);
        const xp = pos === 'custom' ? Math.max(0, Math.min(100, Number(xPercent.value) || 0)) : (preset ? preset[2] : 50);
        const yp = pos === 'custom' ? Math.max(0, Math.min(100, Number(yPercent.value) || 0)) : (preset ? preset[3] : 50);
        const rawAngle = Number(angle.value);
        const deg = Number.isFinite(rawAngle) ? rawAngle : 45;
        const rawOp = Number(opacity.value);
        const op = Number.isFinite(rawOp) ? Math.max(0.05, Math.min(1, rawOp)) : 0.25;
        const fs = Math.max(6, Math.min(28, (Number(fontSize.value) || 60) * 0.21));

        previewText.textContent = text.value || 'CONFIDENTIAL';
        previewText.style.left = `${xp}%`;
        previewText.style.top = `${yp}%`;
        previewText.style.color = color.value;
        previewText.style.opacity = String(op);
        previewText.style.fontSize = `${fs}px`;
        previewText.style.transform = `translate(-50%, -50%) rotate(${-deg}deg)`;

        for (const [key, btn] of gridButtons) {
          btn.classList.toggle('primary', key === pos);
        }
      };

      for (const [val, label, px, py] of presets) {
        const btn = el('button', {
          type: 'button',
          class: `btn small wm-grid-btn ${val === 'center' ? 'primary' : ''}`,
          'aria-label': label,
          title: label,
          text: val === 'center' ? '●' : '·',
          onclick: () => {
            position.value = val;
            xPercent.value = String(px);
            yPercent.value = String(py);
            updatePreview();
          }
        });
        gridButtons.set(val, btn);
        grid.appendChild(btn);
      }

      position.addEventListener('change', () => {
        const preset = presets.find(p => p[0] === position.value);
        if (preset) {
          xPercent.value = String(preset[2]);
          yPercent.value = String(preset[3]);
        }
        updatePreview();
      });

      [xPercent, yPercent].forEach(inp => inp.addEventListener('input', () => {
        position.value = 'custom';
        updatePreview();
      }));
      [text, color, fontSize, opacity, angle].forEach(inp => inp.addEventListener('input', updatePreview));

      updatePreview();

      const placementRow = el('div', { class: 'modal-split' }, [
        el('div', { style: { flex: '1', width: '100%' } }, [
          el('label', { text: 'Position preset' }), position,
          el('label', { text: 'Quick placement grid' }), grid,
          el('div', { class: 'modal-grid-2', style: { marginTop: '6px' } }, [
            el('div', {}, [el('label', { text: 'Horizontal % (0–100)' }), xPercent]),
            el('div', {}, [el('label', { text: 'Vertical % (0=top, 100=bottom)' }), yPercent])
          ])
        ]),
        el('div', {}, [
          el('label', { text: 'Preview', style: { marginTop: '0' } }),
          previewBox
        ])
      ]);

      const styleGrid = el('div', { class: 'modal-grid-2' }, [
        el('div', {}, [el('label', { text: 'Color' }), color]),
        el('div', {}, [el('label', { text: 'Font size' }), fontSize]),
        el('div', {}, [el('label', { text: 'Opacity (0.05–1.0)' }), opacity]),
        el('div', {}, [el('label', { text: 'Rotation angle (deg)' }), angle])
      ]);

      const wrap = el('div', {}, [
        el('label', { text: 'Watermark text' }), text,
        placementRow,
        styleGrid,
        el('label', { text: 'Page range (optional)' }), range
      ]);
      wrap._text = text; wrap._color = color; wrap._fontSize = fontSize;
      wrap._opacity = opacity; wrap._angle = angle; wrap._range = range;
      wrap._position = position; wrap._xPercent = xPercent; wrap._yPercent = yPercent;
      return wrap;
    })(),
    confirmLabel: 'Apply',
    onConfirm: body => {
      const rawAngle = Number(body._angle.value);
      const rawOpacity = Number(body._opacity.value);
      return mutatePages(
        doc => addWatermark(doc, body._text.value, {
          color: body._color.value,
          fontSize: Number(body._fontSize.value) || 60,
          opacity: Number.isFinite(rawOpacity) ? rawOpacity : 0.25,
          angle: Number.isFinite(rawAngle) ? rawAngle : 45,
          position: body._position.value,
          xPercent: Number(body._xPercent.value),
          yPercent: Number(body._yPercent.value),
          pageRange: body._range.value
        }),
        'Watermark added'
      );
    }
  });
}

export function headerFooterDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Header & footer',
    body: (() => {
      const header = el('input', { type: 'text', placeholder: 'Header text' });
      const footer = el('input', { type: 'text', placeholder: 'Footer text' });
      const numbers = el('input', { type: 'checkbox' });
      const start = el('input', { type: 'number', value: 1, min: 1 });
      const range = el('input', { type: 'text', placeholder: `All pages (1-${state.numPages})` });
      const numRow = el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [numbers, ' Include page numbers']);
      const wrap = el('div', {}, [
        el('label', { text: 'Header' }), header,
        el('label', { text: 'Footer' }), footer,
        numRow,
        el('label', { text: 'Start number' }), start,
        el('label', { text: 'Page range (optional)' }), range
      ]);
      wrap._header = header; wrap._footer = footer; wrap._numbers = numbers;
      wrap._start = start; wrap._range = range;
      return wrap;
    })(),
    confirmLabel: 'Apply',
    onConfirm: body => mutatePages(
      doc => addHeaderFooter(doc, {
        header: body._header.value,
        footer: body._footer.value,
        pageNumbers: body._numbers.checked,
        startNumber: Number(body._start.value) || 1,
        pageRange: body._range.value
      }),
      'Header/footer added'
    )
  });
}

export function cropDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Crop pages',
    body: (() => {
      const l = el('input', { type: 'number', value: 0, min: 0 });
      const r = el('input', { type: 'number', value: 0, min: 0 });
      const t = el('input', { type: 'number', value: 0, min: 0 });
      const b = el('input', { type: 'number', value: 0, min: 0 });
      const range = el('input', { type: 'text', placeholder: `All pages (1-${state.numPages})` });
      const wrap = el('div', {}, [
        el('label', { text: 'Left / Right / Top / Bottom (points)' }),
        el('div', { style: { display: 'flex', gap: '6px' } }, [l, r, t, b]),
        el('label', { text: 'Page range (optional)' }), range
      ]);
      wrap._l = l; wrap._r = r; wrap._t = t; wrap._b = b; wrap._range = range;
      return wrap;
    })(),
    confirmLabel: 'Crop',
    onConfirm: body => mutatePages(
      doc => cropPages(doc, {
        left: Number(body._l.value) || 0, right: Number(body._r.value) || 0,
        top: Number(body._t.value) || 0, bottom: Number(body._b.value) || 0,
        pageRange: body._range.value
      }),
      'Pages cropped'
    )
  });
}

export function editPropertiesDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Edit document properties',
    body: (() => {
      const title = el('input', { type: 'text', value: state.metadata.Title || '' });
      const author = el('input', { type: 'text', value: state.metadata.Author || '' });
      const subject = el('input', { type: 'text', value: state.metadata.Subject || '' });
      const keywords = el('input', { type: 'text', value: state.metadata.Keywords || '' });
      const wrap = el('div', {}, [
        el('label', { text: 'Title' }), title,
        el('label', { text: 'Author' }), author,
        el('label', { text: 'Subject' }), subject,
        el('label', { text: 'Keywords (comma-separated)' }), keywords
      ]);
      wrap._title = title; wrap._author = author; wrap._subject = subject; wrap._keywords = keywords;
      return wrap;
    })(),
    confirmLabel: 'Save metadata',
    onConfirm: body => mutatePages(doc => {
      setMetadata(doc, {
        title: body._title.value,
        author: body._author.value,
        subject: body._subject.value,
        keywords: body._keywords.value
      });
    }, 'Document properties updated')
  });
}

export async function exportText() {
  if (!requireDoc()) return;
  const { getPageText } = await import('./core/pdfjsEngine.js');
  let text = '';
  for (let n = 1; n <= state.numPages; n++) {
    const page = await state.pdfjsDoc.getPage(n);
    text += `\n\n===== Page ${n} =====\n${await getPageText(page)}`;
  }
  const txtName = `${state.fileName.replace(/\.pdf$/i, '')}.txt`;
  const txtBytes = new TextEncoder().encode(text.trim());
  const blob = new Blob([txtBytes], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: txtName });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  recordFileModification({
    fileName: txtName,
    bytes: txtBytes,
    numPages: state.numPages,
    actionLabel: 'Exported text',
    fileType: 'txt',
    mime: 'text/plain'
  });
  toast('Text exported');
}

function downloadFileBytes(bytes, fileName, mime = 'application/octet-stream') {
  const blob = new Blob([bytes.slice()], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function pdfToImageDialog() {
  let targetDoc = state.pdfjsDoc || null;
  let targetName = state.fileName || 'document.pdf';
  let previewRenderToken = 0;

  openModal({
    title: 'PDF to Image',
    width: '560px',
    confirmLabel: 'Convert & Download',
    body: (() => {
      const sourceLabel = el('p', {
        class: 'modal-note',
        text: targetDoc
          ? `Active PDF: ${targetName} (${targetDoc.numPages} page${targetDoc.numPages === 1 ? '' : 's'})`
          : 'Choose a PDF file to convert pages into PNG, JPG, or WebP images.'
      });

      const fileInput = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
      const btnPickFile = el('button', {
        type: 'button',
        class: `btn small ${targetDoc ? '' : 'primary'}`,
        text: targetDoc ? 'Choose another PDF…' : 'Choose PDF file…',
        onclick: () => fileInput.click()
      });

      const pagePreset = el('select', {}, [
        el('option', { value: 'all', text: 'All pages' }),
        ...(targetDoc ? [el('option', { value: 'current', text: `Current page (${state.currentPage})` })] : []),
        el('option', { value: 'custom', text: 'Custom page range' })
      ]);
      const rangeInput = el('input', {
        type: 'text',
        value: targetDoc ? `1-${targetDoc.numPages}` : '1',
        placeholder: 'e.g. 1-3, 5'
      });

      const formatSelect = el('select', {}, Object.entries(IMAGE_FORMATS).map(([key, info]) =>
        el('option', { value: key, text: info.label })
      ));
      const qualitySelect = el('select', {}, [
        el('option', { value: '0.95', text: 'High quality (95%)' }),
        el('option', { value: '0.85', text: 'Balanced (85%)', selected: true }),
        el('option', { value: '0.70', text: 'Compact size (70%)' })
      ]);
      const qualityWrap = el('div', { class: 'hidden' }, [
        el('label', { text: 'Image quality' }),
        qualitySelect
      ]);

      const widthSelect = el('select', {}, [
        el('option', { value: '1200', text: 'Standard (1200 px wide)' }),
        el('option', { value: '1800', text: 'High (1800 px wide)', selected: true }),
        el('option', { value: '2400', text: 'Print (2400 px wide)' }),
        el('option', { value: '3000', text: 'Ultra HD (3000 px wide)' })
      ]);

      const bundleSelect = el('select', {}, [
        el('option', { value: 'zip', text: 'ZIP archive (.zip) for multiple pages', selected: true }),
        el('option', { value: 'individual', text: 'Download individual image files' })
      ]);
      const bundleWrap = el('div', {}, [
        el('label', { text: 'Multi-page download' }),
        bundleSelect
      ]);

      const previewBox = el('div', {
        style: {
          width: '132px',
          minHeight: '164px',
          background: 'var(--panel-2)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          display: 'grid',
          placeItems: 'center',
          padding: '6px',
          overflow: 'hidden',
          flexShrink: '0'
        }
      });
      const previewInfo = el('p', { class: 'modal-note', style: { marginTop: '6px' }, text: '' });
      const statusEl = el('p', { class: 'modal-note', text: '' });

      const syncFormatVisibility = () => {
        qualityWrap.classList.toggle('hidden', formatSelect.value === 'png');
      };

      const updateSummaryAndPreview = async () => {
        if (!targetDoc) {
          previewBox.innerHTML = '';
          previewBox.appendChild(el('span', { class: 'modal-note', text: 'No PDF' }));
          previewInfo.textContent = '';
          bundleWrap.classList.add('hidden');
          return;
        }
        const pages = parsePageRanges(rangeInput.value, targetDoc.numPages);
        bundleWrap.classList.toggle('hidden', pages.length <= 1);
        const firstPage = pages[0] || 1;
        const token = ++previewRenderToken;
        try {
          const { renderThumbnail } = await import('./core/pdfjsEngine.js');
          const thumb = await renderThumbnail(targetDoc, firstPage, 180);
          if (token !== previewRenderToken) return;
          thumb.style.maxWidth = '100%';
          thumb.style.height = 'auto';
          thumb.style.borderRadius = '4px';
          previewBox.innerHTML = '';
          previewBox.appendChild(thumb);

          const page = await targetDoc.getPage(firstPage);
          const vp = page.getViewport({ scale: 1 });
          const targetW = Number(widthSelect.value) || 1800;
          const targetH = Math.round((targetW / Math.max(1, vp.width)) * vp.height);
          const fmt = IMAGE_FORMATS[formatSelect.value] || IMAGE_FORMATS.png;
          previewInfo.textContent = pages.length
            ? `${pages.length} page${pages.length === 1 ? '' : 's'} · .${fmt.ext.toUpperCase()} · ~${targetW}×${targetH} px`
            : 'Invalid page range';
        } catch {
          previewInfo.textContent = '';
        }
      };

      pagePreset.addEventListener('change', () => {
        if (!targetDoc) return;
        if (pagePreset.value === 'all') rangeInput.value = `1-${targetDoc.numPages}`;
        else if (pagePreset.value === 'current') rangeInput.value = String(state.currentPage || 1);
        updateSummaryAndPreview();
      });
      rangeInput.addEventListener('input', () => {
        pagePreset.value = 'custom';
        updateSummaryAndPreview();
      });
      formatSelect.addEventListener('change', () => {
        syncFormatVisibility();
        updateSummaryAndPreview();
      });
      widthSelect.addEventListener('change', updateSummaryAndPreview);

      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          statusEl.textContent = `Loading ${file.name}…`;
          const bytes = await fileToBytes(file);
          const loaded = await loadPdfJs(bytes);
          targetDoc = loaded;
          targetName = file.name;
          sourceLabel.textContent = `Selected PDF: ${targetName} (${loaded.numPages} page${loaded.numPages === 1 ? '' : 's'})`;
          btnPickFile.textContent = 'Choose another PDF…';
          btnPickFile.classList.remove('primary');
          pagePreset.value = 'all';
          rangeInput.value = loaded.numPages === 1 ? '1' : `1-${loaded.numPages}`;
          statusEl.textContent = '';
          await updateSummaryAndPreview();
        } catch (err) {
          statusEl.textContent = `Could not open PDF: ${err.message}`;
        }
      });

      syncFormatVisibility();
      updateSummaryAndPreview();

      const wrap = el('div', {}, [
        sourceLabel,
        el('div', { style: { marginBottom: '8px' } }, [fileInput, btnPickFile]),
        el('div', { class: 'modal-split' }, [
          el('div', { style: { flex: '1', width: '100%' } }, [
            el('label', { text: 'Pages' }), pagePreset,
            el('label', { text: 'Page range' }), rangeInput,
            el('div', { class: 'modal-grid-2' }, [
              el('div', {}, [el('label', { text: 'Format' }), formatSelect]),
              el('div', {}, [el('label', { text: 'Resolution' }), widthSelect])
            ]),
            qualityWrap,
            bundleWrap
          ]),
          el('div', {}, [
            el('label', { text: 'Preview', style: { marginTop: '0' } }),
            previewBox,
            previewInfo
          ])
        ]),
        statusEl
      ]);

      wrap._getConfig = () => ({
        doc: targetDoc,
        fileName: targetName,
        range: rangeInput.value,
        format: formatSelect.value,
        quality: Number(qualitySelect.value) || 0.85,
        maxWidth: Number(widthSelect.value) || 1800,
        bundleZip: bundleSelect.value === 'zip',
        setStatusMsg: msg => { statusEl.textContent = msg; }
      });
      return wrap;
    })(),
    onConfirm: async body => {
      const cfg = body._getConfig();
      if (!cfg.doc) {
        toast('Choose a PDF file first');
        return false;
      }
      const pages = parsePageRanges(cfg.range, cfg.doc.numPages);
      if (!pages.length) {
        toast('Enter valid page numbers');
        return false;
      }

      try {
        cfg.setStatusMsg(`Rendering page 1 of ${pages.length}…`);
        const images = await pdfPagesToImages(cfg.doc, pages, {
          maxWidth: cfg.maxWidth,
          format: cfg.format,
          quality: cfg.quality,
          onProgress: (done, total) => cfg.setStatusMsg(`Rendering page ${done} of ${total}…`)
        });

        const baseName = cfg.fileName.replace(/\.pdf$/i, '') || 'document';
        if (images.length > 1 && cfg.bundleZip) {
          cfg.setStatusMsg('Packaging ZIP archive…');
          const zipBytes = await buildImagesZipBytes(images, baseName);
          const zipName = `${baseName}-images.zip`;
          downloadFileBytes(zipBytes, zipName, 'application/zip');
          recordFileModification({
            fileName: zipName,
            bytes: zipBytes,
            numPages: images.length,
            actionLabel: `PDF → Image (${images[0]?.ext.toUpperCase()})`,
            fileType: 'zip',
            mime: 'application/zip'
          });
          toast(`Exported ${images.length} images in ${zipName}`);
        } else {
          for (let i = 0; i < images.length; i++) {
            const img = images[i];
            const outImgName = `${baseName}-page-${img.page}.${img.ext}`;
            downloadFileBytes(img.bytes, outImgName, img.mime);
            recordFileModification({
              fileName: outImgName,
              bytes: img.bytes,
              numPages: 1,
              actionLabel: `PDF → ${img.ext.toUpperCase()}`,
              fileType: 'image',
              mime: img.mime
            });
            if (i + 1 < images.length) await new Promise(r => setTimeout(r, 120));
          }
          toast(`Converted ${images.length} page${images.length === 1 ? '' : 's'} to ${images[0]?.ext.toUpperCase()}`);
        }
        setStatus(`Converted ${images.length} page(s) to image`);
      } catch (err) {
        console.error(err);
        cfg.setStatusMsg(`Conversion failed: ${err.message}`);
        toast(`PDF to Image failed: ${err.message}`);
        return false;
      }
    }
  });
}

export const exportPagesAsImages = pdfToImageDialog;

export async function imageToPdfDialog() {
  openModal({
    title: 'Image to PDF',
    body: (() => {
      const input = el('input', { type: 'file', accept: 'image/*' });
      input.multiple = true;
      const openTab = el('input', { type: 'checkbox', checked: true });
      const row = el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
        openTab, ' Open converted PDF in workspace'
      ]);
      const wrap = el('div', {}, [
        el('p', { class: 'modal-note', text: 'Each image becomes one PDF page (PNG, JPG, WebP, GIF, BMP, SVG).' }),
        input, row
      ]);
      wrap._input = input; wrap._openTab = openTab;
      return wrap;
    })(),
    confirmLabel: 'Convert',
    onConfirm: async body => {
      const files = [...body._input.files];
      if (!files.length) { toast('Select at least one image'); return false; }
      try {
        const { PDFDocument } = await import('pdf-lib');
        const out = await PDFDocument.create();
        for (const f of files) {
          const normalized = await normalizeImageFileToBytes(f);
          const img = normalized.type === 'image/png'
            ? await out.embedPng(normalized.data)
            : await out.embedJpg(normalized.data);
          const page = out.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }
        const bytes = await savePdf(out);
        await downloadBytes(bytes, 'images.pdf');
        recordFileModification({
          fileName: 'images.pdf',
          bytes,
          numPages: out.getPageCount(),
          actionLabel: 'Image → PDF',
          fileType: 'pdf',
          mime: 'application/pdf'
        });
        if (body._openTab.checked) {
          const pdfjsDoc = await loadPdfJs(bytes);
          await createAndActivateDocTab({ fileName: 'images.pdf', bytes, libDoc: out, pdfjsDoc, isDirty: false, historyAction: 'Image → PDF' });
        }
        toast(`Converted ${files.length} image(s)`);
      } catch (err) {
        console.error(err);
        toast(`Image conversion failed: ${err.message}`);
        return false;
      }
    }
  });
}

function downloadDocxBytes(bytes, fileName) {
  const blob = new Blob([bytes.slice()], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'document.docx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function wordToPdfDialog() {
  openModal({
    title: 'Word to PDF (.docx)',
    body: (() => {
      const input = el('input', {
        type: 'file',
        accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
      input.multiple = true;
      const openTab = el('input', { type: 'checkbox', checked: true });
      const downloadCopy = el('input', { type: 'checkbox', checked: true });
      const row1 = el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
        openTab, ' Open converted PDF in workspace'
      ]);
      const row2 = el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
        downloadCopy, ' Download converted PDF file'
      ]);
      const wrap = el('div', {}, [
        el('p', { class: 'modal-note', text: 'Convert Microsoft Word (.docx) documents to PDF locally — preserves headings, paragraphs, bold/italic text, lists, tables, and embedded images.' }),
        input, row1, row2
      ]);
      wrap._input = input; wrap._openTab = openTab; wrap._download = downloadCopy;
      return wrap;
    })(),
    confirmLabel: 'Convert to PDF',
    onConfirm: async body => {
      const files = [...body._input.files];
      if (!files.length) { toast('Select a .docx Word file'); return false; }
      try {
        setStatus('Converting Word to PDF…');
        for (const f of files) {
          const raw = await fileToBytes(f);
          const pdfBytes = await wordToPdfBytes(raw);
          const pdfName = f.name.replace(/\.(docx|doc)$/i, '') + '.pdf';
          if (body._download.checked) await downloadBytes(pdfBytes, pdfName);
          recordFileModification({
            fileName: pdfName,
            bytes: pdfBytes,
            actionLabel: 'Word → PDF',
            fileType: 'pdf',
            mime: 'application/pdf'
          });
          if (body._openTab.checked) {
            const libDoc = await loadPdfLib(pdfBytes);
            const pdfjsDoc = await loadPdfJs(pdfBytes);
            await createAndActivateDocTab({ fileName: pdfName, bytes: pdfBytes, libDoc, pdfjsDoc, isDirty: false, historyAction: 'Word → PDF' });
          }
        }
        setStatus(`Converted ${files.length} Word file(s) to PDF`);
        toast(`Converted ${files.length} Word file(s) to PDF`);
      } catch (err) {
        console.error(err);
        setStatus(`Word conversion failed: ${err.message}`);
        toast(`Word conversion failed: ${err.message}`);
        return false;
      }
    }
  });
}

export function pdfToWordDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'PDF to Word (.docx)',
    body: (() => {
      const defaultName = state.fileName.replace(/\.pdf$/i, '') + '.docx';
      const fileName = el('input', { type: 'text', value: defaultName });
      const mode = el('select', {}, [
        el('option', { value: 'editable', text: 'Editable document (text, headings & paragraphs)' }),
        el('option', { value: 'layout', text: 'Exact visual layout (high-res page images)' })
      ]);
      const range = el('input', { type: 'text', placeholder: `All pages (1-${state.numPages})` });
      const wrap = el('div', {}, [
        el('p', { class: 'modal-note', text: 'Convert this PDF into a Microsoft Word (.docx) document.' }),
        el('label', { text: 'Output file name' }), fileName,
        el('label', { text: 'Conversion mode' }), mode,
        el('label', { text: 'Page range (optional)' }), range
      ]);
      wrap._fileName = fileName; wrap._mode = mode; wrap._range = range;
      return wrap;
    })(),
    confirmLabel: 'Convert to Word',
    onConfirm: async body => {
      try {
        setStatus('Converting PDF to Word…');
        const rawName = (body._fileName.value || 'document.docx').trim();
        const outName = /\.docx$/i.test(rawName) ? rawName : `${rawName}.docx`;
        const pages = body._range.value.trim()
          ? parsePageRanges(body._range.value, state.numPages)
          : null;
        if (body._range.value.trim() && !pages?.length) {
          toast('Enter valid page numbers');
          return false;
        }

        const { renderThumbnail } = await import('./core/pdfjsEngine.js');
        const renderPagePng = async pageNum => {
          const canvas = await renderThumbnail(state.pdfjsDoc, pageNum, 1500);
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
          return {
            data: new Uint8Array(await blob.arrayBuffer()),
            width: canvas.width,
            height: canvas.height
          };
        };

        const docxBytes = await pdfToWordBytes(state.pdfjsDoc, {
          mode: body._mode.value,
          pageNumbers: pages,
          renderPagePng,
          title: state.metadata?.Title || state.fileName
        });
        downloadDocxBytes(docxBytes, outName);
        recordFileModification({
          fileName: outName,
          bytes: docxBytes,
          numPages: pages?.length || state.numPages,
          actionLabel: 'PDF → Word (.docx)',
          fileType: 'docx',
          mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        });
        setStatus(`Exported ${outName}`);
        toast(`Saved ${outName}`);
      } catch (err) {
        console.error(err);
        setStatus(`PDF to Word failed: ${err.message}`);
        toast(`PDF to Word failed: ${err.message}`);
        return false;
      }
    }
  });
}

/* ---------------- Forms ---------------- */

export async function updateFormFieldValues(values) {
  if (!requireDoc()) return;
  pushUndo();
  fillFormFields(state.pdfLibDoc, values);
  await reloadFromPdfLib({ historyAction: 'Form fields edited' });
  setStatus('Form field updated');
}

export function flattenFormAction() {
  if (!requireDoc()) return;
  return mutatePages(doc => flattenForm(doc), 'Form flattened');
}

export function resetFormDialog() {
  if (!requireDoc()) return;
  openModal({
    title: 'Reset form fields',
    body: el('p', { class: 'modal-note', text: 'Clear all filled values in the document.' }),
    confirmLabel: 'Reset',
    onConfirm: () => mutatePages(doc => {
      const blank = Object.fromEntries(
        state.formFields.map(f => [f.name, f.kind === 'checkbox' ? false : ''])
      );
      fillFormFields(doc, blank);
    }, 'Form fields reset')
  });
}

export function clearAnnotations() {
  if (!state.annotations.length) return toast('No pending annotations');
  pushUndo();
  state.annotations = [];
  state.selection = null;
  emitEvent('annotations');
  refreshOverlays();
  toast('Pending annotations cleared — Ctrl+Z to restore');
}

export function deleteSelectedAction() {
  const removed = deleteSelectedAnnotation();
  if (removed) toast('Annotation deleted — Ctrl+Z to restore');
  return removed;
}

export async function openSignatureFile() {
  const input = el('input', { type: 'file', accept: 'image/*' });
  input.addEventListener('change', () => {
    const f = input.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      set({ signatureImage: reader.result });
      setTool(Tool.SIGNATURE);
      toast('Click on a page to place your signature');
    };
    reader.readAsDataURL(f);
  });
  input.click();
}

export function imageTextEditorDialog() {
  import('./ui/imageTextEditorModal.js').then(({ openImageTextEditorModal }) => {
    openImageTextEditorModal({
      onOpenPdfBytes: async (pdfBytes, fileName) => {
        const libDoc = await loadPdfLib(pdfBytes);
        const pdfjsDoc = await loadPdfJs(pdfBytes);
        await createAndActivateDocTab({
          fileName,
          bytes: pdfBytes,
          libDoc,
          pdfjsDoc,
          isDirty: false,
          historyAction: 'OCR Searchable PDF',
          alsoRecordModified: true
        });
      }
    });
  });
}

export async function openHistoryEntry(id) {
  const { record, bytes } = await getHistoryEntryBytes(id);
  if (!record) return toast('History item not found');
  const existing = state.docs.find(d => d.fileName.toLowerCase() === record.fileName.toLowerCase());
  if (existing && record.fileType === 'pdf') {
    await switchDocTab(existing.id);
    return true;
  }
  if (!bytes) {
    toast('File bytes are not cached locally — please reopen from disk');
    return false;
  }
  if (record.fileType !== 'pdf') {
    downloadFileBytes(bytes, record.fileName, record.mime);
    toast(`Downloaded ${record.fileName}`);
    return true;
  }
  const auth = await tryOpenWithPassword(bytes, record.fileName);
  if (!auth) return false;
  const libDoc = await loadPdfLib(bytes);
  await createAndActivateDocTab({
    fileName: record.fileName,
    bytes,
    libDoc,
    pdfjsDoc: auth.doc,
    password: auth.password,
    isDirty: false,
    historyAction: record.category === 'modified' ? 'Reopened modified PDF' : 'Reopened from history'
  });
  toast(`Opened ${record.fileName}`);
  return true;
}

export async function downloadHistoryEntry(id) {
  const { record, bytes } = await getHistoryEntryBytes(id);
  if (!record || !bytes) {
    toast('No cached file available to download');
    return false;
  }
  downloadFileBytes(bytes, record.fileName, record.mime);
  toast(`Downloaded ${record.fileName}`);
  return true;
}

export function openFileHistoryDialog(initialFilter = 'all') {
  let activeFilter = initialFilter || 'all';
  let query = '';
  let modalHandle = null;

  const root = el('div', { class: 'lg-history-modal' });
  const tabsBar = el('div', { class: 'lg-history-tabs', role: 'tablist', 'aria-label': 'Filter file activity' });
  const searchInput = el('input', {
    type: 'search',
    class: 'lg-history-search',
    autocomplete: 'off',
    placeholder: 'Filter by file name, format, or action…',
    'aria-label': 'Filter file history'
  });
  const listHost = el('div', { class: 'lg-history-list' });

  const renderContent = () => {
    const counts = getFileHistoryCounts();
    tabsBar.innerHTML = '';
    [
      ['all', `All Activity (${counts.total})`],
      ['accessed', `Recently Accessed (${counts.accessed})`],
      ['modified', `Modified & Saved (${counts.modified})`]
    ].forEach(([key, label]) => {
      tabsBar.appendChild(el('button', {
        type: 'button',
        role: 'tab',
        class: `btn small ${activeFilter === key ? 'accent' : ''}`,
        text: label,
        onclick: () => { activeFilter = key; renderContent(); }
      }));
    });

    const items = getFileHistory({ filter: activeFilter, query });
    listHost.innerHTML = '';
    if (!items.length) {
      listHost.appendChild(el('p', {
        class: 'modal-note',
        style: { padding: '24px 8px', textAlign: 'center' },
        text: query
          ? `No files matched “${query}”.`
          : activeFilter === 'modified'
            ? 'No modified, saved, or converted files recorded yet.'
            : activeFilter === 'accessed'
              ? 'No recently accessed files recorded yet.'
              : 'Open, edit, save, or convert a file to track activity here.'
      }));
      return;
    }

    for (const item of items) {
      const isMod = item.category === 'modified';
      const sizeText = item.fileSize ? `${Math.max(1, Math.round(item.fileSize / 1024))} KB` : '—';
      const pagesText = item.numPages ? `${item.numPages} page${item.numPages === 1 ? '' : 's'} · ` : '';
      const timeText = formatHistoryTime(item.updatedAt);

      listHost.appendChild(el('div', { class: 'lg-history-row' }, [
        el('div', { class: 'lg-doc-badge', text: (item.fileType || 'pdf').toUpperCase() }),
        el('div', { class: 'lg-doc-meta' }, [
          el('div', { class: 'lg-history-title-row' }, [
            el('strong', { text: item.fileName }),
            el('span', {
              class: `lg-activity-pill ${isMod ? 'modified' : 'accessed'}`,
              text: isMod ? 'Modified' : 'Accessed'
            })
          ]),
          el('span', { text: `${item.actionLabel} · ${pagesText}${sizeText} · ${timeText}` })
        ]),
        el('div', { class: 'lg-history-actions' }, [
          item.fileType === 'pdf'
            ? el('button', {
              type: 'button',
              class: 'btn small primary',
              text: 'Open',
              disabled: !item.hasBytes && !state.docs.some(d => d.fileName.toLowerCase() === item.fileName.toLowerCase()),
              onclick: async () => {
                const ok = await openHistoryEntry(item.id);
                if (ok) modalHandle?.close();
              }
            })
            : null,
          el('button', {
            type: 'button',
            class: 'btn small',
            text: 'Download',
            disabled: !item.hasBytes,
            onclick: () => downloadHistoryEntry(item.id)
          }),
          el('button', {
            type: 'button',
            class: 'icon-btn lg-doc-remove',
            title: `Remove ${item.fileName}`,
            'aria-label': `Remove ${item.fileName}`,
            text: '✕',
            onclick: async () => {
              await removeFileHistoryEntry(item.id);
              renderContent();
            }
          })
        ])
      ]));
    }
  };

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    renderContent();
  });

  const footerNote = el('div', { class: 'lg-history-footer' }, [
    el('span', { class: 'modal-note', text: 'Stored locally in your browser via IndexedDB.' }),
    el('button', {
      type: 'button',
      class: 'btn small danger',
      text: 'Clear History',
      onclick: async () => {
        await clearFileHistory();
        renderContent();
        toast('File history cleared');
      }
    })
  ]);

  renderContent();
  root.append(tabsBar, searchInput, listHost, footerNote);

  modalHandle = openModal({
    title: 'Recent & Modified Files',
    width: 'min(760px, 95vw)',
    body: root,
    confirmLabel: 'Done',
    cancelLabel: null
  });
}

export { setTool, emitEvent, renderProperties, renderFields, clearSelection };
