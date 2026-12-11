// Categorized PRO PDF Homepage with Liquid Glass components, Quick Access, Ctrl+K Search, and Recent Documents.
import { state, Tool, setTool, emitEvent } from '../core/state.js';
import * as A from '../actions.js';
import {
  getFileHistory, getFileHistoryCounts, removeFileHistoryEntry, formatHistoryTime
} from '../core/fileHistory.js';
import { el, toast } from './dom.js';
import { GlassPanel, GlassCard, GlassSearch, GlassButton, GlassTabNavigation } from './glass.js';

let activeCategory = 'all';
let searchTerm = '';
let mobileSection = 'home'; // 'home' | 'files' | 'convert' | 'tools'
let recentFilter = 'all';   // 'all' | 'accessed' | 'modified'
const sessionOpenedAt = new Map();

export function getMobileSection() {
  return mobileSection;
}

export function setMobileSection(section) {
  mobileSection = section || 'home';
  if (state.activeView === 'home') renderHome();
}

function recordOpenedTimes() {
  const activeIds = new Set();
  for (const doc of state.docs) {
    activeIds.add(doc.id);
    if (!sessionOpenedAt.has(doc.id)) {
      sessionOpenedAt.set(doc.id, Date.now());
    }
  }
  for (const id of sessionOpenedAt.keys()) {
    if (!activeIds.has(id)) sessionOpenedAt.delete(id);
  }
}

