// PDF page rendering, selectable text layer, clickable links, annotation visuals, and direct manipulation.
import { state, Tool, emitEvent, set, setStatus, pushUndo } from '../core/state.js';
import {
  renderPageToCanvas, renderTextLayer, getPageLinks, resolveDestinationPage,
  pageRect, getPageTextItems, transformRectForZoom
} from '../core/pdfjsEngine.js';
import { toast, openModal, el } from './dom.js';

const wraps = new Map();
const textCache = new Map();
const pageMeta = new Map();
let drawing = null;
let previewEl = null;

function hexToRgba(hex = '#ffd600', alpha = 0.38) {
  const clean = String(hex).replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return `rgba(255, 214, 0, ${alpha})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function viewerWidth() {
  const scroll = document.getElementById('viewer-scroll');
  return scroll ? Math.max(320, scroll.clientWidth - 44) : 800;
}

function viewerHeight() {
  const scroll = document.getElementById('viewer-scroll');
  return scroll ? Math.max(320, scroll.clientHeight - 44) : 800;
}

async function baseViewport(pageNum) {
  const page = await state.pdfjsDoc.getPage(pageNum);
  return page.getViewport({ scale: 1 });
}

function scaleFor(pageNum) {
  const z = state.zoom;
  if (typeof z === 'number') return z;
  const cached = pageMeta.get(pageNum);
  if (!cached) return 1;
  if (z === 'fit-width') return Math.max(0.25, (viewerWidth() - 16) / cached.width);
  if (z === 'fit-page') return Math.max(0.25, Math.min((viewerWidth() - 16) / cached.width, (viewerHeight() - 16) / cached.height));
  return state.zoomFactor || 1;
}

export async function renderDocument({ preserveScroll = false } = {}) {
  const container = document.getElementById('pages-container');
  const scroll = document.getElementById('viewer-scroll');
  const prevTop = preserveScroll ? scroll.scrollTop : 0;
  wraps.clear();
  textCache.clear();
  container.innerHTML = '';

  if (!state.pdfjsDoc) {
    container.appendChild(el('div', {
      class: 'empty-state', id: 'empty-state',
      html: `
      <img class="empty-logo" src="/logo.png" alt="PRO PDF" />
      <h2>Open a PDF to begin</h2>
      <p>View, select text, annotate, sign, fill forms, organize, and convert PDF files — all locally in your browser.</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
        <button class="btn btn-hero-white large" id="btn-open-empty">Choose a PDF file</button>
        <button class="btn btn-hero-glass large" id="btn-new-empty">Create blank PDF</button>
      </div>`
    }));
    return;
  }

  for (let n = 1; n <= state.numPages; n++) {
    const vp1 = await baseViewport(n);
    pageMeta.set(n, { width: vp1.width, height: vp1.height });
    const wrap = el('div', { class: 'page-wrap', 'data-page': String(n) });
    if (state.viewMode === 'single' && n !== state.currentPage) wrap.classList.add('hidden');
    wrap.appendChild(el('div', { class: 'page-label', text: `Page ${n}` }));
    const canvas = el('canvas');
    const textLayer = el('div', { class: 'textLayer' });
    const linkLayer = el('div', { class: 'link-layer' });
    const overlay = el('div', { class: 'page-overlay' });
    wrap.append(canvas, textLayer, linkLayer, overlay);
    container.appendChild(wrap);
    wraps.set(n, { wrap, canvas, textLayer, linkLayer, overlay });
    bindOverlay(overlay, n);
  }
  await renderAllPages();
  scroll.scrollTop = prevTop;
  updateCurrentPageFromScroll();
}

export async function renderAllPages() {
  if (!state.pdfjsDoc) return;
  const jobs = [];
  for (const [n, entry] of wraps) {
    const scale = scaleFor(n);
    if (n === 1) state.zoomFactor = scale;
    jobs.push((async () => {
      const page = await state.pdfjsDoc.getPage(n);
      const viewport = await renderPageToCanvas(page, entry.canvas, scale);
      entry.wrap.dataset.scale = String(scale);
      entry.overlay.style.width = entry.canvas.style.width;
      entry.overlay.style.height = entry.canvas.style.height;
      entry.linkLayer.style.width = entry.canvas.style.width;
      entry.linkLayer.style.height = entry.canvas.style.height;
      await renderTextLayer(page, entry.textLayer, viewport);
      await renderLinks(n, entry.linkLayer, scale);
      renderOverlay(n);
    })());
  }
  await Promise.all(jobs);
}

async function renderLinks(pageNum, linkLayer, scale) {
  linkLayer.innerHTML = '';
  const links = await getPageLinks(state.pdfjsDoc, pageNum);
  for (const link of links) {
    const a = el('a', {
      class: 'pdf-link',
      title: link.url || 'Go to destination',
      style: {
        left: `${link.x * scale}px`,
        top: `${link.y * scale}px`,
        width: `${link.width * scale}px`,
        height: `${link.height * scale}px`
      }
    });
    if (link.url) {
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    } else if (link.dest) {
      a.href = '#';
      a.addEventListener('click', async e => {
        e.preventDefault();
        const targetPage = await resolveDestinationPage(state.pdfjsDoc, link.dest);
        if (targetPage) scrollToPage(targetPage);
      });
    }
    linkLayer.appendChild(a);
  }
}

export function renderOverlay(pageNum) {
  const entry = wraps.get(pageNum);
  if (!entry) return;
  const scale = Number(entry.wrap.dataset.scale) || 1;
  const overlay = entry.overlay;
  overlay.innerHTML = '';
  const isInteractiveOverlay = state.tool !== Tool.SELECT && state.tool !== Tool.HAND;
  overlay.classList.toggle('tool-active', isInteractiveOverlay);
  overlay.classList.toggle('hand-active', state.tool === Tool.HAND);
  overlay.classList.toggle('select-passthrough', state.tool === Tool.SELECT);
  entry.textLayer.classList.toggle('selecting-enabled', state.tool === Tool.SELECT);

  // Search hits
  state.searchResults.forEach((res, idx) => {
    if (res.page !== pageNum) return;
    for (const rect of res.rects || []) {
      const r = transformRectForZoom(rect, scale);
      overlay.appendChild(el('div', {
        class: `search-hit ${idx === state.searchIndex ? 'current' : ''}`,
        style: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` }
      }));
    }
  });

  // Annotations
  for (const anno of state.annotations.filter(a => a.page === pageNum)) {
    overlay.appendChild(annotationElement(anno, scale, pageNum));
  }
}

