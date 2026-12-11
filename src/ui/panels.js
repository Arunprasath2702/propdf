// Side panels: contextual inspector, thumbnails, outline, search, comments, properties, form fields.
import { state, Tool, emitEvent } from '../core/state.js';
import { renderThumbnail } from '../core/pdfjsEngine.js';
import * as A from '../actions.js';
import { el } from './dom.js';
import { scrollToPage, highlightSearchResult, deleteAnnotationById, refreshOverlays } from './viewer.js';

const SWATCH_COLORS = ['#C8B96B', '#D8C98A', '#E26D68', '#4D9DE0', '#52B788', '#1D1E18'];

const TOOL_HINTS = {
  [Tool.SELECT]: { label: 'Select & Edit', hint: 'Select text to copy or click an annotation to move, resize, or inspect.' },
  [Tool.HAND]: { label: 'Hand / Pan', hint: 'Drag across the canvas to pan smoothly through pages.' },
  [Tool.HIGHLIGHT]: { label: 'Highlight', hint: 'Drag over text or an area to apply a translucent highlight.' },
  [Tool.UNDERLINE]: { label: 'Underline', hint: 'Drag across text to place a crisp underline.' },
  [Tool.STRIKEOUT]: { label: 'Strikethrough', hint: 'Drag across text to mark deletions.' },
  [Tool.INK]: { label: 'Freehand Draw', hint: 'Draw freehand ink strokes directly on the page.' },
  [Tool.LINE]: { label: 'Line Tool', hint: 'Drag between two points to draw a straight line.' },
  [Tool.RECT]: { label: 'Rectangle', hint: 'Drag to draw a bordered rectangle.' },
  [Tool.ELLIPSE]: { label: 'Ellipse', hint: 'Drag to draw an ellipse or circle.' },
  [Tool.NOTE]: { label: 'Sticky Note', hint: 'Click anywhere on a page to attach a comment note.' },
  [Tool.TEXT]: { label: 'Free Text', hint: 'Click on a page to add an editable text annotation.' },
  [Tool.STAMP]: { label: 'Stamp', hint: 'Click on a page to place the active stamp.' },
  [Tool.IMAGE]: { label: 'Add Image', hint: 'Click on a page to place your uploaded image.' },
  [Tool.SIGNATURE]: { label: 'Signature', hint: 'Click on a page to place your signature.' }
};

function makeColorSection(currentColor, onColorChange) {
  const picker = el('input', { type: 'color', value: currentColor || '#C8B96B', 'aria-label': 'Custom color' });
  picker.addEventListener('input', () => onColorChange(picker.value));

  const swatches = el('div', { class: 'lg-swatch-row' }, [
    ...SWATCH_COLORS.map(c => el('button', {
      type: 'button',
      class: `lg-swatch ${(currentColor || '').toLowerCase() === c.toLowerCase() ? 'active' : ''}`,
      style: { background: c },
      title: c,
      'aria-label': `Color ${c}`,
      onclick: () => {
        picker.value = c;
        onColorChange(c);
      }
    })),
    picker
  ]);

  return el('div', { class: 'lg-prop-group' }, [
    el('span', { class: 'lg-prop-label', text: 'Color' }),
    swatches
  ]);
}

