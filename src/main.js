// Application bootstrap and event wiring.
import { state, set, on, setTool, setStatus, emitEvent } from './core/state.js';
import * as A from './actions.js';
import {
  renderDocument, refreshOverlays, scrollToPage,
  updateCurrentPageFromScroll, deleteSelectedAnnotation, hideContextMenu
} from './ui/viewer.js';
import {
  renderInspector, renderSearchResults, renderComments, renderOutline, renderProperties, renderFields
} from './ui/panels.js';
import { initRibbon, refreshRibbon } from './ui/ribbon.js';
import { renderHome, setMobileSection, getMobileSection } from './ui/home.js';
import { toast, el } from './ui/dom.js';
import { GlassTabNavigation } from './ui/glass.js';
import { initFileHistory } from './core/fileHistory.js';

let navTabIndicator = null;
let rightSideTabIndicator = null;
let leftSideTabIndicator = null;

const $ = id => document.getElementById(id);
const isMobileViewport = () => window.matchMedia('(max-width: 1023px)').matches;
let wasMobileViewport = isMobileViewport();

function syncDrawerBackdrop() {
  const backdrop = $('drawer-backdrop');
  if (!backdrop) return;
  const navOpen = $('topbar-nav')?.classList.contains('open');
  const leftOpen = isMobileViewport() && !$('left-sidebar')?.classList.contains('collapsed');
  const rightOpen = isMobileViewport() && !$('right-sidebar')?.classList.contains('collapsed');
  const show = Boolean(navOpen || leftOpen || rightOpen);
  backdrop.classList.toggle('hidden', !show);
  backdrop.setAttribute('aria-hidden', String(!show));
}

function setMobileNavOpen(open) {
  const nav = $('topbar-nav');
  const btn = $('btn-mobile-menu');
  if (!nav || !btn) return;
  const next = Boolean(open && isMobileViewport());
  nav.classList.toggle('open', next);
  btn.setAttribute('aria-expanded', String(next));
  if (next) {
    setSidebarCollapsed('left', true, false);
    setSidebarCollapsed('right', true, false);
  }
  syncDrawerBackdrop();
}

function setSidebarCollapsed(side, collapsed, updateBackdrop = true) {
  const sidebar = $(`${side}-sidebar`);
  const toggleBtn = $(`btn-toggle-${side}`);
  if (!sidebar) return;
  sidebar.classList.toggle('collapsed', collapsed);
  toggleBtn?.setAttribute('aria-expanded', String(!collapsed));
  if (!collapsed && isMobileViewport()) {
    const other = side === 'left' ? 'right' : 'left';
    setSidebarCollapsed(other, true, false);
    $('topbar-nav')?.classList.remove('open');
    $('btn-mobile-menu')?.setAttribute('aria-expanded', 'false');
  }
  if (updateBackdrop) syncDrawerBackdrop();
}

function closeMobileOverlays() {
  setMobileNavOpen(false);
  if (isMobileViewport()) {
    setSidebarCollapsed('left', true, false);
    setSidebarCollapsed('right', true, false);
  }
  syncDrawerBackdrop();
}

