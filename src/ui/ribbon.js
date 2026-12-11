// Ribbon toolbar contents for each functional tab.
import { state, Tool, setTool, emitEvent } from '../core/state.js';
import * as A from '../actions.js';
import { el, toast } from './dom.js';

const ribbon = () => document.getElementById('ribbon');

function toolButton(label, tool, title) {
  return el('button', {
    class: `btn ${state.tool === tool ? 'accent' : ''}`,
    text: label, title: title || label,
    onclick: () => {
      setTool(tool);
      refreshRibbon();
      if (tool === Tool.SELECT) toast('Select text or click annotations');
      else if (tool === Tool.HAND) toast('Hand tool active — drag to pan');
      else toast(`${label} tool active — use on the page`);
    }
  });
}

function group(label, children) {
  return el('div', { class: 'ribbon-group' }, [
    el('span', { class: 'ribbon-label', text: label }), ...children
  ]);
}

function action(label, fn, opts = {}) {
  return el('button', {
    class: `btn ${opts.primary ? 'primary' : ''} ${opts.danger ? 'danger' : ''}`,
    text: label, title: opts.title || label,
    onclick: async () => { try { await fn(); } catch (e) { console.error(e); toast(`Error: ${e.message}`); } }
  });
}

function colorInput() {
  const input = el('input', { type: 'color', value: state.toolColor, title: 'Tool color' });
  input.addEventListener('input', () => {
    state.toolColor = input.value;
    emitEvent('tool-color', input.value);
  });
  return input;
}

function numberInput(value, min, max, onChange, title) {
  const input = el('input', { type: 'number', value, min, max, title });
  input.addEventListener('change', () => onChange(Number(input.value)));
  return input;
}

