// Side panels: thumbnails, outline, search, comments, properties, form fields.
import { state } from '../core/state.js';
import { renderThumbnail } from '../core/pdfjsEngine.js';
import * as A from '../actions.js';
import { el } from './dom.js';
import { scrollToPage, highlightSearchResult, deleteAnnotationById } from './viewer.js';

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
  await Promise.allSettled([
    renderThumbnails(),
    renderOutline(),
    renderSearchResults(),
    renderComments(),
    renderProperties(),
    renderFields()
  ]);
}