function formatOpenedTime(ts) {
  if (!ts) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Opened just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Opened ${diffMin}m ago`;
  const d = new Date(ts);
  return `Opened ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function pickPdfAndRun(fn) {
  if (state.pdfLibDoc) {
    A.showWorkspace();
    fn();
    return;
  }
  const input = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
  input.addEventListener('change', async () => {
    const files = input.files;
    input.remove();
    if (!files?.length) return;
    await A.openFiles(files);
    if (state.pdfLibDoc) {
      A.showWorkspace();
      fn();
    }
  });
  document.body.appendChild(input);
  input.click();
}

function openWithTabAndTool(tab, tool, notice) {
  pickPdfAndRun(() => {
    A.activateRibbonTab(tab);
    if (tool) {
      setTool(tool);
      emitEvent('tool-request', tool);
    }
    if (notice) toast(notice);
  });
}

function openWithSidePanel(tab, side) {
  pickPdfAndRun(() => {
    A.activateRibbonTab(tab);
    document.querySelector(`.side-tab[data-side="${side}"]`)?.click();
  });
}

export const TOOL_CATEGORIES = [
  {
    id: 'create',
    title: 'Create & Open',
    subtitle: 'Start from PDFs, Word files, blank documents, or images',
    accent: '#C8B96B',
    tools: [
      {
        icon: '📂',
        name: 'Open PDF',
        desc: 'Open one or more PDF files, including password-protected documents.',
        keywords: 'upload import browse file document',
        run: () => document.getElementById('file-input')?.click()
      },
      {
        icon: '📄',
        name: 'Create Blank PDF',
        desc: 'Create a fresh Letter, A4, or Legal PDF with any page count.',
        keywords: 'new empty document blank page',
        run: () => A.newBlankPdfDialog()
      },
      {
        icon: '📘',
        name: 'Word to PDF',
        desc: 'Convert Microsoft Word (.docx) files into PDF documents locally.',
        keywords: 'docx doc convert word document',
        run: () => A.wordToPdfDialog()
      },
      {
        icon: '🖼',
        name: 'Image to PDF',
        desc: 'Convert PNG, JPG, WebP, GIF, BMP, or SVG images into a PDF.',
        keywords: 'photo jpg png webp scan convert',
        run: () => A.imageToPdfDialog()
      },
      {
        icon: '🧩',
        name: 'Merge PDFs',
        desc: 'Append additional PDF documents into one combined file.',
        keywords: 'combine join append merge documents',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.mergeDialog(); })
      },
      {
        icon: '🕒',
        name: 'Recent & Modified Files',
        desc: 'View, filter, reopen, or download recently accessed and modified files.',
        keywords: 'history recent accessed modified edited saved files',
        run: () => A.openFileHistoryDialog('all')
      }
    ]
  },
  {
    id: 'view',
    title: 'View & Navigate',
    subtitle: 'Read, search, select text, and inspect document structure',
    accent: '#D8C98A',
    tools: [
      {
        icon: '🔍',
        name: 'Search & Find',
        desc: 'Search full PDF text with match counter and jump-to-result.',
        keywords: 'find keyword query search text',
        run: () => openWithSidePanel('home', 'search')
      },
      {
        icon: '📑',
        name: 'Bookmarks & Outline',
        desc: 'Navigate table-of-contents bookmarks and clickable PDF links.',
        keywords: 'toc table of contents outline bookmarks',
        run: () => openWithSidePanel('home', 'outline')
      },
      {
        icon: '🔤',
        name: 'Select & Copy Text',
        desc: 'Select PDF text directly to copy or mark up.',
        keywords: 'copy highlight cursor select text',
        run: () => openWithTabAndTool('home', Tool.SELECT, 'Select tool active')
      },
      {
        icon: '✋',
        name: 'Hand / Pan Tool',
        desc: 'Drag smoothly across pages in continuous or single-page view.',
        keywords: 'pan scroll move drag hand',
        run: () => openWithTabAndTool('home', Tool.HAND, 'Hand tool active — drag to pan')
      },
      {
        icon: '▤',
        name: 'Single / Continuous View',
        desc: 'Switch between scrolling all pages or viewing one page at a time.',
        keywords: 'layout single continuous scroll mode',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('home'); A.toggleViewMode(); })
      },
      {
        icon: '⎙',
        name: 'Print PDF',
        desc: 'Print clean full-resolution pages without workspace chrome.',
        keywords: 'printer paper print document',
        run: () => pickPdfAndRun(() => A.printDocument())
      }
    ]
  },
  {
    id: 'comment',
    title: 'Comment & Markup',
    subtitle: 'Annotate, draw, and review with reversible layers',
    accent: '#B8B5A8',
    tools: [
      {
        icon: '🖍',
        name: 'Highlight',
        desc: 'Drag across text or select passages to highlight cleanly.',
        keywords: 'marker color highlight markup',
        run: () => openWithTabAndTool('comment', Tool.HIGHLIGHT, 'Highlight tool active')
      },
      {
        icon: 'U̲',
        name: 'Underline & Strikeout',
        desc: 'Add crisp underlines or strikethroughs in any color or width.',
        keywords: 'underline strikethrough strikeout markup',
        run: () => openWithTabAndTool('comment', Tool.UNDERLINE, 'Underline tool active')
      },
      {
        icon: '✏',
        name: 'Freehand Draw',
        desc: 'Sketch ink strokes, straight lines, rectangles, and ellipses.',
        keywords: 'draw pen ink sketch shapes',
        run: () => openWithTabAndTool('comment', Tool.INK, 'Draw tool active')
      },
      {
        icon: '💬',
        name: 'Sticky Notes',
        desc: 'Attach comment pins and manage annotations in the Comments panel.',
        keywords: 'note comment feedback pin',
        run: () => openWithTabAndTool('comment', Tool.NOTE, 'Click on a page to place a sticky note')
      },
      {
        icon: 'T',
        name: 'Free Text',
        desc: 'Place editable text boxes with custom font size and color.',
        keywords: 'type textbox text annotation',
        run: () => openWithTabAndTool('comment', Tool.TEXT, 'Click on a page to place text')
      },
      {
        icon: '🏷',
        name: 'Stamps',
        desc: 'Apply APPROVED, CONFIDENTIAL, DRAFT, REVIEWED, or custom stamps.',
        keywords: 'stamp seal approved draft confidential',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('comment'); A.stampDialog(); })
      }
    ]
  },
  {
    id: 'edit',
    title: 'Edit & Enhance',
    subtitle: 'Modify page appearance, media, watermarks, OCR, and metadata',
    accent: '#9C9674',
    tools: [
      {
        icon: '💧',
        name: 'Watermark',
        desc: 'Add positioned text watermarks with 3×3 grid, angle, and preview.',
        keywords: 'watermark confidential overlay background',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.watermarkDialog(); })
      },
      {
        icon: '▥',
        name: 'Header & Footer',
        desc: 'Insert custom headers, footers, and page numbering on pages.',
        keywords: 'header footer margin running head',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.headerFooterDialog(); })
      },
      {
        icon: '✂',
        name: 'Crop Pages',
        desc: 'Trim Left, Right, Top, and Bottom margins across page ranges.',
        keywords: 'crop trim margins resize page',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.cropDialog(); })
      },
      {
        icon: '🖼',
        name: 'Add Image',
        desc: 'Place PNG, JPG, WebP, GIF, or SVG graphics and resize freely.',
        keywords: 'insert picture logo image graphic',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.addImageDialog(); })
      },
      {
        icon: '🔤',
        name: 'Image Text Editor (OCR)',
        desc: 'Detect, edit, or erase text inside images & scanned PDFs.',
        keywords: 'ocr scan recognize image text editor',
        run: () => A.imageTextEditorDialog()
      },
      {
        icon: 'ℹ',
        name: 'Document Properties',
        desc: 'Inspect file info and edit PDF Title, Author, Subject, and Keywords.',
        keywords: 'metadata title author info properties',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.editPropertiesDialog(); })
      },
      {
        icon: '✓',
        name: 'Apply Annotations',
        desc: 'Permanently bake pending markups, text, and signatures into the PDF.',
        keywords: 'bake commit flatten save annotations',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.commitAnnotations(); })
      }
    ]
  },
  {
    id: 'organize',
    title: 'Pages & Organize',
    subtitle: 'Restructure, number, rotate, extract, and split PDF pages',
    accent: '#777653',
    tools: [
      {
        icon: '#️⃣',
        name: 'Add Page Numbers',
        desc: 'Number pages in 6 positions with custom start number and format.',
        keywords: 'numbering pagination pages footer',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('page'); A.pageNumbersDialog(); })
      },
      {
        icon: '↻',
        name: 'Rotate Pages',
        desc: 'Rotate the current page 90° clockwise or counterclockwise.',
        keywords: 'rotate orientation landscape portrait',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('page'); A.rotateSelected(90); })
      },
      {
        icon: '➕',
        name: 'Insert & Duplicate',
        desc: 'Insert blank pages or duplicate existing pages anywhere.',
        keywords: 'add blank duplicate copy page',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('page'); A.insertBlankDialog(); })
      },
      {
        icon: '↕',
        name: 'Move / Reorder Page',
        desc: 'Move any page to a new position in the document.',
        keywords: 'reorder sort move rearrange pages',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.reorderPagesDialog(); })
      },
      {
        icon: '🗑',
        name: 'Delete Pages',
        desc: 'Remove individual pages or page ranges safely with Undo.',
        keywords: 'remove delete drop pages',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.deletePagesDialog(); })
      },
      {
        icon: '📤',
        name: 'Extract Pages',
        desc: 'Export a page range as a standalone PDF and open it in a tab.',
        keywords: 'extract subset save pages',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.extractPagesDialog(); })
      },
      {
        icon: '🗂',
        name: 'Split PDF',
        desc: 'Split one PDF into multiple files using semicolon page groups.',
        keywords: 'split separate divide pdf',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.splitDialog(); })
      }
    ]
  },
  {
    id: 'forms',
    title: 'Forms & Sign',
    subtitle: 'Sign documents and fill or flatten interactive AcroForms',
    accent: '#C8B96B',
    tools: [
      {
        icon: '✍',
        name: 'Create Signature',
        desc: 'Draw with a pen, type in script/serif, or upload a signature image.',
        keywords: 'sign signature esign draw initials',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.createSignatureDialog(); })
      },
      {
        icon: '📝',
        name: 'Fill Form Fields',
        desc: 'Fill text fields, checkboxes, and dropdowns with live updates.',
        keywords: 'acroform form fill inputs checkbox',
        run: () => openWithSidePanel('forms', 'fields')
      },
      {
        icon: '↺',
        name: 'Reset Form',
        desc: 'Clear all entered values across every form field in the document.',
        keywords: 'clear reset form fields',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.resetFormDialog(); })
      },
      {
        icon: '🔒',
        name: 'Flatten Form',
        desc: 'Lock interactive form values permanently into static PDF content.',
        keywords: 'flatten lock readonly form',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.flattenFormAction(); })
      }
    ]
  },
  {
    id: 'convert',
    title: 'Convert & Export',
    subtitle: 'Convert Word, images, text, and high-resolution PDF pages',
    accent: '#D8C98A',
    tools: [
      {
        icon: '📘',
        name: 'PDF to Word (.docx)',
        desc: 'Convert PDF pages into editable Microsoft Word (.docx) files.',
        keywords: 'pdf to word docx export convert',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('convert'); A.pdfToWordDialog(); })
      },
      {
        icon: '📝',
        name: 'Word to PDF (.docx)',
        desc: 'Convert .docx documents into PDFs with tables and styling.',
        keywords: 'word to pdf docx import convert',
        run: () => A.wordToPdfDialog()
      },
      {
        icon: '🖼',
        name: 'PDF to Image',
        desc: 'Convert PDF pages into PNG, JPG, or WebP images or download as ZIP.',
        keywords: 'pdf to image png jpg webp zip export',
        run: () => A.pdfToImageDialog()
      },
      {
        icon: '📃',
        name: 'Export Text (.txt)',
        desc: 'Extract readable text from every page into a plain-text file.',
        keywords: 'txt text extract copy export',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('convert'); A.exportText(); })
      },
      {
        icon: '💾',
        name: 'Save PDF',
        desc: 'Download the edited PDF while keeping annotations editable.',
        keywords: 'download export save file',
        run: () => pickPdfAndRun(() => A.saveDocument())
      },
      {
        icon: '📥',
        name: 'Save As PDF',
        desc: 'Save with a custom file name and choose whether to bake annotations.',
        keywords: 'save as copy export flatten',
        run: () => pickPdfAndRun(() => A.saveAsDialog())
      }
    ]
  }
];