function annotationElement(a, scale, pageNum) {
  const isSelected = a.id === state.selection?.id;
  const sw = Math.max(1, (a.lineWidth || 2) * scale);
  const base = {
    left: `${a.x * scale}px`,
    top: `${a.y * scale}px`,
    width: `${a.width * scale}px`,
    height: `${a.height * scale}px`,
    borderColor: a.color || '#000',
    color: a.color || '#000'
  };
  let node;
  switch (a.type) {
    case 'highlight':
      node = el('div', {
        class: `anno highlight ${isSelected ? 'selected' : ''}`,
        style: { ...base, backgroundColor: hexToRgba(a.color || '#ffd600', a.opacity ?? 0.38) }
      });
      break;
    case 'underline':
      node = el('div', {
        class: `anno underline ${isSelected ? 'selected' : ''}`,
        style: { ...base, borderBottomWidth: `${sw}px` }
      });
      break;
    case 'strikeout':
      node = el('div', {
        class: `anno strikeout ${isSelected ? 'selected' : ''}`,
        style: base
      }, [
        el('div', {
          class: 'strike-bar',
          style: { borderTopColor: a.color || '#000', borderTopWidth: `${sw}px` }
        })
      ]);
      break;
    case 'rect':
      node = el('div', {
        class: `anno rect ${isSelected ? 'selected' : ''}`,
        style: { ...base, borderWidth: `${sw}px` }
      });
      break;
    case 'ellipse':
      node = el('div', {
        class: `anno ellipse ${isSelected ? 'selected' : ''}`,
        style: { ...base, borderWidth: `${sw}px` }
      });
      break;
    case 'text':
      node = el('div', {
        class: `anno textbox ${isSelected ? 'selected' : ''}`,
        style: {
          ...base,
          fontSize: `${(a.fontSize || 14) * scale}px`,
          backgroundColor: a.backgroundColor || 'rgba(255,255,255,.88)'
        },
        text: a.text || ''
      });
      node.addEventListener('dblclick', e => { e.stopPropagation(); showTextEditor(a, pageNum); });
      break;
    case 'stamp':
      node = el('div', {
        class: `anno stamp ${isSelected ? 'selected' : ''}`,
        style: {
          ...base,
          fontSize: `${(a.fontSize || 14) * scale}px`,
          borderWidth: `${Math.max(2, 2 * scale)}px`,
          borderColor: a.color || '#e05260',
          color: a.color || '#e05260'
        },
        text: String(a.text || 'APPROVED').toUpperCase()
      });
      node.addEventListener('dblclick', e => { e.stopPropagation(); showTextEditor(a, pageNum); });
      break;
    case 'note':
      node = el('div', {
        class: `anno note ${isSelected ? 'selected' : ''}`,
        style: {
          left: `${a.x * scale}px`,
          top: `${a.y * scale}px`,
          width: `${22 * scale}px`,
          height: `${22 * scale}px`,
          backgroundColor: a.color || '#e6a23c'
        },
        text: '!',
        title: a.text || 'Comment'
      });
      node.addEventListener('dblclick', e => { e.stopPropagation(); showNoteEditor(a); });
      break;
    case 'line':
      node = svgForPoints(a.points || [], scale, a);
      break;
    case 'ink':
      node = svgForPoints(a.points || [], scale, a);
      break;
    case 'image':
    case 'signature': {
      node = el('div', {
        class: `anno anno-image-wrap ${isSelected ? 'selected' : ''}`,
        style: base
      }, [
        el('img', {
          class: 'anno-image',
          src: a.image?.dataUrl || '',
          alt: a.type,
          draggable: false
        })
      ]);
      break;
    }
    default:
      node = el('div', { class: 'anno', style: base });
  }

  node.dataset.annoId = a.id;
  node.classList.add('interactive');

  if (isSelected && !['line', 'ink', 'note'].includes(a.type)) {
    attachResizeHandles(node, a, pageNum, scale);
  }
  return node;
}

