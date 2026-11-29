// Central application state with multi-document tabs and a tiny pub/sub bus.
// All modules read/write through this object so the UI stays in sync.

export const Tool = Object.freeze({
  SELECT: 'select',
  HAND: 'hand',
  HIGHLIGHT: 'highlight',
  UNDERLINE: 'underline',
  STRIKEOUT: 'strikeout',
  NOTE: 'note',
  TEXT: 'text',
  STAMP: 'stamp',
  INK: 'ink',
  RECT: 'rect',
  ELLIPSE: 'ellipse',
  LINE: 'line',
  IMAGE: 'image',
  SIGNATURE: 'signature'
});

const listeners = new Map();

function emit(event, payload) {
  const set = listeners.get(event);
  if (set) {
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`Listener error for ${event}`, err);
      }
    }
  }
}

export const state = {
  docs: [],              // array of open document tab records
  activeDocId: null,
  activeView: 'home',    // 'home' | 'workspace'
  fileName: '',
  fileSize: 0,
  pdfBytes: null,        // current serialized bytes (Uint8Array)
  pdfjsDoc: null,        // pdf.js document (rendering / text)
  pdfLibDoc: null,       // pdf-lib document (editing / saving)
  numPages: 0,
  currentPage: 1,
  zoom: 'fit-width',
  zoomFactor: 1,
  viewMode: 'continuous', // 'continuous' | 'single'
  tool: Tool.SELECT,
  toolColor: '#ffd600',
  fontSize: 14,
  lineWidth: 2,
  stampText: 'APPROVED',
  annotations: [],       // pending annotation records (not yet baked into pdfBytes)
  formFields: [],
  searchQuery: '',
  searchResults: [],
  searchIndex: -1,
  outline: [],
  metadata: {},
  password: '',
  isDirty: false,
  toolbarTab: 'home',
  historyStack: [],      // { pdf, annotations } snapshots for undo
  futureStack: [],       // snapshots for redo
  selection: null,
  signatureImage: null,  // data URL
  overlayImage: null,    // data URL for Add image tool
  theme: 'dark',
  busy: false
};

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

export function emitEvent(event, payload) {
  emit(event, payload);
}

export function set(patch, event = 'change') {
  Object.assign(state, patch);
  syncActiveDocRecord();
  emit(event, patch);
}

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

export function setActiveView(view) {
  state.activeView = view;
  emit('view', view);
}

export function setStatus(message) {
  emit('status', message);
}

/** Keep the active tab record in state.docs synchronized with live state. */
export function syncActiveDocRecord() {
  if (!state.activeDocId) return;
  const doc = state.docs.find(d => d.id === state.activeDocId);
  if (!doc) return;
  Object.assign(doc, {
    fileName: state.fileName,
    fileSize: state.fileSize,
    pdfBytes: state.pdfBytes,
    pdfjsDoc: state.pdfjsDoc,
    pdfLibDoc: state.pdfLibDoc,
    numPages: state.numPages,
    currentPage: state.currentPage,
    zoom: state.zoom,
    zoomFactor: state.zoomFactor,
    viewMode: state.viewMode,
    annotations: state.annotations,
    formFields: state.formFields,
    searchQuery: state.searchQuery,
    searchResults: state.searchResults,
    searchIndex: state.searchIndex,
    outline: state.outline,
    metadata: state.metadata,
    password: state.password,
    isDirty: state.isDirty,
    historyStack: state.historyStack,
    futureStack: state.futureStack
  });
}

export function loadDocRecordIntoState(doc) {
  state.activeDocId = doc.id;
  state.fileName = doc.fileName;
  state.fileSize = doc.fileSize;
  state.pdfBytes = doc.pdfBytes;
  state.pdfjsDoc = doc.pdfjsDoc;
  state.pdfLibDoc = doc.pdfLibDoc;
  state.numPages = doc.numPages;
  state.currentPage = doc.currentPage;
  state.zoom = doc.zoom ?? 'fit-width';
  state.zoomFactor = doc.zoomFactor ?? 1;
  state.viewMode = doc.viewMode ?? 'continuous';
  state.annotations = doc.annotations || [];
  state.formFields = doc.formFields || [];
  state.searchQuery = doc.searchQuery || '';
  state.searchResults = doc.searchResults || [];
  state.searchIndex = doc.searchIndex ?? -1;
  state.outline = doc.outline || [];
  state.metadata = doc.metadata || {};
  state.password = doc.password || '';
  state.isDirty = Boolean(doc.isDirty);
  state.historyStack = doc.historyStack || [];
  state.futureStack = doc.futureStack || [];
  state.selection = null;
}

export function clearActiveDocumentState() {
  state.activeDocId = null;
  state.fileName = '';
  state.fileSize = 0;
  state.pdfBytes = null;
  state.pdfjsDoc = null;
  state.pdfLibDoc = null;
  state.numPages = 0;
  state.currentPage = 1;
  state.annotations = [];
  state.formFields = [];
  state.searchQuery = '';
  state.searchResults = [];
  state.searchIndex = -1;
  state.outline = [];
  state.metadata = {};
  state.password = '';
  state.isDirty = false;
  state.historyStack = [];
  state.futureStack = [];
  state.selection = null;
}

function snapshot() {
  return {
    pdf: state.pdfBytes ? state.pdfBytes.slice() : null,
    annotations: JSON.parse(JSON.stringify(state.annotations || []))
  };
}

/** Save both the PDF and the pending annotation list before any mutation. */
export function pushUndo() {
  if (!state.pdfLibDoc) return;
  state.historyStack.push(snapshot());
  if (state.historyStack.length > 30) state.historyStack.shift();
  state.futureStack.length = 0;
  syncActiveDocRecord();
}

export async function undo() {
  if (!state.historyStack.length || !state.pdfBytes) return false;
  const { loadPdfLib } = await import('./pdfLibEditor.js');
  state.futureStack.push(snapshot());
  const snap = state.historyStack.pop();
  if (snap.pdf) {
    state.pdfBytes = snap.pdf.slice();
    state.pdfLibDoc = await loadPdfLib(state.pdfBytes.slice());
  }
  state.annotations = snap.annotations;
  state.selection = null;
  state.isDirty = true;
  syncActiveDocRecord();
  emit('annotations-restored');
  emit('document-modified');
  return true;
}

export async function redo() {
  if (!state.futureStack.length || !state.pdfBytes) return false;
  const { loadPdfLib } = await import('./pdfLibEditor.js');
  state.historyStack.push(snapshot());
  const snap = state.futureStack.pop();
  if (snap.pdf) {
    state.pdfBytes = snap.pdf.slice();
    state.pdfLibDoc = await loadPdfLib(state.pdfBytes.slice());
  }
  state.annotations = snap.annotations;
  state.selection = null;
  state.isDirty = true;
  syncActiveDocRecord();
  emit('annotations-restored');
  emit('document-modified');
  return true;
}