const QUICK_ACCESS_ITEMS = [
  {
    icon: '📂',
    title: 'Open PDF',
    desc: 'Load local file',
    accent: '#C8B96B',
    run: () => document.getElementById('file-input')?.click()
  },
  {
    icon: '🧩',
    title: 'Merge PDFs',
    desc: 'Combine documents',
    accent: '#9C9674',
    run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.mergeDialog(); })
  },
  {
    icon: '📘',
    title: 'PDF to Word',
    desc: 'Editable .docx',
    accent: '#D8C98A',
    run: () => pickPdfAndRun(() => { A.activateRibbonTab('convert'); A.pdfToWordDialog(); })
  },
  {
    icon: '🖼',
    title: 'PDF to Image',
    desc: 'PNG, JPG & WebP',
    accent: '#C8B96B',
    run: () => A.pdfToImageDialog()
  },
  {
    icon: '✍',
    title: 'Sign PDF',
    desc: 'Draw or type sign',
    accent: '#D8C98A',
    run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.createSignatureDialog(); })
  },
  {
    icon: '🗂',
    title: 'Organize Pages',
    desc: 'Split & reorder',
    accent: '#777653',
    run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.splitDialog(); })
  }
];

const SHORT_CAT_LABELS = {
  create: 'Create',
  view: 'View',
  comment: 'Comment',
  edit: 'Edit',
  organize: 'Organize',
  forms: 'Sign',
  convert: 'Convert'
};