function attachResizeHandles(node, anno, pageNum, scale) {
  const handles = ['nw', 'ne', 'sw', 'se'];
  for (const dir of handles) {
    const h = el('div', { class: `resize-handle handle-${dir}`, 'data-handle': dir });
    h.addEventListener('pointerdown', e => {
      e.stopPropagation();
      e.preventDefault();
      startResize(anno, pageNum, scale, dir, e);
    });
    node.appendChild(h);
  }
}

function startResize(anno, pageNum, scale, dir, e) {
  const start = {
    clientX: e.clientX,
    clientY: e.clientY,
    x: anno.x,
    y: anno.y,
    w: anno.width,
    h: anno.height
  };
  let resized = false;
  const move = ev => {
    const dx = (ev.clientX - start.clientX) / scale;
    const dy = (ev.clientY - start.clientY) / scale;
    if (!resized && Math.abs(dx) + Math.abs(dy) > 1) {
      pushUndo();
      resized = true;
    }
    let nx = start.x;
    let ny = start.y;
    let nw = start.w;
    let nh = start.h;
    if (dir.includes('e')) nw = Math.max(12, start.w + dx);
    if (dir.includes('s')) nh = Math.max(10, start.h + dy);
    if (dir.includes('w')) {
      const nextW = Math.max(12, start.w - dx);
      nx = start.x + (start.w - nextW);
      nw = nextW;
    }
    if (dir.includes('n')) {
      const nextH = Math.max(10, start.h - dy);
      ny = start.y + (start.h - nextH);
      nh = nextH;
    }
    anno.x = nx; anno.y = ny; anno.width = nw; anno.height = nh;
    renderOverlay(pageNum);
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    if (resized) emitEvent('annotations');
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
}

function svgForPoints(points, scale, a) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `anno ink ${a.id === state.selection?.id ? 'selected' : ''}`);
  svg.style.position = 'absolute';
  svg.style.inset = '0';
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.overflow = 'visible';
  svg.style.pointerEvents = 'none';
  const meta = pageMeta.get(a.page) || { width: 612, height: 792 };
  svg.setAttribute('viewBox', `0 0 ${meta.width} ${meta.height}`);
  if (points.length > 1) {
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('fill', 'none');
    hit.setAttribute('stroke', 'rgba(0,0,0,0)');
    hit.setAttribute('stroke-width', String(Math.max((a.lineWidth || 2) * 4, 14)));
    hit.style.pointerEvents = 'stroke';
    svg.appendChild(hit);

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', a.color || '#000');
    path.setAttribute('stroke-width', String(a.lineWidth || 2));
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  }
  return svg;
}