function syncMobileNavChrome() {
  const isHome = state.activeView === 'home';
  document.body.dataset.view = state.activeView;
  document.body.dataset.hasDoc = state.pdfLibDoc ? 'true' : 'false';

  const sub = $('mobile-header-sub');
  if (sub) {
    if (isHome) {
      const labels = { home: 'Home', files: 'Files', convert: 'Convert', tools: 'Tools' };
      sub.textContent = labels[getMobileSection()] || 'Home';
    } else {
      const tabLabel = (state.toolbarTab || 'editor').replace(/^\w/, c => c.toUpperCase());
      sub.textContent = tabLabel;
    }
  }

  const activeNav = isHome ? getMobileSection() : '';
  document.querySelectorAll('#mobile-bottom-nav .mobile-nav-item').forEach(btn => {
    const active = btn.dataset.mobileNav === activeNav;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

function syncViewVisibility() {
  const isHome = state.activeView === 'home';
  $('home-view')?.classList.toggle('hidden', !isHome);
  $('ribbon')?.classList.toggle('hidden', isHome);
  $('workspace-main')?.classList.toggle('hidden', isHome);
  $('btn-home')?.classList.toggle('active', isHome);
  document.querySelectorAll('#tabbar .tab').forEach(t => {
    t.classList.toggle('active', !isHome && t.dataset.tab === state.toolbarTab);
  });
  setMobileNavOpen(false);
  if (isHome) renderHome();
  syncMobileNavChrome();
  navTabIndicator?.refresh();
  rightSideTabIndicator?.refresh();
  leftSideTabIndicator?.refresh();
}

function renderDocTabs() {
  const bar = $('doc-tabs');
  if (!bar) return;
  bar.innerHTML = '';
  bar.classList.toggle('hidden', state.docs.length === 0);
  if (!state.docs.length) return;

  bar.appendChild(el('button', {
    class: `doc-tab ${state.activeView === 'home' ? 'active' : ''}`,
    title: 'All Tools Homepage',
    onclick: () => A.showHome()
  }, [el('span', { class: 'doc-tab-title', text: '⌂ All Tools' })]));

  for (const doc of state.docs) {
    const active = state.activeView === 'workspace' && doc.id === state.activeDocId;
    const tab = el('div', {
      class: `doc-tab ${active ? 'active' : ''}`,
      title: doc.fileName,
      onclick: () => A.switchDocTab(doc.id)
    }, [
      el('span', { class: 'doc-tab-title', text: `${doc.fileName}${doc.isDirty ? ' •' : ''}` }),
      el('button', {
        class: 'doc-tab-close',
        title: 'Close document',
        text: '×',
        onclick: e => { e.stopPropagation(); A.closeDocTab(doc.id); }
      })
    ]);
    bar.appendChild(tab);
  }
}

function bindPdfDropZone(target) {
  if (!target) return;
  target.addEventListener('dragover', e => { e.preventDefault(); target.style.outline = '2px dashed var(--accent)'; });
  target.addEventListener('dragleave', () => { target.style.outline = ''; });
  target.addEventListener('drop', async e => {
    e.preventDefault();
    target.style.outline = '';
    await A.openFiles(e.dataTransfer.files);
  });
}

function wireFileInput() {
  const input = $('file-input');
  const pick = () => input.click();
  $('btn-open').addEventListener('click', pick);
  $('pages-container').addEventListener('click', e => {
    if (e.target.id === 'btn-open-empty') pick();
    if (e.target.id === 'btn-new-empty') A.newBlankPdfDialog();
  });
  input.addEventListener('change', async () => {
    await A.openFiles(input.files);
    input.value = '';
  });

  bindPdfDropZone($('viewer-scroll'));
  bindPdfDropZone($('home-view'));
}

function wireViewerControls() {
  $('btn-mobile-menu')?.addEventListener('click', () => {
    const isOpen = $('topbar-nav')?.classList.contains('open');
    setMobileNavOpen(!isOpen);
  });
  $('drawer-backdrop')?.addEventListener('pointerdown', closeMobileOverlays);

  $('btn-home')?.addEventListener('click', () => {
    closeMobileOverlays();
    setMobileSection('home');
    A.showHome();
  });
  $('brand-home')?.addEventListener('click', () => {
    closeMobileOverlays();
    setMobileSection('home');
    A.showHome();
  });
  $('brand-home')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      closeMobileOverlays();
      setMobileSection('home');
      A.showHome();
    }
  });
  $('btn-recent-files')?.addEventListener('click', () => {
    closeMobileOverlays();
    A.openFileHistoryDialog('all');
  });
  $('btn-mobile-search')?.addEventListener('click', () => {
    closeMobileOverlays();
    if (state.activeView === 'workspace') {
      document.querySelector('.side-tab[data-side="search"]')?.click();
      setTimeout(() => $('search-input')?.focus(), 60);
      return;
    }
    if (getMobileSection() !== 'home' && getMobileSection() !== 'tools') {
      setMobileSection('tools');
      syncMobileNavChrome();
    }
    setTimeout(() => {
      const inp = $('mobile-home-search');
      inp?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      inp?.focus();
    }, 60);
  });
  $('mobile-bottom-nav')?.addEventListener('click', e => {
    const btn = e.target.closest('.mobile-nav-item');
    if (!btn) return;
    const section = btn.dataset.mobileNav || 'home';
    closeMobileOverlays();
    setMobileSection(section);
    if (state.activeView !== 'home') {
      A.showHome();
    } else {
      syncMobileNavChrome();
    }
  });
  $('tabbar')?.addEventListener('click', e => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    if (state.activeView !== 'workspace') A.showWorkspace();
    setMobileNavOpen(false);
    syncMobileNavChrome();
  });

  $('btn-save').addEventListener('click', () => A.saveDocument());
  $('btn-prev').addEventListener('click', () => scrollToPage(Math.max(1, state.currentPage - 1)));
  $('btn-next').addEventListener('click', () => scrollToPage(Math.min(state.numPages || 1, state.currentPage + 1)));
  $('page-number').addEventListener('change', e => {
    const n = Math.max(1, Math.min(state.numPages || 1, Number(e.target.value) || 1));
    scrollToPage(n);
  });
  $('btn-zoom-in').addEventListener('click', () => A.zoomBy(1.2));
  $('btn-zoom-out').addEventListener('click', () => A.zoomBy(1 / 1.2));
  $('zoom-select').addEventListener('change', e => A.setZoom(
    e.target.selectedOptions[0].value === 'fit-width' || e.target.selectedOptions[0].value === 'fit-page'
      ? e.target.value : Number(e.target.value)
  ));
  $('btn-undo').addEventListener('click', A.undoAction);
  $('btn-redo').addEventListener('click', A.redoAction);
  $('btn-view-mode')?.addEventListener('click', A.toggleViewMode);
  $('btn-print')?.addEventListener('click', A.printDocument);
  $('btn-theme')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = state.theme;
    $('btn-theme').textContent = state.theme === 'dark' ? '☀' : '🌙';
  });

  $('btn-toggle-left')?.addEventListener('click', () => {
    const collapsed = !$('left-sidebar')?.classList.contains('collapsed');
    setSidebarCollapsed('left', collapsed);
  });
  $('btn-toggle-right')?.addEventListener('click', () => {
    const collapsed = !$('right-sidebar')?.classList.contains('collapsed');
    setSidebarCollapsed('right', collapsed);
  });
  $('btn-close-left')?.addEventListener('click', () => setSidebarCollapsed('left', true));
  $('btn-close-right')?.addEventListener('click', () => setSidebarCollapsed('right', true));

  const scroll = $('viewer-scroll');
  scroll.addEventListener('scroll', updateCurrentPageFromScroll);
  scroll.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      A.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    }
  }, { passive: false });

  window.addEventListener('resize', () => {
    const mobileNow = isMobileViewport();
    if (mobileNow !== wasMobileViewport) {
      wasMobileViewport = mobileNow;
      if (mobileNow) {
        closeMobileOverlays();
      } else {
        setMobileNavOpen(false);
        setSidebarCollapsed('left', false, false);
        setSidebarCollapsed('right', false, false);
        syncDrawerBackdrop();
      }
      if (state.activeView === 'home') renderHome();
      syncMobileNavChrome();
    }
    clearTimeout(window.__resizeTimer);
    window.__resizeTimer = setTimeout(() => {
      if (state.activeView === 'workspace' && state.pdfjsDoc) {
        renderDocument({ preserveScroll: true });
      }
    }, 180);
  });
}