function renderRecentDocsRows({ limit = null, filter = recentFilter } = {}) {
  const historyItems = getFileHistory({ filter });
  const items = limit ? historyItems.slice(0, limit) : historyItems;
  if (!items.length) return null;

  return el('div', { class: 'lg-recent-list' }, items.map(item => {
    const isMod = item.category === 'modified';
    const isActiveOpen = state.docs.some(d => d.fileName.toLowerCase() === item.fileName.toLowerCase());
    const pagesText = item.numPages ? `${item.numPages} page${item.numPages === 1 ? '' : 's'} · ` : '';
    const sizeText = item.fileSize ? `${Math.max(1, Math.round(item.fileSize / 1024))} KB · ` : '';
    const metaText = `${item.actionLabel} · ${pagesText}${sizeText}${formatHistoryTime(item.updatedAt)}`;
    return el('div', {
      class: `lg-doc-row ${isActiveOpen && item.fileType === 'pdf' ? 'active' : ''}`
    }, [
      el('div', { class: 'lg-doc-badge', text: (item.fileType || 'pdf').toUpperCase() }),
      el('div', { class: 'lg-doc-meta' }, [
        el('div', { class: 'lg-history-title-row' }, [
          el('strong', { text: item.fileName }),
          el('span', {
            class: `lg-activity-pill ${isMod ? 'modified' : 'accessed'}`,
            text: isMod ? 'Modified' : 'Accessed'
          })
        ]),
        el('span', { text: metaText })
      ]),
      el('div', { class: 'lg-doc-actions' }, [
        item.fileType === 'pdf'
          ? GlassButton({
            label: 'Open',
            size: 'sm',
            variant: isActiveOpen ? 'primary' : 'default',
            onClick: () => A.openHistoryEntry(item.id)
          })
          : GlassButton({
            label: 'Download',
            size: 'sm',
            disabled: !item.hasBytes,
            onClick: () => A.downloadHistoryEntry(item.id)
          }),
        el('button', {
          type: 'button',
          class: 'icon-btn lg-doc-remove',
          title: `Remove ${item.fileName} from history`,
          'aria-label': `Remove ${item.fileName} from history`,
          text: '✕',
          onclick: () => removeFileHistoryEntry(item.id)
        })
      ])
    ]);
  }));
}

function renderMobileDocsList({ limit = null, filter = recentFilter, emptyMessage = 'No recently accessed or modified files yet.' } = {}) {
  const historyItems = getFileHistory({ filter });
  const items = limit ? historyItems.slice(0, limit) : historyItems;
  if (!items.length) {
    return el('div', { class: 'mobile-docs-empty' }, [
      el('p', { class: 'modal-note', text: emptyMessage }),
      el('div', { class: 'mobile-docs-empty-actions' }, [
        GlassButton({ label: 'Open PDF', size: 'sm', variant: 'primary', onClick: () => document.getElementById('file-input')?.click() }),
        GlassButton({ label: 'Create Blank PDF', size: 'sm', onClick: () => A.newBlankPdfDialog() })
      ])
    ]);
  }
  return el('div', { class: 'mobile-docs-list' }, items.map(item => {
    const isMod = item.category === 'modified';
    const pagesText = item.numPages ? `${item.numPages} page${item.numPages === 1 ? '' : 's'} · ` : '';
    const sizeText = item.fileSize ? `${Math.max(1, Math.round(item.fileSize / 1024))} KB` : '';
    return el('div', {
      class: `mobile-doc-card ${isMod ? 'is-modified' : ''}`,
      role: 'button',
      tabindex: '0',
      onclick: () => A.openHistoryEntry(item.id),
      onkeydown: e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          A.openHistoryEntry(item.id);
        }
      }
    }, [
      el('div', { class: 'mobile-doc-thumb', text: (item.fileType || 'pdf').toUpperCase() }),
      el('div', { class: 'mobile-doc-info' }, [
        el('div', { class: 'lg-history-title-row' }, [
          el('strong', { text: item.fileName }),
          el('span', { class: `lg-activity-pill ${isMod ? 'modified' : 'accessed'}`, text: isMod ? 'Modified' : 'Accessed' })
        ]),
        el('div', { class: 'mobile-doc-meta', text: `${pagesText}${sizeText}` }),
        el('div', {
          class: 'mobile-doc-status',
          text: `${item.actionLabel} · ${formatHistoryTime(item.updatedAt)}`
        })
      ]),
      el('button', {
        type: 'button',
        class: 'icon-btn mobile-doc-close',
        title: `Remove ${item.fileName}`,
        'aria-label': `Remove ${item.fileName}`,
        text: '×',
        onclick: e => { e.stopPropagation(); removeFileHistoryEntry(item.id); }
      })
    ]);
  }));
}