export function renderInspector() {
  const panel = document.getElementById('inspector-panel');
  if (!panel) return;
  panel.innerHTML = '';

  if (!state.pdfLibDoc) {
    panel.appendChild(el('p', {
      class: 'modal-note',
      text: 'Open or create a PDF to inspect page properties, active tool settings, and annotation controls.'
    }));
    return;
  }

  const sel = state.selection;
  const toolInfo = TOOL_HINTS[state.tool] || { label: state.tool, hint: '' };

  if (sel) {
    const selCard = el('div', { class: 'lg-inspector-card' }, [
      el('div', { class: 'lg-inspector-head' }, [
        el('span', { class: 'lg-inspector-badge', text: sel.type.toUpperCase() }),
        el('span', { class: 'modal-note', text: `Page ${sel.page}` })
      ]),
      sel.text ? el('div', { class: 'lg-inspector-quote', text: sel.text }) : null,
      (sel.width && sel.height)
        ? el('div', { class: 'prop-row' }, [
          el('span', { class: 'prop-key', text: 'Dimensions' }),
          el('span', { class: 'prop-val', text: `${Math.round(sel.width)} × ${Math.round(sel.height)} pt` })
        ])
        : null
    ]);

    if (sel.type !== 'image' && sel.type !== 'signature') {
      selCard.appendChild(makeColorSection(sel.color || state.toolColor, nextColor => {
        sel.color = nextColor;
        refreshOverlays();
      }));
    }

    if (['ink', 'line', 'rect', 'ellipse', 'underline', 'strikeout'].includes(sel.type)) {
      const lw = el('input', { type: 'number', min: 1, max: 10, value: sel.lineWidth || state.lineWidth });
      lw.addEventListener('change', () => {
        sel.lineWidth = Math.max(1, Math.min(10, Number(lw.value) || 2));
        refreshOverlays();
      });
      selCard.appendChild(el('div', { class: 'lg-prop-group' }, [
        el('span', { class: 'lg-prop-label', text: 'Stroke width (px)' }),
        lw
      ]));
    }

    if (sel.type === 'text' || sel.type === 'stamp') {
      const fs = el('input', { type: 'number', min: 6, max: 72, value: sel.fontSize || state.fontSize });
      fs.addEventListener('change', () => {
        sel.fontSize = Math.max(6, Math.min(72, Number(fs.value) || 14));
        refreshOverlays();
      });
      selCard.appendChild(el('div', { class: 'lg-prop-group' }, [
        el('span', { class: 'lg-prop-label', text: 'Font size (pt)' }),
        fs
      ]));
    }

    selCard.appendChild(el('div', { class: 'lg-inspector-actions' }, [
      el('button', {
        type: 'button',
        class: 'btn small danger',
        text: 'Delete selected',
        onclick: () => A.deleteSelectedAction()
      }),
      state.annotations.length
        ? el('button', {
          type: 'button',
          class: 'btn small primary',
          text: `Apply (${state.annotations.length})`,
          onclick: () => A.commitAnnotations()
        })
        : null
    ]));

    panel.appendChild(selCard);
    return;
  }

  // Active Tool Settings Card
  const toolCard = el('div', { class: 'lg-inspector-card' }, [
    el('div', { class: 'lg-inspector-head' }, [
      el('span', { class: 'lg-inspector-badge', text: toolInfo.label }),
      el('span', { class: 'modal-note', text: `Page ${state.currentPage}/${state.numPages}` })
    ]),
    el('p', { class: 'modal-note', style: { margin: '4px 0 8px' }, text: toolInfo.hint })
  ]);

  const usesColor = [
    Tool.HIGHLIGHT, Tool.UNDERLINE, Tool.STRIKEOUT, Tool.INK,
    Tool.LINE, Tool.RECT, Tool.ELLIPSE, Tool.TEXT, Tool.NOTE
  ].includes(state.tool);

  if (usesColor) {
    toolCard.appendChild(makeColorSection(state.toolColor, nextColor => {
      state.toolColor = nextColor;
      emitEvent('tool-color', nextColor);
      emitEvent('ribbon-refresh');
    }));
  }

  if ([Tool.UNDERLINE, Tool.STRIKEOUT, Tool.INK, Tool.LINE, Tool.RECT, Tool.ELLIPSE].includes(state.tool)) {
    const lw = el('input', { type: 'number', min: 1, max: 10, value: state.lineWidth });
    lw.addEventListener('change', () => {
      state.lineWidth = Math.max(1, Math.min(10, Number(lw.value) || 2));
      emitEvent('ribbon-refresh');
    });
    toolCard.appendChild(el('div', { class: 'lg-prop-group' }, [
      el('span', { class: 'lg-prop-label', text: 'Line width (px)' }),
      lw
    ]));
  }

  if (state.tool === Tool.TEXT) {
    const fs = el('input', { type: 'number', min: 6, max: 72, value: state.fontSize });
    fs.addEventListener('change', () => {
      state.fontSize = Math.max(6, Math.min(72, Number(fs.value) || 14));
      emitEvent('ribbon-refresh');
    });
    toolCard.appendChild(el('div', { class: 'lg-prop-group' }, [
      el('span', { class: 'lg-prop-label', text: 'Font size (pt)' }),
      fs
    ]));
  }

  if (state.tool === Tool.STAMP) {
    toolCard.appendChild(el('button', {
      type: 'button',
      class: 'btn small',
      text: `Change stamp (${state.stampText})`,
      onclick: () => A.stampDialog()
    }));
  }

  panel.appendChild(toolCard);

  // Contextual Page & Document Controls
  if (state.pdfLibDoc.getPageCount() > 0) {
    const page = state.pdfLibDoc.getPage(Math.max(0, state.currentPage - 1));
    const pageCard = el('div', { class: 'lg-inspector-card' }, [
      el('div', { class: 'lg-inspector-head' }, [
        el('strong', { style: { fontSize: '12.5px' }, text: `Page ${state.currentPage} Context` }),
        el('span', { class: 'modal-note', text: `${page.getWidth().toFixed(0)} × ${page.getHeight().toFixed(0)} pt` })
      ]),
      el('div', { class: 'lg-inspector-actions' }, [
        el('button', { type: 'button', class: 'btn small', text: 'Rotate -90°', onclick: () => A.rotateSelected(-90) }),
        el('button', { type: 'button', class: 'btn small', text: 'Rotate +90°', onclick: () => A.rotateSelected(90) }),
        el('button', { type: 'button', class: 'btn small', text: 'Watermark', onclick: () => A.watermarkDialog() }),
        el('button', { type: 'button', class: 'btn small', text: 'Header / Footer', onclick: () => A.headerFooterDialog() }),
        el('button', { type: 'button', class: 'btn small', text: 'Crop', onclick: () => A.cropDialog() }),
        el('button', { type: 'button', class: 'btn small', text: 'Properties', onclick: () => A.editPropertiesDialog() })
      ])
    ]);
    panel.appendChild(pageCard);
  }

  if (state.annotations.length || state.formFields.length) {
    const summaryCard = el('div', { class: 'lg-inspector-card' }, [
      state.annotations.length
        ? el('div', { class: 'prop-row' }, [
          el('span', { class: 'prop-key', text: 'Pending annotations' }),
          el('button', {
            type: 'button',
            class: 'btn small primary',
            text: `Apply (${state.annotations.length})`,
            onclick: () => A.commitAnnotations()
          })
        ])
        : null,
      state.formFields.length
        ? el('div', { class: 'prop-row' }, [
          el('span', { class: 'prop-key', text: `${state.formFields.length} form field(s)` }),
          el('button', {
            type: 'button',
            class: 'btn small',
            text: 'Open Fields',
            onclick: () => document.querySelector('.side-tab[data-side="fields"]')?.click()
          })
        ])
        : null
    ]);
    panel.appendChild(summaryCard);
  }
}