function wirePanels() {
  document.querySelectorAll('.side-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const side = btn.dataset.side;
      const parent = btn.closest('.sidebar');
      const sideKey = parent?.classList.contains('left') ? 'left' : 'right';
      setSidebarCollapsed(sideKey, false);
      parent.querySelectorAll('.side-tab').forEach(b => b.classList.toggle('active', b === btn));
      parent.querySelectorAll('.side-content').forEach(p => p.classList.add('hidden'));
      const target = $(`${side}-panel`);
      target?.classList.remove('hidden');
      if (side === 'inspector') renderInspector();
      if (side === 'outline') renderOutline();
      if (side === 'comments') renderComments();
      if (side === 'properties') renderProperties();
      if (side === 'fields') renderFields();
      rightSideTabIndicator?.refresh();
      leftSideTabIndicator?.refresh();
    });
  });

  $('thumbnails-panel')?.addEventListener('click', e => {
    if (isMobileViewport() && e.target.closest('.thumb-item') && !e.target.closest('.thumb-btn')) {
      setSidebarCollapsed('left', true);
    }
  });
  $('outline-panel')?.addEventListener('click', e => {
    if (isMobileViewport() && e.target.closest('.outline-item')) {
      setSidebarCollapsed('left', true);
    }
  });
  $('search-results')?.addEventListener('click', e => {
    if (isMobileViewport() && e.target.closest('.result-item')) {
      setSidebarCollapsed('right', true);
    }
  });

  $('btn-search').addEventListener('click', () => {
    const q = $('search-input').value.trim();
    if (!q) return toast('Enter text to search');
    A.search(q);
  });
  $('search-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      if (state.searchResults.length && state.searchQuery === $('search-input').value.trim()) {
        A.stepSearchResult(e.shiftKey ? -1 : 1);
      } else {
        $('btn-search').click();
      }
    }
  });
  $('btn-search-prev')?.addEventListener('click', () => A.stepSearchResult(-1));
  $('btn-search-next')?.addEventListener('click', () => A.stepSearchResult(1));
}