function handleSearchKeyNav(e, containerEl) {
  const cards = [...(containerEl?.querySelectorAll('.tool-card') || [])];
  if (!cards.length) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    cards[0].focus();
  } else if (e.key === 'Enter' && searchTerm.trim()) {
    e.preventDefault();
    cards[0].click();
  }
}

function wireGridArrowKeys(hostEl, searchInput) {
  hostEl?.addEventListener('keydown', e => {
    const card = e.target.closest('.tool-card');
    if (!card) return;
    const cards = [...hostEl.querySelectorAll('.tool-card')];
    const idx = cards.indexOf(card);
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      cards[Math.min(cards.length - 1, idx + 1)]?.focus();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (idx === 0) searchInput?.focus();
      else cards[Math.max(0, idx - 1)]?.focus();
    }
  });
}

function renderMobileHome(container) {
  const shell = el('div', { class: 'mobile-shell' });

  const makeMobileSearch = (placeholder = 'Search tools, features, or OCR…') => {
    const ocrBtn = el('button', {
      type: 'button',
      class: 'icon-btn mobile-ocr-shortcut',
      title: 'Image Text Editor (OCR)',
      'aria-label': 'Open Image Text Editor OCR',
      text: '🔤',
      onclick: () => A.imageTextEditorDialog()
    });
    return GlassSearch({
      id: 'mobile-home-search',
      value: searchTerm,
      placeholder,
      shortcutHint: '',
      trailingAction: ocrBtn
    });
  };

  if (mobileSection === 'home') {
    shell.appendChild(el('div', { class: 'mobile-intro-line' }, [
      el('h1', { class: 'mobile-intro-title', text: 'Your documents, simplified.' }),
      el('p', { class: 'mobile-intro-sub', text: 'Create, edit, organize, and convert PDFs locally.' })
    ]));

    const search = makeMobileSearch();
    shell.appendChild(search.root);

    const quickGrid = el('section', { class: 'mobile-quick-grid', 'aria-label': 'Quick actions' }, [
      el('button', {
        type: 'button',
        class: 'mobile-quick-card featured',
        onclick: () => A.pdfToImageDialog()
      }, [
        el('div', { class: 'mobile-quick-top' }, [
          el('span', { class: 'mobile-quick-icon primary', text: '🖼' }),
          el('span', { class: 'mobile-quick-arrow', text: '→' })
        ]),
        el('strong', { text: 'PDF to Image' }),
        el('small', { text: 'PNG, JPG & WebP' })
      ]),
      el('button', {
        type: 'button',
        class: 'mobile-quick-card',
        onclick: () => A.imageToPdfDialog()
      }, [
        el('div', { class: 'mobile-quick-top' }, [
          el('span', { class: 'mobile-quick-icon', text: '📸' }),
          el('span', { class: 'mobile-quick-arrow', text: '→' })
        ]),
        el('strong', { text: 'Image to PDF' }),
        el('small', { text: 'Photos & scans' })
      ]),
      el('button', {
        type: 'button',
        class: 'mobile-quick-card',
        onclick: () => A.wordToPdfDialog()
      }, [
        el('div', { class: 'mobile-quick-top' }, [
          el('span', { class: 'mobile-quick-icon', text: '📘' }),
          el('span', { class: 'mobile-quick-arrow', text: '→' })
        ]),
        el('strong', { text: 'Word to PDF' }),
        el('small', { text: 'Instant .docx convert' })
      ]),
      el('button', {
        type: 'button',
        class: 'mobile-quick-card',
        onclick: () => A.imageTextEditorDialog()
      }, [
        el('div', { class: 'mobile-quick-top' }, [
          el('span', { class: 'mobile-quick-icon', text: 'Tt' }),
          el('span', { class: 'mobile-quick-badge', text: 'OCR' })
        ]),
        el('strong', { text: 'Edit Image Text' }),
        el('small', { text: 'Recognize & edit' })
      ])
    ]);
    shell.appendChild(quickGrid);

    const pills = el('div', { class: 'home-cat-pills mobile-pills', role: 'tablist', 'aria-label': 'Tool categories' }, [
      el('button', {
        type: 'button',
        class: `btn small ${activeCategory === 'all' ? 'accent' : ''}`,
        text: 'All',
        onclick: () => { activeCategory = 'all'; renderHome(); }
      }),
      ...TOOL_CATEGORIES.map(cat => el('button', {
        type: 'button',
        class: `btn small ${activeCategory === cat.id ? 'accent' : ''}`,
        text: SHORT_CAT_LABELS[cat.id] || cat.title,
        onclick: () => { activeCategory = cat.id; renderHome(); }
      }))
    ]);
    shell.appendChild(pills);

    const filteredHost = el('div', { class: 'mobile-filtered-tools' });
    const historyCounts = getFileHistoryCounts();
    const docsSection = el('section', { class: 'mobile-docs-section' }, [
      el('div', { class: 'mobile-section-head' }, [
        el('h2', { text: 'Recent & Modified' }),
        el('button', {
          type: 'button',
          class: 'mobile-see-all',
          text: historyCounts.total ? `See All (${historyCounts.total})` : 'Files',
          onclick: () => A.openFileHistoryDialog(recentFilter)
        })
      ]),
      renderMobileDocsList({ limit: 3, filter: 'all' })
    ]);

    const updateFiltered = () => {
      const q = searchTerm.trim();
      const showTools = activeCategory !== 'all' || q.length > 0;
      filteredHost.innerHTML = '';
      if (!showTools) {
        filteredHost.classList.add('hidden');
        docsSection.classList.remove('hidden');
        return;
      }
      docsSection.classList.add('hidden');
      filteredHost.classList.remove('hidden');
      renderSectionsGrid(filteredHost, { compact: true, showCategoryOnCards: Boolean(q) });
    };

    search.input.addEventListener('input', () => {
      searchTerm = search.input.value;
      updateFiltered();
    });
    search.input.addEventListener('keydown', e => handleSearchKeyNav(e, filteredHost));
    wireGridArrowKeys(filteredHost, search.input);

    shell.append(docsSection, filteredHost);
    if (activeCategory === 'all' && !searchTerm.trim()) {
      shell.appendChild(GlassButton({
        label: 'Browse All 7 Tool Categories →',
        onClick: () => emitEvent('mobile-section-request', 'tools'),
        attrs: { class: 'btn mobile-all-tools-btn' }
      }));
    }
    updateFiltered();
    container.appendChild(shell);
    return;
  }

  if (mobileSection === 'files') {
    const counts = getFileHistoryCounts();
    const filterPills = el('div', { class: 'home-cat-pills mobile-pills', role: 'tablist', 'aria-label': 'Filter recent and modified files' }, [
      ['all', `All (${counts.total})`],
      ['accessed', `Accessed (${counts.accessed})`],
      ['modified', `Modified (${counts.modified})`]
    ].map(([key, label]) => el('button', {
      type: 'button',
      role: 'tab',
      class: `btn small ${recentFilter === key ? 'accent' : ''}`,
      text: label,
      onclick: () => { recentFilter = key; renderHome(); }
    })));

    shell.appendChild(el('section', { class: 'mobile-docs-section' }, [
      el('div', { class: 'mobile-section-head' }, [
        el('h2', { text: 'Recent & Modified Files' }),
        el('div', { style: { display: 'flex', gap: '6px' } }, [
          GlassButton({
            label: 'Manage',
            size: 'sm',
            onClick: () => A.openFileHistoryDialog(recentFilter)
          }),
          GlassButton({
            label: '+ Open',
            size: 'sm',
            variant: 'primary',
            onClick: () => document.getElementById('file-input')?.click()
          })
        ])
      ]),
      filterPills,
      renderMobileDocsList({
        filter: recentFilter,
        emptyMessage: recentFilter === 'modified'
          ? 'No modified, saved, or converted files yet.'
          : 'No recently accessed or modified files yet.'
      })
    ]));

    const fileOps = [
      ...TOOL_CATEGORIES[0].tools,
      TOOL_CATEGORIES[4].tools[6],
      TOOL_CATEGORIES[6].tools[4],
      TOOL_CATEGORIES[6].tools[5]
    ].filter(Boolean);

    shell.appendChild(GlassPanel({
      className: 'home-section mobile-compact-section',
      children: [
        el('div', { class: 'home-section-head' }, [
          el('h2', { text: 'File Actions' }),
          el('span', { class: 'home-badge', text: `${fileOps.length} tools` })
        ]),
        el('div', { class: 'home-grid compact-2col' }, fileOps.map(t => GlassCard({
          icon: t.icon, title: t.name, description: t.desc, accent: '#C8B96B', compact: true, onClick: () => t.run()
        })))
      ]
    }));
    container.appendChild(shell);
    return;
  }

  if (mobileSection === 'convert') {
    const convertCat = TOOL_CATEGORIES.find(c => c.id === 'convert');
    const ocrTool = TOOL_CATEGORIES.find(c => c.id === 'edit')?.tools.find(t => t.name.includes('OCR'));
    const imgToPdf = TOOL_CATEGORIES[0].tools.find(t => t.name === 'Image to PDF');
    const convertTools = [
      ...(convertCat?.tools.slice(0, 4) || []),
      imgToPdf,
      ocrTool
    ].filter(Boolean);

    shell.appendChild(GlassPanel({
      className: 'home-section mobile-compact-section',
      children: [
        el('div', { class: 'home-section-head' }, [
          el('div', {}, [
            el('h2', { text: 'Convert & OCR' }),
            el('p', { class: 'home-section-sub', text: 'Word (.docx), PDF, images, and scanned text' })
          ]),
          el('span', { class: 'home-badge', text: `${convertTools.length} tools` })
        ]),
        el('div', { class: 'home-grid compact-2col' }, convertTools.map(t => GlassCard({
          icon: t.icon, title: t.name, description: t.desc, accent: '#D8C98A', compact: true, onClick: () => t.run()
        })))
      ]
    }));
    container.appendChild(shell);
    return;
  }

  // mobileSection === 'tools'
  if (state.docs.length) {
    shell.appendChild(GlassButton({
      label: `Resume ${state.fileName || 'Active PDF'} →`,
      variant: 'primary',
      onClick: () => A.showWorkspace(),
      attrs: { class: 'btn primary mobile-resume-btn' }
    }));
  }

  const search = makeMobileSearch('Search all tools…');
  shell.appendChild(search.root);

  const pills = el('div', { class: 'home-cat-pills mobile-pills', role: 'tablist', 'aria-label': 'Tool categories' }, [
    el('button', {
      type: 'button',
      class: `btn small ${activeCategory === 'all' ? 'accent' : ''}`,
      text: 'All',
      onclick: () => { activeCategory = 'all'; renderHome(); }
    }),
    ...TOOL_CATEGORIES.map(cat => el('button', {
      type: 'button',
      class: `btn small ${activeCategory === cat.id ? 'accent' : ''}`,
      text: SHORT_CAT_LABELS[cat.id] || cat.title,
      onclick: () => { activeCategory = cat.id; renderHome(); }
    }))
  ]);
  shell.appendChild(pills);

  const sectionsHost = el('div', { class: 'home-sections' });
  search.input.addEventListener('input', () => {
    searchTerm = search.input.value;
    renderSectionsGrid(sectionsHost, { compact: true, showCategoryOnCards: Boolean(searchTerm.trim()) });
  });
  search.input.addEventListener('keydown', e => handleSearchKeyNav(e, sectionsHost));
  wireGridArrowKeys(sectionsHost, search.input);

  shell.appendChild(sectionsHost);
  renderSectionsGrid(sectionsHost, { compact: true, showCategoryOnCards: Boolean(searchTerm.trim()) });
  container.appendChild(shell);
}