function baseCoords(e, overlay, scale) {
  const rect = overlay.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / scale,
    y: (e.clientY - rect.top) / scale
  };
}

function bindOverlay(overlay, pageNum) {
  overlay.addEventListener('pointerdown', e => {
    if (!state.pdfjsDoc) return;
    if (e.button === 2) return;
    const scale = Number(overlay.parentElement.dataset.scale) || 1;
    const pt = baseCoords(e, overlay, scale);
    const targetAnno = e.target.closest?.('[data-anno-id]');

    if (state.tool === Tool.HAND) {
      startPan(e);
      return;
    }

    if (state.tool === Tool.SELECT) {
      if (targetAnno) {
        const anno = state.annotations.find(a => a.id === targetAnno.dataset.annoId);
        state.selection = anno || null;
        emitEvent('selection', state.selection);
        renderOverlay(pageNum);
        if (anno) startMove(anno, pageNum, scale, e);
      } else if (state.selection) {
        state.selection = null;
        emitEvent('selection', null);
        renderOverlay(pageNum);
      }
      return;
    }

    if ([Tool.NOTE, Tool.TEXT, Tool.STAMP, Tool.SIGNATURE, Tool.IMAGE].includes(state.tool)) {
      placePointAnnotation(state.tool, pt, pageNum);
      return;
    }

    drawing = { pageNum, scale, start: pt, points: [pt], type: state.tool, overlay };
    overlay.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });

  overlay.addEventListener('pointermove', e => {
    if (!drawing || drawing.pageNum !== pageNum) return;
    const pt = baseCoords(e, drawing.overlay, drawing.scale);
    drawing.points.push(pt);
    updatePreview(pt);
  });

  overlay.addEventListener('pointerup', e => {
    if (!drawing || drawing.pageNum !== pageNum) return;
    const pt = baseCoords(e, drawing.overlay, drawing.scale);
    finishDrawing(pt);
  });

  overlay.addEventListener('contextmenu', e => {
    const targetAnno = e.target.closest?.('[data-anno-id]');
    if (targetAnno) {
      e.preventDefault();
      const anno = state.annotations.find(a => a.id === targetAnno.dataset.annoId);
      if (!anno) return;
      state.selection = anno;
      emitEvent('selection', anno);
      renderOverlay(pageNum);
      showAnnotationContextMenu(e.clientX, e.clientY, anno, pageNum);
      return;
    }
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) {
      e.preventDefault();
      showTextSelectionContextMenu(e.clientX, e.clientY, pageNum);
    }
  });
}