function wireEvents() {
  on('status', message => { $('status-message').textContent = message || ''; });
  on('view', () => {
    syncViewVisibility();
    renderDocTabs();
  });
  on('ribbon-refresh', () => { refreshRibbon(); syncMobileNavChrome(); navTabIndicator?.refresh(); });
  on('mobile-section-request', section => {
    setMobileSection(section);
    syncMobileNavChrome();
  });
  on('docs-changed', () => {
    renderDocTabs();
    if (state.activeView === 'home') renderHome();
    syncMobileNavChrome();
  });
  on('history-changed', () => {
    if (state.activeView === 'home') renderHome();
  });
  on('tool-request', tool => {
    setTool(tool);
    refreshRibbon();
    refreshOverlays();
    renderInspector();
  });
  on('tool', () => {
    refreshRibbon();
    refreshOverlays();
    renderInspector();
  });
  on('selection', () => {
    renderInspector();
    renderComments();
  });
  on('view-mode', () => refreshRibbon());
  on('annotations', () => {
    refreshOverlays();
    renderComments();
    renderInspector();
    set({ isDirty: true }, 'dirty');
  });
  on('dirty', () => {
    $('btn-save').disabled = !state.pdfLibDoc;
    $('btn-save').textContent = state.isDirty ? 'Save •' : 'Save';
    renderDocTabs();
  });
  on('search', () => renderSearchResults());
  on('page', () => {
    $('page-number').value = String(state.currentPage || 1);
    document.querySelectorAll('.thumb-item').forEach((item, i) => {
      item.classList.toggle('active', i + 1 === state.currentPage);
    });
    renderInspector();
  });
  on('change', patch => {
    if ('numPages' in patch) $('page-count').textContent = String(state.numPages || 0);
    if ('currentPage' in patch) $('page-number').value = String(state.currentPage || 1);
    $('btn-save').disabled = !state.pdfLibDoc;
    $('btn-save').textContent = state.isDirty ? 'Save •' : 'Save';
    syncMobileNavChrome();
    renderInspector();
    if ('isDirty' in patch || 'pdfLibDoc' in patch) renderDocTabs();
    if ('zoom' in patch && $('zoom-select')) {
      const value = typeof state.zoom === 'number' ? String(state.zoom) : state.zoom;
      const opt = [...$('zoom-select').options].find(o => o.value === value);
      $('zoom-select').value = opt ? value : 'fit-width';
    }
  });
  on('annotations-restored', () => {
    refreshOverlays();
    renderComments();
    renderInspector();
  });
  on('tool-color', () => {
    refreshOverlays();
    renderInspector();
  });
}

function wireKeyboard() {
  window.addEventListener('keydown', e => {
    const typing = /input|textarea|select/i.test(document.activeElement?.tagName || '');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); $('file-input').click(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); A.saveDocument(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); A.printDocument(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      closeMobileOverlays();
      if (state.activeView !== 'home') A.showHome();
      if (isMobileViewport() && getMobileSection() !== 'home' && getMobileSection() !== 'tools') {
        setMobileSection('home');
        syncMobileNavChrome();
      }
      setTimeout(() => {
        const target = $('home-tool-search') || $('mobile-home-search');
        target?.focus();
        target?.select?.();
      }, 40);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      if (state.activeView !== 'workspace') A.showWorkspace();
      document.querySelector('[data-side="search"]')?.click();
      $('search-input').focus();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? A.redoAction() : A.undoAction();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      A.redoAction();
    }
    if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      deleteSelectedAnnotation();
    }
    if (!typing && e.key === 'ArrowRight') scrollToPage(Math.min(state.numPages || 1, state.currentPage + 1));
    if (!typing && e.key === 'ArrowLeft') scrollToPage(Math.max(1, state.currentPage - 1));
    if (!typing && e.key === 'Escape') {
      closeMobileOverlays();
      hideContextMenu();
      state.selection = null;
      setTool('select');
      refreshRibbon();
      refreshOverlays();
    }
  });
}

async function boot() {
  document.documentElement.dataset.theme = state.theme;
  if (isMobileViewport()) {
    closeMobileOverlays();
  }
  wireFileInput();
  wireViewerControls();
  wirePanels();
  wireEvents();
  wireKeyboard();
  initRibbon();
  navTabIndicator = GlassTabNavigation($('tabbar'), { activeSelector: '.tab.active' });
  leftSideTabIndicator = GlassTabNavigation($('left-sidebar')?.querySelector('.side-tabs'), { activeSelector: '.side-tab.active' });
  rightSideTabIndicator = GlassTabNavigation($('right-sidebar')?.querySelector('.side-tabs'), { activeSelector: '.side-tab.active' });
  renderDocTabs();
  syncViewVisibility();
  renderInspector();
  await initFileHistory();
  await renderDocument();
  setStatus('Ready — open a PDF to begin');
}

boot();