export async function renderThumbnails() {
  const panel = document.getElementById('thumbnails-panel');
  panel.innerHTML = '';
  if (!state.pdfjsDoc) return;
  for (let n = 1; n <= state.numPages; n++) {
    const canvas = await renderThumbnail(state.pdfjsDoc, n, 150);
    const quick = el('div', { class: 'thumb-actions' }, [
      el('button', {
        class: 'thumb-btn', title: 'Rotate right', text: '↻',
        onclick: e => { e.stopPropagation(); A.rotateSelected(90, n); }
      }),
      el('button', {
        class: 'thumb-btn', title: 'Duplicate page', text: '⧉',
        onclick: e => { e.stopPropagation(); A.duplicatePageDialog(n); }
      })
    ]);
    const item = el('div', {
      class: `thumb-item ${state.currentPage === n ? 'active' : ''}`,
      onclick: () => scrollToPage(n)
    }, [canvas, quick, el('span', { class: 'thumb-label', text: String(n) })]);
    panel.appendChild(item);
  }
}

export async function renderOutline() {
  const panel = document.getElementById('outline-panel');
  panel.innerHTML = '';
  if (!state.outline.length) {
    panel.appendChild(el('p', { class: 'modal-note', text: 'This document has no bookmarks.' }));
    return;
  }
  const add = async (items, level = 1) => {
    for (const item of items) {
      const node = el('div', {
        class: `outline-item outline-lvl-${Math.min(level, 4)}`,
        text: item.title || '(untitled)',
        onclick: async () => {
          try {
            const dest = item.dest;
            const resolved = typeof dest === 'string' ? await state.pdfjsDoc.getDestination(dest) : dest;
            const ref = Array.isArray(resolved) ? resolved[0] : resolved;
            const idx = typeof ref === 'number' ? ref : await state.pdfjsDoc.getPageIndex(ref);
            scrollToPage(idx + 1);
          } catch { /* destination not resolvable */ }
        }
      });
      panel.appendChild(node);
      if (item.items?.length) await add(item.items, level + 1);
    }
  };
  await add(state.outline);
}

export function renderSearchResults() {
  const panel = document.getElementById('search-results');
  const nav = document.getElementById('search-nav');
  if (nav) {
    nav.classList.toggle('hidden', !state.searchResults.length);
    const counter = document.getElementById('search-counter');
    if (counter) {
      counter.textContent = state.searchResults.length
        ? `${state.searchIndex + 1} / ${state.searchResults.length}`
        : '0 / 0';
    }
  }
  panel.innerHTML = '';
  if (!state.searchResults.length) {
    panel.appendChild(el('p', {
      class: 'modal-note',
      text: state.searchQuery ? 'No matches found.' : 'Search for text in the document.'
    }));
    return;
  }
  state.searchResults.forEach((r, i) => {
    panel.appendChild(el('div', {
      class: `result-item ${i === state.searchIndex ? 'active' : ''}`,
      onclick: () => highlightSearchResult(i)
    }, [
      el('div', { class: 'result-page', text: `Page ${r.page}` }),
      el('div', { class: 'result-snippet', text: r.text })
    ]));
  });
}