function startPan(e) {
  const scroll = document.getElementById('viewer-scroll');
  if (!scroll) return;
  const start = { x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
  const move = ev => {
    scroll.scrollLeft = start.left - (ev.clientX - start.x);
    scroll.scrollTop = start.top - (ev.clientY - start.y);
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
}

function clampContextMenuPos(menu, x, y) {
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - 210))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - 190))}px`;
  menu.classList.remove('hidden');
  setTimeout(() => {
    const onOutside = ev => {
      if (menu.contains(ev.target)) return;
      document.removeEventListener('pointerdown', onOutside, true);
      hideContextMenu();
    };
    document.addEventListener('pointerdown', onOutside, true);
  }, 0);
}

function showTextSelectionContextMenu(x, y, pageNum) {
  const menu = document.getElementById('context-menu');
  if (!menu) return;
  menu.innerHTML = '';
  const selectedText = window.getSelection()?.toString() || '';
  menu.appendChild(el('button', {
    text: 'Copy selected text',
    onclick: () => {
      hideContextMenu();
      navigator.clipboard?.writeText(selectedText);
      toast('Text copied');
    }
  }));
  menu.appendChild(el('button', {
    text: 'Highlight selection',
    onclick: () => { hideContextMenu(); markupBrowserSelection(Tool.HIGHLIGHT, pageNum); }
  }));
  menu.appendChild(el('button', {
    text: 'Underline selection',
    onclick: () => { hideContextMenu(); markupBrowserSelection(Tool.UNDERLINE, pageNum); }
  }));
  menu.appendChild(el('button', {
    text: 'Strikethrough selection',
    onclick: () => { hideContextMenu(); markupBrowserSelection(Tool.STRIKEOUT, pageNum); }
  }));
  clampContextMenuPos(menu, x, y);
}

export function markupBrowserSelection(type, fallbackPage = state.currentPage) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const clientRects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1);
  if (!clientRects.length) return false;

  const anchorNode = range.commonAncestorContainer.nodeType === 1
    ? range.commonAncestorContainer
    : range.commonAncestorContainer.parentElement;
  const pageWrap = anchorNode?.closest?.('.page-wrap');
  const pageNum = Number(pageWrap?.dataset.page) || fallbackPage;
  const entry = wraps.get(pageNum);
  if (!entry) return false;

  const overlayRect = entry.overlay.getBoundingClientRect();
  const scale = Number(entry.wrap.dataset.scale) || 1;
  pushUndo();
  for (const r of clientRects) {
    state.annotations.push({
      id: `a${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      page: pageNum,
      type,
      color: state.toolColor,
      lineWidth: state.lineWidth,
      x: (r.left - overlayRect.left) / scale,
      y: (r.top - overlayRect.top) / scale,
      width: r.width / scale,
      height: r.height / scale
    });
  }
  sel.removeAllRanges();
  emitEvent('annotations');
  renderOverlay(pageNum);
  toast(`Added ${type}`);
  return true;
}

function showAnnotationContextMenu(x, y, anno, pageNum) {
  const menu = document.getElementById('context-menu');
  if (!menu) return;
  menu.innerHTML = '';
  menu.appendChild(el('button', {
    text: 'Delete annotation',
    onclick: () => { hideContextMenu(); deleteSelectedAnnotation(); }
  }));
  if (anno.type === 'note') {
    menu.appendChild(el('button', {
      text: 'Edit comment',
      onclick: () => { hideContextMenu(); showNoteEditor(anno); }
    }));
  } else if (anno.type === 'text' || anno.type === 'stamp') {
    menu.appendChild(el('button', {
      text: 'Edit text',
      onclick: () => { hideContextMenu(); showTextEditor(anno, pageNum); }
    }));
  }
  menu.appendChild(el('button', {
    text: 'Select tool',
    onclick: () => { hideContextMenu(); emitEvent('tool-request', Tool.SELECT); }
  }));
  clampContextMenuPos(menu, x, y);
}