export function renderHome() {
  recordOpenedTimes();
  const container = document.getElementById('home-view');
  if (!container) return;
  container.innerHTML = '';

  if (window.matchMedia('(max-width: 1023px)').matches) {
    renderMobileHome(container);
    return;
  }

  // Desktop Homepage: Compact Welcome + Quick Access + Recent Docs + Ctrl+K Search + 7 Categories
  const welcome = GlassPanel({
    elevated: true,
    className: 'home-hero lg-welcome',
    children: [
      el('div', { class: 'home-hero-top' }, [
        el('img', { class: 'home-hero-logo', src: '/logo.png', alt: 'PRO PDF' }),
        el('div', {}, [
          el('span', { class: 'lg-eyebrow', text: 'PRO PDF WORKSPACE' }),
          el('h1', { class: 'home-title', text: 'Your documents, simplified.' }),
          el('p', {
            class: 'home-subtitle',
            text: 'Everything you need to create, edit, organize and manage PDFs in one place.'
          })
        ])
      ]),
      el('div', { class: 'home-hero-actions' }, [
        GlassButton({
          label: 'Open PDF',
          variant: 'primary',
          size: 'lg',
          onClick: () => document.getElementById('file-input')?.click()
        }),
        GlassButton({
          label: 'Create Blank PDF',
          size: 'lg',
          onClick: () => A.newBlankPdfDialog()
        }),
        GlassButton({
          label: 'Image to PDF',
          size: 'lg',
          onClick: () => A.imageToPdfDialog()
        }),
        state.docs.length
          ? GlassButton({
            label: `Resume ${state.fileName || 'Document'} →`,
            variant: 'accent',
            size: 'lg',
            onClick: () => A.showWorkspace()
          })
          : null
      ])
    ]
  });
  container.appendChild(welcome);

  // Quick Access strip (real existing workflows only)
  const quickAccess = GlassPanel({
    className: 'lg-quick-access',
    children: [
      el('div', { class: 'home-section-head' }, [
        el('div', {}, [
          el('h2', { text: 'Quick Access' }),
          el('p', { class: 'home-section-sub', text: 'Jump straight into common PDF workflows' })
        ])
      ]),
      el('div', { class: 'lg-quick-grid' }, QUICK_ACCESS_ITEMS.map(item =>
        el('button', {
          type: 'button',
          class: 'lg-quick-item',
          onclick: item.run
        }, [
          el('span', { class: 'lg-quick-icon', text: item.icon }),
          el('span', { class: 'lg-quick-copy' }, [
            el('strong', { text: item.title }),
            el('small', { text: item.desc })
          ])
        ])
      ))
    ]
  });
  container.appendChild(quickAccess);

  // Recently Accessed & Modified Files (persisted locally in IndexedDB)
  const historyCounts = getFileHistoryCounts();
  const filterButtons = [
    ['all', `All (${historyCounts.total})`],
    ['accessed', `Accessed (${historyCounts.accessed})`],
    ['modified', `Modified (${historyCounts.modified})`]
  ].map(([key, label]) => el('button', {
    type: 'button',
    role: 'tab',
    class: `btn small ${recentFilter === key ? 'accent' : ''}`,
    text: label,
    onclick: () => { recentFilter = key; renderHome(); }
  }));

  const recentRows = renderRecentDocsRows({ limit: 6, filter: recentFilter });
  const recentStrip = GlassPanel({
    className: 'home-docs-strip',
    children: [
      el('div', { class: 'home-section-head' }, [
        el('div', {}, [
          el('h2', { text: 'Recent & Modified Files' }),
          el('p', { class: 'home-section-sub', text: 'Track files you accessed, edited, saved, or converted locally' })
        ]),
        el('div', { class: 'lg-recent-head-actions' }, [
          el('div', { class: 'lg-history-inline-tabs', role: 'tablist' }, filterButtons),
          GlassButton({
            label: 'View All History →',
            size: 'sm',
            onClick: () => A.openFileHistoryDialog(recentFilter)
          })
        ])
      ]),
      recentRows || el('p', {
        class: 'modal-note',
        text: recentFilter === 'modified'
          ? 'No modified, saved, or converted files yet. Edit, save, or convert a PDF to see it here.'
          : 'No recently accessed files recorded yet. Open or create a PDF to track activity locally.'
      })
    ]
  });
  container.appendChild(recentStrip);

  // Prominent Search & Category Tabs Bar
  const search = GlassSearch({
    id: 'home-tool-search',
    value: searchTerm,
    placeholder: 'Search tools by name or keyword (e.g. watermark, sign, split, pdf to image)…',
    shortcutHint: 'Ctrl+K'
  });

  const catPills = el('div', { class: 'home-cat-pills lg-cat-pills', role: 'tablist', 'aria-label': 'Tool categories' }, [
    el('button', {
      type: 'button',
      role: 'tab',
      class: `btn small ${activeCategory === 'all' ? 'active accent' : ''}`,
      text: 'All Tools',
      onclick: () => { activeCategory = 'all'; renderHome(); }
    }),
    ...TOOL_CATEGORIES.map(cat => el('button', {
      type: 'button',
      role: 'tab',
      class: `btn small ${activeCategory === cat.id ? 'active accent' : ''}`,
      text: cat.title,
      onclick: () => { activeCategory = cat.id; renderHome(); }
    }))
  ]);

  const controls = GlassPanel({
    className: 'home-controls lg-controls',
    children: [search.root, catPills]
  });
  container.appendChild(controls);

  const sectionsHost = el('div', { class: 'home-sections' });
  container.appendChild(sectionsHost);

  const tabController = GlassTabNavigation(catPills, { activeSelector: '.active' });
  tabController.refresh();

  search.input.addEventListener('input', () => {
    searchTerm = search.input.value;
    renderSectionsGrid(sectionsHost, { showCategoryOnCards: Boolean(searchTerm.trim()) });
  });
  search.input.addEventListener('keydown', e => handleSearchKeyNav(e, sectionsHost));
  wireGridArrowKeys(sectionsHost, search.input);

  renderSectionsGrid(sectionsHost, { showCategoryOnCards: Boolean(searchTerm.trim()) });
}