export function refreshRibbon() {
  const r = ribbon();
  r.innerHTML = '';
  const tab = state.toolbarTab;

  if (tab === 'home') {
    r.appendChild(group('File', [
      action('Open', () => document.getElementById('file-input').click(), { primary: true }),
      action('New PDF', A.newBlankPdfDialog),
      action('Save', () => A.saveDocument()),
      action('Save as', A.saveAsDialog),
      action('Properties', A.editPropertiesDialog)
    ]));
    r.appendChild(group('Mode', [
      toolButton('Select', Tool.SELECT, 'Select text or annotations'),
      toolButton('Hand', Tool.HAND, 'Drag to pan document')
    ]));
    r.appendChild(group('History', [
      action('Undo', A.undoAction), action('Redo', A.redoAction)
    ]));
    r.appendChild(group('Find', [
      action('Search', () => {
        document.querySelector('[data-side="search"]')?.click();
        document.getElementById('search-input').focus();
      })
    ]));
    r.appendChild(group('View', [
      action('Fit width', () => A.setZoom('fit-width')),
      action('Fit page', () => A.setZoom('fit-page')),
      action('100%', () => A.setZoom(1)),
      action(state.viewMode === 'single' ? 'Continuous' : 'Single page', A.toggleViewMode),
      action('Print', A.printDocument)
    ]));
  }

  if (tab === 'comment') {
    r.appendChild(group('Pointer', [
      toolButton('Select', Tool.SELECT, 'Select text or move/resize annotations'),
      toolButton('Hand', Tool.HAND, 'Pan document')
    ]));
    r.appendChild(group('Markup', [
      toolButton('Highlight', Tool.HIGHLIGHT),
      toolButton('Underline', Tool.UNDERLINE),
      toolButton('Strikethrough', Tool.STRIKEOUT),
      toolButton('Draw', Tool.INK),
      toolButton('Line', Tool.LINE),
      toolButton('Rectangle', Tool.RECT),
      toolButton('Ellipse', Tool.ELLIPSE)
    ]));
    r.appendChild(group('Notes & Stamps', [
      toolButton('Sticky note', Tool.NOTE),
      toolButton('Free text', Tool.TEXT),
      action('Stamp', A.stampDialog)
    ]));
    r.appendChild(group('Style', [
      colorInput(),
      numberInput(state.lineWidth, 1, 10, v => { state.lineWidth = Math.max(1, v || 2); }, 'Line thickness'),
      numberInput(state.fontSize, 6, 72, v => { state.fontSize = Math.max(6, v || 14); }, 'Font size')
    ]));
    r.appendChild(group('Manage', [
      action('Delete selected', A.deleteSelectedAction, { danger: true }),
      action('Clear pending', A.clearAnnotations),
      action('Apply', A.commitAnnotations, { primary: true })
    ]));
  }

  if (tab === 'edit') {
    r.appendChild(group('Content', [
      toolButton('Free text', Tool.TEXT),
      action('Add image', A.addImageDialog),
      action('Image text editor', A.imageTextEditorDialog, { primary: true }),
      action('Signature', A.createSignatureDialog),
      action('Stamp', A.stampDialog)
    ]));
    r.appendChild(group('Shapes', [
      toolButton('Rectangle', Tool.RECT),
      toolButton('Ellipse', Tool.ELLIPSE),
      toolButton('Line', Tool.LINE),
      colorInput()
    ]));
    r.appendChild(group('Document', [
      action('Watermark', A.watermarkDialog),
      action('Header / Footer', A.headerFooterDialog),
      action('Crop pages', A.cropDialog),
      action('Properties', A.editPropertiesDialog),
      action('Flatten form', A.flattenFormAction, { danger: true })
    ]));
    r.appendChild(group('Apply', [
      action('Delete selected', A.deleteSelectedAction, { danger: true }),
      action('Apply annotations', A.commitAnnotations, { primary: true })
    ]));
  }

  if (tab === 'page') {
    r.appendChild(group('Rotate', [
      action('Rotate left', () => A.rotateSelected(-90)),
      action('Rotate right', () => A.rotateSelected(90))
    ]));
    r.appendChild(group('Manage', [
      action('Insert blank', A.insertBlankDialog),
      action('Duplicate', () => A.duplicatePageDialog()),
      action('Delete', A.deletePagesDialog, { danger: true }),
      action('Extract', A.extractPagesDialog),
      action('Move page', A.reorderPagesDialog)
    ]));
    r.appendChild(group('Numbering', [
      action('Add page numbers', A.pageNumbersDialog, { primary: true }),
      action('Header / Footer', A.headerFooterDialog)
    ]));
  }

  if (tab === 'organize') {
    r.appendChild(group('Combine', [
      action('Merge PDFs', A.mergeDialog),
      action('Split PDF', A.splitDialog)
    ]));
    r.appendChild(group('Pages', [
      action('Extract pages', A.extractPagesDialog),
      action('Move page', A.reorderPagesDialog),
      action('Delete pages', A.deletePagesDialog, { danger: true })
    ]));
    r.appendChild(group('Output', [
      action('Save as', A.saveAsDialog, { primary: true })
    ]));
  }

  if (tab === 'forms') {
    r.appendChild(group('Fields', [
      action('Show fields', () => document.querySelector('[data-side="fields"]')?.click()),
      action('Reset fields', A.resetFormDialog),
      action('Flatten', A.flattenFormAction, { danger: true })
    ]));
    r.appendChild(group('Fill & Sign', [
      action('Add signature', A.createSignatureDialog, { primary: true }),
      action('Upload signature', A.openSignatureFile),
      toolButton('Place text', Tool.TEXT),
      action('Stamp', A.stampDialog)
    ]));
  }

  if (tab === 'convert') {
    r.appendChild(group('Export', [
      action('PDF to Word (.docx)', A.pdfToWordDialog, { primary: true }),
      action('PDF to Image', A.pdfToImageDialog, { primary: true }),
      action('Text (.txt)', A.exportText),
      action('Extract pages', A.extractPagesDialog)
    ]));
    r.appendChild(group('Import', [
      action('Word to PDF', A.wordToPdfDialog),
      action('Image to PDF', A.imageToPdfDialog),
      action('New blank PDF', A.newBlankPdfDialog)
    ]));
    r.appendChild(group('Save', [
      action('Save PDF', () => A.saveDocument())
    ]));
  }
}

export function initRibbon() {
  document.getElementById('tabbar').addEventListener('click', e => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    state.toolbarTab = tab.dataset.tab;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
    refreshRibbon();
  });
  emitEvent('tool-request', Tool.SELECT);
  refreshRibbon();
}