export function hideContextMenu() {
  document.getElementById('context-menu')?.classList.add('hidden');
}

function startMove(anno, pageNum, scale, e) {
  const start = {
    x: e.clientX,
    y: e.clientY,
    ax: anno.x,
    ay: anno.y,
    apoints: anno.points?.map(p => ({ ...p }))
  };
  let moved = false;
  const move = ev => {
    const dx = (ev.clientX - start.x) / scale;
    const dy = (ev.clientY - start.y) / scale;
    if (!moved && Math.abs(dx) + Math.abs(dy) > 1.5) {
      pushUndo();
      moved = true;
    }
    if (!moved) return;
    anno.x = start.ax + dx;
    anno.y = start.ay + dy;
    if (start.apoints) anno.points = start.apoints.map(p => ({ x: p.x + dx, y: p.y + dy }));
    renderOverlay(pageNum);
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    if (moved) {
      emitEvent('annotations');
    } else if (anno.type === 'note') {
      showNoteEditor(anno);
    }
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
}

function rectFrom(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y)
  };
}

function updatePreview(pt) {
  if (!drawing) return;
  if (drawing.type === Tool.INK || drawing.type === Tool.LINE) {
    if (!previewEl || previewEl.parentElement !== drawing.overlay) {
      previewEl?.remove();
      previewEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      previewEl.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;';
      const meta = pageMeta.get(drawing.pageNum) || { width: 612, height: 792 };
      previewEl.setAttribute('viewBox', `0 0 ${meta.width} ${meta.height}`);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', state.toolColor);
      path.setAttribute('stroke-width', String(state.lineWidth || 2));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      previewEl.appendChild(path);
      drawing.overlay.appendChild(previewEl);
    }
    const pts = drawing.type === Tool.LINE ? [drawing.start, pt] : drawing.points;
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
    previewEl.firstChild.setAttribute('d', d);
    return;
  }

  const r = rectFrom(drawing.start, pt);
  if (!previewEl || previewEl.parentElement !== drawing.overlay) {
    previewEl?.remove();
    previewEl = el('div', {
      class: `anno ${drawing.type === 'highlight' ? 'highlight' : drawing.type === 'ellipse' ? 'ellipse' : 'rect'}`,
      style: { opacity: 0.65, pointerEvents: 'none' }
    });
    drawing.overlay.appendChild(previewEl);
  }
  Object.assign(previewEl.style, {
    left: `${r.x * drawing.scale}px`,
    top: `${r.y * drawing.scale}px`,
    width: `${r.width * drawing.scale}px`,
    height: `${r.height * drawing.scale}px`,
    borderColor: state.toolColor,
    backgroundColor: drawing.type === 'highlight' ? hexToRgba(state.toolColor, 0.38) : 'transparent'
  });
}