export function renderComments() {
  const panel = document.getElementById('comments-panel');
  panel.innerHTML = '';
  if (!state.annotations.length) {
    panel.appendChild(el('p', { class: 'modal-note', text: 'No pending annotations yet. Use the Comment or Edit tabs.' }));
    return;
  }
  const labels = {
    highlight: 'Highlight', underline: 'Underline', strikeout: 'Strikethrough',
    note: 'Sticky Note', text: 'Free Text', stamp: 'Stamp', ink: 'Drawing',
    rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line',
    image: 'Image', signature: 'Signature'
  };
  state.annotations.forEach(a => {
    const label = labels[a.type] || a.type;
    panel.appendChild(el('div', {
      class: `comment-item ${state.selection?.id === a.id ? 'selected' : ''}`,
      onclick: () => {
        state.selection = a;
        scrollToPage(a.page);
      }
    }, [
      el('div', { class: 'comment-meta' }, [
        el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, [
          el('span', { style: { width: '9px', height: '9px', borderRadius: '50%', background: a.color || '#ffd600', display: 'inline-block' } }),
          label
        ]),
        el('span', { text: `p.${a.page}` })
      ]),
      a.text ? el('div', { class: 'comment-body', text: a.text }) : null,
      el('button', {
        class: 'btn small danger',
        style: { marginTop: '6px' },
        text: 'Delete',
        onclick: e => { e.stopPropagation(); deleteAnnotationById(a.id); }
      })
    ]));
  });
}

export async function renderProperties() {
  const panel = document.getElementById('properties-panel');
  panel.innerHTML = '';
  const rows = [
    ['File name', state.fileName || '—'],
    ['File size', state.fileSize ? `${(state.fileSize / 1024).toFixed(1)} KB` : '—'],
    ['Pages', String(state.numPages || 0)],
    ['Title', state.metadata.Title || '—'],
    ['Author', state.metadata.Author || '—'],
    ['Subject', state.metadata.Subject || '—'],
    ['Keywords', state.metadata.Keywords || '—'],
    ['Creator', state.metadata.Creator || '—'],
    ['Producer', state.metadata.Producer || '—'],
    ['Encrypted', state.password ? 'Yes (unlocked)' : 'No']
  ];
  rows.forEach(([k, v]) => panel.appendChild(el('div', { class: 'prop-row' }, [
    el('span', { class: 'prop-key', text: k }),
    el('span', { class: 'prop-val', text: String(v) })
  ])));
  if (state.pdfLibDoc && state.pdfLibDoc.getPageCount() > 0) {
    const page = state.pdfLibDoc.getPage(Math.max(0, state.currentPage - 1));
    panel.appendChild(el('div', { class: 'prop-row' }, [
      el('span', { class: 'prop-key', text: `Page ${state.currentPage} size` }),
      el('span', { class: 'prop-val', text: `${page.getWidth().toFixed(0)} × ${page.getHeight().toFixed(0)} pt` })
    ]));
    panel.appendChild(el('button', {
      class: 'btn small',
      style: { marginTop: '12px', width: '100%' },
      text: 'Edit properties',
      onclick: () => A.editPropertiesDialog()
    }));
  }
}

export function renderFields() {
  const panel = document.getElementById('fields-panel');
  panel.innerHTML = '';
  if (!state.formFields.length) {
    panel.appendChild(el('p', { class: 'modal-note', text: 'No form fields detected in this document.' }));
    return;
  }
  state.formFields.forEach(field => {
    let control;
    if (field.kind === 'checkbox') {
      control = el('input', { type: 'checkbox' });
      control.checked = Boolean(field.value);
      control.addEventListener('change', () => {
        field.value = control.checked;
        A.updateFormFieldValues({ [field.name]: field.value });
      });
    } else if (field.kind === 'dropdown' || field.kind === 'radio' || field.kind === 'optionList') {
      control = el('select', {}, [
        el('option', { value: '', text: '— Select —' }),
        ...(field.options || []).map(opt => el('option', { value: opt, text: opt }))
      ]);
      control.value = field.value || '';
      control.addEventListener('change', () => {
        field.value = control.value;
        A.updateFormFieldValues({ [field.name]: field.value });
      });
    } else {
      control = el('input', { type: 'text', value: String(field.value || '') });
      control.addEventListener('change', () => {
        field.value = control.value;
        A.updateFormFieldValues({ [field.name]: field.value });
      });
    }
    panel.appendChild(el('div', { class: 'field-item' }, [
      el('label', {
        text: `${field.name} · p.${field.page} (${field.kind})`,
        onclick: () => scrollToPage(field.page)
      }),
      control
    ]));
  });
}

export async function refreshAllPanels() {
  renderInspector();
  await Promise.allSettled([
    renderThumbnails(),
    renderOutline(),
    renderSearchResults(),
    renderComments(),
    renderProperties(),
    renderFields()
  ]);
}