function renderSectionsGrid(host, { compact = false, showCategoryOnCards = false } = {}) {
  host.innerHTML = '';
  const needle = searchTerm.trim().toLowerCase();
  let visibleSections = 0;

  for (const cat of TOOL_CATEGORIES) {
    if (activeCategory !== 'all' && activeCategory !== cat.id) continue;
    const tools = needle
      ? cat.tools.filter(t =>
        t.name.toLowerCase().includes(needle) ||
        t.desc.toLowerCase().includes(needle) ||
        (t.keywords || '').toLowerCase().includes(needle) ||
        cat.title.toLowerCase().includes(needle)
      )
      : cat.tools;
    if (!tools.length) continue;

    visibleSections++;
    const section = GlassPanel({
      className: `home-section ${compact ? 'mobile-compact-section' : ''}`,
      children: [
        el('div', { class: 'home-section-head' }, [
          el('div', {}, [
            el('h2', { text: cat.title }),
            compact ? null : el('p', { class: 'home-section-sub', text: cat.subtitle })
          ]),
          el('span', { class: 'home-badge', text: `${tools.length} tool${tools.length === 1 ? '' : 's'}` })
        ]),
        el('div', { class: `home-grid ${compact ? 'compact-2col' : ''}` }, tools.map(tool =>
          GlassCard({
            icon: tool.icon,
            title: tool.name,
            description: tool.desc,
            category: showCategoryOnCards ? (SHORT_CAT_LABELS[cat.id] || cat.title) : '',
            accent: cat.accent,
            compact,
            onClick: () => tool.run()
          })
        ))
      ]
    });
    host.appendChild(section);
  }

  if (!visibleSections) {
    host.appendChild(el('div', { class: 'home-empty-filter' }, [
      el('p', { class: 'modal-note', text: `No tools matched “${searchTerm}”.` })
    ]));
  }
}