async function finishDrawing(pt) {
  if (!drawing) return;
  const d = drawing;
  drawing = null;
  previewEl?.remove();
  previewEl = null;

  if (d.points.length < 2) return;
  const rect = rectFrom(d.start, pt);
  if (rect.width < 2 && rect.height < 2 && d.type !== Tool.INK) return;

  pushUndo();
  const common = {
    id: `a${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    page: d.pageNum,
    color: state.toolColor,
    lineWidth: state.lineWidth,
    ...rect
  };

  if ([Tool.HIGHLIGHT, Tool.UNDERLINE, Tool.STRIKEOUT].includes(d.type)) {
    const items = await textItemsForPage(d.pageNum);
    const hits = items.filter(item => intersects(item.rect, rect));
    if (!hits.length) {
      state.annotations.push({ ...common, type: d.type });
    } else {
      for (const hit of hits) {
        state.annotations.push({
          ...common,
          id: `${common.id}-${Math.random().toString(36).slice(2, 6)}`,
          x: hit.rect.x,
          y: hit.rect.y,
          width: hit.rect.width,
          height: hit.rect.height,
          type: d.type
        });
      }
    }
  } else if (d.type === Tool.LINE) {
    state.annotations.push({
      ...common,
      type: d.type,
      points: [{ ...d.start }, { ...pt }]
    });
  } else if (d.type === Tool.INK) {
    state.annotations.push({ ...common, type: d.type, points: d.points.map(p => ({ ...p })) });
  } else {
    state.annotations.push({ ...common, type: d.type });
  }
  state.selection = null;
  emitEvent('annotations');
  renderOverlay(d.pageNum);
  setStatus(`${d.type} added`);
  set({ isDirty: true }, 'dirty');
}

function intersects(a, b) {
  return !(a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y);
}

async function textItemsForPage(pageNum) {
  if (textCache.has(pageNum)) return textCache.get(pageNum);
  const page = await state.pdfjsDoc.getPage(pageNum);
  const vp = page.getViewport({ scale: 1 });
  const items = await getPageTextItems(page);
  const mapped = items.map(i => ({ text: i.str, rect: pageRect(page, vp, i) }));
  textCache.set(pageNum, mapped);
  return mapped;
}

function placePointAnnotation(type, pt, pageNum) {
  const base = {
    id: `a${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    page: pageNum,
    x: pt.x,
    y: pt.y,
    width: 160,
    height: 40,
    color: state.toolColor,
    fontSize: state.fontSize
  };
  if (type === Tool.NOTE) {
    pushUndo();
    const a = { ...base, type: Tool.NOTE, width: 22, height: 22, text: 'Comment', color: '#e6a23c' };
    state.annotations.push(a);
    renderOverlay(pageNum);
    showNoteEditor(a);
    emitEvent('annotations');
    return;
  }
  if (type === Tool.STAMP) {
    pushUndo();
    const label = String(state.stampText || 'APPROVED').toUpperCase();
    const size = Math.max(14, state.fontSize);
    const a = {
      ...base,
      type: Tool.STAMP,
      text: label,
      fontSize: size,
      color: state.toolColor === '#ffd600' ? '#e05260' : state.toolColor,
      width: Math.max(96, label.length * size * 0.68 + 18),
      height: size + 12
    };
    state.annotations.push(a);
    state.selection = a;
    emitEvent('annotations');
    renderOverlay(pageNum);
    setToolSafe(Tool.SELECT);
    return;
  }
  if (type === Tool.TEXT) {
    openModal({
      title: 'Add text',
      body: (() => {
        const ta = el('textarea', { rows: 4 });
        setTimeout(() => ta.focus(), 30);
        const wrap = el('div', {}, [el('label', { text: 'Text to place on the page' }), ta]);
        wrap._input = ta;
        return wrap;
      })(),
      onConfirm: body => {
        const text = body._input.value.trim();
        if (!text) return false;
        pushUndo();
        const lines = text.split('\n');
        const created = {
          ...base,
          type: Tool.TEXT,
          text,
          width: Math.min(440, Math.max(60, Math.max(...lines.map(l => l.length)) * state.fontSize * 0.58 + 12)),
          height: Math.max(24, lines.length * state.fontSize * 1.35 + 6)
        };
        state.annotations.push(created);
        state.selection = created;
        emitEvent('annotations');
        renderOverlay(pageNum);
        set({ isDirty: true }, 'dirty');
      }
    });
    return;
  }
  if (type === Tool.SIGNATURE || type === Tool.IMAGE) {
    const dataUrl = type === Tool.SIGNATURE ? state.signatureImage : state.overlayImage;
    if (!dataUrl) {
      toast(`Create a ${type === Tool.SIGNATURE ? 'signature' : 'image'} first using the toolbar`);
      return;
    }
    const img = new Image();
    img.onload = () => {
      pushUndo();
      const ratio = (img.height || 100) / (img.width || 200);
      const w = 150;
      const h = Math.max(20, w * ratio);
      const created = {
        ...base,
        type,
        width: w,
        height: h,
        image: { dataUrl, type: dataUrl.split(';')[0].replace('data:', '') }
      };
      state.annotations.push(created);
      state.selection = created;
      emitEvent('annotations');
      renderOverlay(pageNum);
      set({ isDirty: true }, 'dirty');
      setToolSafe(Tool.SELECT);
    };
    img.src = dataUrl;
  }
}

function setToolSafe(t) {
  emitEvent('tool-request', t);
}

function showNoteEditor(anno) {
  openModal({
    title: 'Comment',
    body: (() => {
      const ta = el('textarea', { rows: 5 });
      ta.value = anno.text || '';
      const wrap = el('div', {}, [el('label', { text: `Note on page ${anno.page}` }), ta]);
      wrap._input = ta;
      return wrap;
    })(),
    confirmLabel: 'Save comment',
    onConfirm: body => {
      pushUndo();
      anno.text = body._input.value;
      emitEvent('annotations');
      setStatus('Comment updated');
    }
  });
}

function showTextEditor(anno, pageNum) {
  openModal({
    title: anno.type === 'stamp' ? 'Edit stamp' : 'Edit text',
    body: (() => {
      const ta = el('textarea', { rows: anno.type === 'stamp' ? 2 : 4 });
      ta.value = anno.text || '';
      const wrap = el('div', {}, [el('label', { text: 'Text' }), ta]);
      wrap._input = ta;
      return wrap;
    })(),
    confirmLabel: 'Update',
    onConfirm: body => {
      const next = body._input.value.trim();
      if (!next) return false;
      pushUndo();
      anno.text = anno.type === 'stamp' ? next.toUpperCase() : next;
      const lines = anno.text.split('\n');
      const fs = anno.fontSize || 14;
      anno.width = Math.min(440, Math.max(60, Math.max(...lines.map(l => l.length)) * fs * 0.6 + 14));
      anno.height = Math.max(24, lines.length * fs * 1.35 + 6);
      emitEvent('annotations');
      renderOverlay(pageNum);
    }
  });
}

export function scrollToPage(pageNum) {
  if (state.viewMode === 'single') {
    for (const [n, entry] of wraps) {
      entry.wrap.classList.toggle('hidden', n !== pageNum);
    }
    const scroll = document.getElementById('viewer-scroll');
    if (scroll) scroll.scrollTop = 0;
    set({ currentPage: pageNum }, 'page');
    return;
  }
  const entry = wraps.get(pageNum) || wraps.get(1);
  if (entry) entry.wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  set({ currentPage: pageNum }, 'page');
  updateCurrentPageFromScroll();
}

export function highlightSearchResult(index) {
  set({ searchIndex: index }, 'search');
  const res = state.searchResults[index];
  if (res) scrollToPage(res.page);
  refreshOverlays();
}

export function updateCurrentPageFromScroll() {
  if (!wraps.size || state.viewMode === 'single') return;
  const scroll = document.getElementById('viewer-scroll');
  const top = scroll.scrollTop + 80;
  let best = 1;
  for (const [n, entry] of wraps) {
    if (entry.wrap.offsetTop <= top) best = n;
  }
  if (best !== state.currentPage) set({ currentPage: best }, 'page');
}

export function refreshOverlays() {
  for (const n of wraps.keys()) renderOverlay(n);
}

export function deleteSelectedAnnotation() {
  if (!state.selection) { toast('Select an annotation first'); return false; }
  return deleteAnnotationById(state.selection.id);
}

export function deleteAnnotationById(id) {
  const anno = state.annotations.find(a => a.id === id);
  if (!anno) return false;
  pushUndo();
  state.annotations = state.annotations.filter(a => a.id !== id);
  if (state.selection?.id === id) state.selection = null;
  emitEvent('annotations');
  refreshOverlays();
  set({ isDirty: true }, 'dirty');
  setStatus('Annotation deleted');
  return true;
}

export function clearSelection() {
  state.selection = null;
  emitEvent('selection', null);
  refreshOverlays();
}
