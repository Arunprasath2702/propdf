// Categorized PRO PDF Homepage organizing all tools by function.
import { state, Tool, setTool, emitEvent } from '../core/state.js';
import * as A from '../actions.js';
import { el, toast } from './dom.js';

let activeCategory = 'all';
let searchTerm = '';
let mobileSection = 'home'; // 'home' | 'files' | 'convert' | 'tools'

export function getMobileSection() {
  return mobileSection;
}

export function setMobileSection(section) {
  mobileSection = section || 'home';
  if (state.activeView === 'home') renderHome();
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
    subtitle: 'Start from existing PDFs, Word documents, blank pages, or images',
    accent: '#b4ac54',
    tools: [
      {
        icon: '📂',
        name: 'Open PDF',
        desc: 'Open one or more PDF files, including password-protected documents.',
        run: () => document.getElementById('file-input')?.click()
      },
      {
        icon: '📄',
        name: 'Create Blank PDF',
        desc: 'Create a fresh Letter, A4, or Legal PDF with any page count.',
        run: () => A.newBlankPdfDialog()
      },
      {
        icon: '📘',
        name: 'Word to PDF',
        desc: 'Convert Microsoft Word (.docx) files into PDF documents locally.',
        run: () => A.wordToPdfDialog()
      },
      {
        icon: '🖼',
        name: 'Image to PDF',
        desc: 'Convert PNG, JPG, WebP, GIF, BMP, or SVG images into a PDF.',
        run: () => A.imageToPdfDialog()
      },
      {
        icon: '🧩',
        name: 'Merge PDFs',
        desc: 'Append additional PDF documents into one combined file.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.mergeDialog(); })
      }
    ]
  },
  {
    id: 'view',
    title: 'View & Navigate',
    subtitle: 'Read, search, select text, and inspect document structure',
    accent: '#e4bd9d',
    tools: [
      {
        icon: '🔍',
        name: 'Search & Find',
        desc: 'Search full PDF text with match counter and jump-to-result.',
        run: () => openWithSidePanel('home', 'search')
      },
      {
        icon: '📑',
        name: 'Bookmarks & Outline',
        desc: 'Navigate table-of-contents bookmarks and clickable PDF links.',
        run: () => openWithSidePanel('home', 'outline')
      },
      {
        icon: '🔤',
        name: 'Select & Copy Text',
        desc: 'Select PDF text directly to copy or right-click to mark up.',
        run: () => openWithTabAndTool('home', Tool.SELECT, 'Select tool active')
      },
      {
        icon: '✋',
        name: 'Hand / Pan Tool',
        desc: 'Drag smoothly across pages in continuous or single-page view.',
        run: () => openWithTabAndTool('home', Tool.HAND, 'Hand tool active — drag to pan')
      },
      {
        icon: '▤',
        name: 'Single / Continuous View',
        desc: 'Switch between scrolling all pages or viewing one page at a time.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('home'); A.toggleViewMode(); })
      },
      {
        icon: '⎙',
        name: 'Print PDF',
        desc: 'Print clean full-resolution pages without workspace chrome.',
        run: () => pickPdfAndRun(() => A.printDocument())
      }
    ]
  },
  {
    id: 'comment',
    title: 'Comment & Markup',
    subtitle: 'Annotate, draw, and review with reversible layers',
    accent: '#ccab9a',
    tools: [
      {
        icon: '🖍',
        name: 'Highlight',
        desc: 'Drag across text or right-click selected text to highlight.',
        run: () => openWithTabAndTool('comment', Tool.HIGHLIGHT, 'Highlight tool active')
      },
      {
        icon: 'U̲',
        name: 'Underline & Strikeout',
        desc: 'Add crisp underlines or strikethroughs in any color or width.',
        run: () => openWithTabAndTool('comment', Tool.UNDERLINE, 'Underline tool active')
      },
      {
        icon: '✏',
        name: 'Freehand Draw',
        desc: 'Sketch ink strokes, straight lines, rectangles, and ellipses.',
        run: () => openWithTabAndTool('comment', Tool.INK, 'Draw tool active')
      },
      {
        icon: '💬',
        name: 'Sticky Notes',
        desc: 'Attach comment pins and manage all annotations in the Comments panel.',
        run: () => openWithTabAndTool('comment', Tool.NOTE, 'Click on a page to place a sticky note')
      },
      {
        icon: 'T',
        name: 'Free Text',
        desc: 'Place editable text boxes with custom font size and color.',
        run: () => openWithTabAndTool('comment', Tool.TEXT, 'Click on a page to place text')
      },
      {
        icon: '🏷',
        name: 'Stamps',
        desc: 'Apply APPROVED, CONFIDENTIAL, DRAFT, REVIEWED, or custom stamps.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('comment'); A.stampDialog(); })
      }
    ]
  },
  {
    id: 'edit',
    title: 'Edit & Enhance',
    subtitle: 'Modify page appearance, media, watermarks, and metadata',
    accent: '#998271',
    tools: [
      {
        icon: '💧',
        name: 'Watermark',
        desc: 'Add positioned text watermarks with 3×3 grid, angle, and live preview.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.watermarkDialog(); })
      },
      {
        icon: '▥',
        name: 'Header & Footer',
        desc: 'Insert custom headers, footers, and page numbering on selected pages.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.headerFooterDialog(); })
      },
      {
        icon: '✂',
        name: 'Crop Pages',
        desc: 'Trim Left, Right, Top, and Bottom margins across page ranges.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.cropDialog(); })
      },
      {
        icon: '🖼',
        name: 'Add Image',
        desc: 'Place PNG, JPG, WebP, GIF, or SVG graphics and resize freely.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.addImageDialog(); })
      },
      {
        icon: '🔤',
        name: 'Image Text Editor (OCR)',
        desc: 'Detect, edit, or erase text inside images & scanned PDFs, then save as PNG or searchable PDF.',
        run: () => A.imageTextEditorDialog()
      },
      {
        icon: 'ℹ',
        name: 'Document Properties',
        desc: 'Inspect file info and edit PDF Title, Author, Subject, and Keywords.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.editPropertiesDialog(); })
      },
      {
        icon: '✓',
        name: 'Apply Annotations',
        desc: 'Permanently bake pending markups, text, and signatures into the PDF.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('edit'); A.commitAnnotations(); })
      }
    ]
  },
  {
    id: 'organize',
    title: 'Pages & Organize',
    subtitle: 'Restructure, number, extract, and split PDF pages',
    accent: '#845c34',
    tools: [
      {
        icon: '#️⃣',
        name: 'Add Page Numbers',
        desc: 'Number pages in 6 positions with custom start number and format.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('page'); A.pageNumbersDialog(); })
      },
      {
        icon: '↻',
        name: 'Rotate Pages',
        desc: 'Rotate the current page 90° clockwise or counterclockwise.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('page'); A.rotateSelected(90); })
      },
      {
        icon: '➕',
        name: 'Insert & Duplicate',
        desc: 'Insert blank pages or duplicate existing pages anywhere.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('page'); A.insertBlankDialog(); })
      },
      {
        icon: '↕',
        name: 'Move / Reorder Page',
        desc: 'Move any page to a new position in the document.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.reorderPagesDialog(); })
      },
      {
        icon: '🗑',
        name: 'Delete Pages',
        desc: 'Remove individual pages or page ranges safely with Undo.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.deletePagesDialog(); })
      },
      {
        icon: '📤',
        name: 'Extract Pages',
        desc: 'Export a page range as a standalone PDF and open it in a tab.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.extractPagesDialog(); })
      },
      {
        icon: '🗂',
        name: 'Split PDF',
        desc: 'Split one PDF into multiple files using semicolon page groups.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('organize'); A.splitDialog(); })
      }
    ]
  },
  {
    id: 'forms',
    title: 'Forms & Sign',
    subtitle: 'Sign documents and fill or flatten interactive AcroForms',
    accent: '#b4ac54',
    tools: [
      {
        icon: '✍',
        name: 'Create Signature',
        desc: 'Draw with a pen, type in script/serif, or upload a signature image.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.createSignatureDialog(); })
      },
      {
        icon: '📝',
        name: 'Fill Form Fields',
        desc: 'Fill text fields, checkboxes, and dropdowns with live page updates.',
        run: () => openWithSidePanel('forms', 'fields')
      },
      {
        icon: '↺',
        name: 'Reset Form',
        desc: 'Clear all entered values across every form field in the document.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.resetFormDialog(); })
      },
      {
        icon: '🔒',
        name: 'Flatten Form',
        desc: 'Lock interactive form values permanently into static PDF content.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('forms'); A.flattenFormAction(); })
      }
    ]
  },
  {
    id: 'convert',
    title: 'Convert & Export',
    subtitle: 'Export Word documents, text, high-resolution images, and PDFs',
    accent: '#e4bd9d',
    tools: [
      {
        icon: '📘',
        name: 'PDF to Word (.docx)',
        desc: 'Convert PDF pages into editable Microsoft Word (.docx) or layout pages.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('convert'); A.pdfToWordDialog(); })
      },
      {
        icon: '📝',
        name: 'Word to PDF (.docx)',
        desc: 'Convert .docx documents into PDFs with tables, headings, and styling.',
        run: () => A.wordToPdfDialog()
      },
      {
        icon: '📃',
        name: 'Export Text (.txt)',
        desc: 'Extract readable text from every page into a plain-text file.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('convert'); A.exportText(); })
      },
      {
        icon: '📸',
        name: 'Pages as PNG Images',
        desc: 'Render selected pages at 1200, 1800, or 2400 px PNG resolution.',
        run: () => pickPdfAndRun(() => { A.activateRibbonTab('convert'); A.exportPagesAsImages(); })
      },
      {
        icon: '💾',
        name: 'Save PDF',
        desc: 'Download the edited PDF while keeping annotations editable.',
        run: () => pickPdfAndRun(() => A.saveDocument())
      },
      {
        icon: '📥',
        name: 'Save As PDF',
        desc: 'Save with a custom file name and choose whether to bake annotations.',
        run: () => pickPdfAndRun(() => A.saveAsDialog())
      }
    ]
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

function renderMobileDocsList({ limit = null, emptyMessage = 'No open PDFs yet. Open a file or create a blank PDF.' } = {}) {
  const docs = limit ? state.docs.slice(0, limit) : state.docs;
  if (!docs.length) {
    return el('div', { class: 'mobile-docs-empty' }, [
      el('p', { class: 'modal-note', text: emptyMessage }),
      el('div', { class: 'mobile-docs-empty-actions' }, [
        el('button', {
          type: 'button',
          class: 'btn small primary',
          text: 'Open PDF',
          onclick: () => document.getElementById('file-input')?.click()
        }),
        el('button', {
          type: 'button',
          class: 'btn small',
          text: 'Create Blank PDF',
          onclick: () => A.newBlankPdfDialog()
        })
      ])
    ]);
  }
  return el('div', { class: 'mobile-docs-list' }, docs.map(doc =>
    el('div', {
      class: `mobile-doc-card ${doc.id === state.activeDocId ? 'active' : ''}`,
      role: 'button',
      tabindex: '0',
      onclick: () => A.switchDocTab(doc.id),
      onkeydown: e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          A.switchDocTab(doc.id);
        }
      }
    }, [
      el('div', { class: 'mobile-doc-thumb', text: 'PDF' }),
      el('div', { class: 'mobile-doc-info' }, [
        el('strong', { text: doc.fileName }),
        el('div', { class: 'mobile-doc-meta', text: `${doc.numPages} page${doc.numPages === 1 ? '' : 's'} · ${Math.max(1, Math.round(doc.fileSize / 1024))} KB` }),
        el('div', {
          class: 'mobile-doc-status',
          text: doc.isDirty ? 'Unsaved edits' : (doc.id === state.activeDocId ? 'Active document' : 'Ready')
        })
      ]),
      el('button', {
        type: 'button',
        class: 'icon-btn mobile-doc-close',
        title: `Close ${doc.fileName}`,
        'aria-label': `Close ${doc.fileName}`,
        text: '×',
        onclick: e => { e.stopPropagation(); A.closeDocTab(doc.id); }
      })
    ])
  ));
}

function renderMobileToolCard(tool, accent) {
  return el('button', {
    type: 'button',
    class: 'tool-card mobile-tool-card',
    onclick: () => tool.run()
  }, [
    el('span', {
      class: 'tool-card-icon',
      style: { borderColor: `${accent}55`, background: `${accent}22` },
      text: tool.icon
    }),
    el('span', { class: 'tool-card-body' }, [
      el('strong', { text: tool.name }),
      el('span', { class: 'tool-card-desc', text: tool.desc })
    ])
  ]);
}

function renderMobileHome(container) {
  const shell = el('div', { class: 'mobile-shell' });

  const renderSearchBar = (placeholder = 'Search PDFs, tools, or OCR text…') => {
    const input = el('input', {
      id: 'mobile-home-search',
      class: 'mobile-search-input',
      type: 'search',
      autocomplete: 'off',
      'aria-label': 'Search tools or open documents',
      placeholder,
      value: searchTerm
    });
    const bar = el('div', { class: 'mobile-search-bar' }, [
      el('span', { class: 'mobile-search-icon', 'aria-hidden': 'true', text: '🔍' }),
      input,
      el('button', {
        type: 'button',
        class: 'icon-btn mobile-ocr-shortcut',
        title: 'Image Text Editor (OCR)',
        'aria-label': 'Open Image Text Editor OCR',
        text: '🔤',
        onclick: () => A.imageTextEditorDialog()
      })
    ]);
    return { bar, input };
  };

  if (mobileSection === 'home') {
    const { bar, input } = renderSearchBar();
    shell.appendChild(bar);

    const quickGrid = el('section', { class: 'mobile-quick-grid', 'aria-label': 'Quick actions' }, [
      el('button', {
        type: 'button',
        class: 'mobile-quick-card featured',
        onclick: () => A.imageToPdfDialog()
      }, [
        el('div', { class: 'mobile-quick-top' }, [
          el('span', { class: 'mobile-quick-icon primary', text: '🖼' }),
          el('span', { class: 'mobile-quick-arrow', text: '→' })
        ]),
        el('strong', { text: 'Image to PDF' }),
        el('small', { text: 'Photos & scans' })
      ]),
      el('button', {
        type: 'button',
        class: 'mobile-quick-card',
        onclick: () => document.getElementById('file-input')?.click()
      }, [
        el('div', { class: 'mobile-quick-top' }, [
          el('span', { class: 'mobile-quick-icon', text: '📂' }),
          el('span', { class: 'mobile-quick-arrow', text: '→' })
        ]),
        el('strong', { text: 'Open Files' }),
        el('small', { text: 'Pick PDF or .docx' })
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
        el('small', { text: 'Instant convert' })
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
    const docsSection = el('section', { class: 'mobile-docs-section' }, [
      el('div', { class: 'mobile-section-head' }, [
        el('h2', { text: 'Open Documents' }),
        el('button', {
          type: 'button',
          class: 'mobile-see-all',
          text: state.docs.length ? `See All (${state.docs.length})` : 'Files',
          onclick: () => emitEvent('mobile-section-request', 'files')
        })
      ]),
      renderMobileDocsList({ limit: 3 })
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
      renderSectionsGrid(filteredHost, { compact: true });
    };

    input.addEventListener('input', () => {
      searchTerm = input.value;
      updateFiltered();
    });

    shell.append(docsSection, filteredHost);
    if (activeCategory === 'all' && !searchTerm.trim()) {
      shell.appendChild(el('button', {
        type: 'button',
        class: 'btn mobile-all-tools-btn',
        text: 'Browse All Categorized Tools →',
        onclick: () => emitEvent('mobile-section-request', 'tools')
      }));
    }
    updateFiltered();
    container.appendChild(shell);
    return;
  }

  if (mobileSection === 'files') {
    shell.appendChild(el('section', { class: 'mobile-docs-section' }, [
      el('div', { class: 'mobile-section-head' }, [
        el('h2', { text: 'Documents & Files' }),
        el('button', {
          type: 'button',
          class: 'btn small primary',
          text: '+ Open',
          onclick: () => document.getElementById('file-input')?.click()
        })
      ]),
      renderMobileDocsList()
    ]));

    const fileOps = [
      ...TOOL_CATEGORIES[0].tools,
      TOOL_CATEGORIES[3].tools[6], // Split PDF
      TOOL_CATEGORIES[5].tools[4], // Save PDF
      TOOL_CATEGORIES[5].tools[5]  // Save As PDF
    ].filter(Boolean);

    shell.appendChild(el('section', { class: 'home-section mobile-compact-section' }, [
      el('div', { class: 'home-section-head' }, [
        el('h2', { text: 'File Actions' }),
        el('span', { class: 'home-badge', text: `${fileOps.length} tools` })
      ]),
      el('div', { class: 'home-grid compact-2col' }, fileOps.map(t => renderMobileToolCard(t, '#b4ac54')))
    ]));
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

    shell.appendChild(el('section', { class: 'home-section mobile-compact-section' }, [
      el('div', { class: 'home-section-head' }, [
        el('div', {}, [
          el('h2', { text: 'Convert & OCR' }),
          el('p', { class: 'home-section-sub', text: 'Word (.docx), PDF, scanned text, and images' })
        ]),
        el('span', { class: 'home-badge', text: `${convertTools.length} tools` })
      ]),
      el('div', { class: 'home-grid compact-2col' }, convertTools.map(t => renderMobileToolCard(t, '#e4bd9d')))
    ]));
    container.appendChild(shell);
    return;
  }

  // mobileSection === 'tools'
  if (state.docs.length) {
    shell.appendChild(el('button', {
      type: 'button',
      class: 'btn primary mobile-resume-btn',
      text: `Resume ${state.fileName || 'Active PDF'} →`,
      onclick: () => A.showWorkspace()
    }));
  }

  const { bar, input } = renderSearchBar('Filter all tools…');
  shell.appendChild(bar);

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
  input.addEventListener('input', () => {
    searchTerm = input.value;
    renderSectionsGrid(sectionsHost, { compact: true });
  });
  shell.appendChild(sectionsHost);
  renderSectionsGrid(sectionsHost, { compact: true });
  container.appendChild(shell);
}

export function renderHome() {
  const container = document.getElementById('home-view');
  if (!container) return;
  container.innerHTML = '';

  if (window.matchMedia('(max-width: 1023px)').matches) {
    renderMobileHome(container);
    return;
  }

  const hero = el('section', { class: 'home-hero' }, [
    el('div', { class: 'home-hero-top' }, [
      el('img', { class: 'home-hero-logo', src: '/logo.png', alt: 'PRO PDF' }),
      el('div', {}, [
        el('h1', { class: 'home-title', text: 'PRO PDF' }),
        el('p', {
          class: 'home-subtitle',
          text: 'All your PDF tools, organized by function — view, mark up, edit, organize, sign, and convert locally.'
        })
      ])
    ]),
    el('div', { class: 'home-hero-actions' }, [
      el('button', {
        class: 'btn btn-hero-white large',
        text: 'Open PDF',
        onclick: () => document.getElementById('file-input')?.click()
      }),
      el('button', {
        class: 'btn btn-hero-glass large',
        text: 'Create Blank PDF',
        onclick: () => A.newBlankPdfDialog()
      }),
      el('button', {
        class: 'btn btn-hero-glass large',
        text: 'Image to PDF',
        onclick: () => A.imageToPdfDialog()
      }),
      state.docs.length
        ? el('button', {
          class: 'btn primary large',
          text: `Return to ${state.fileName || 'Document'} →`,
          onclick: () => A.showWorkspace()
        })
        : null
    ])
  ]);
  container.appendChild(hero);

  // Open documents resume strip
  if (state.docs.length) {
    const strip = el('section', { class: 'home-docs-strip' }, [
      el('div', { class: 'home-section-head' }, [
        el('h2', { text: 'Open Documents' }),
        el('span', { class: 'home-badge', text: `${state.docs.length} open` })
      ]),
      el('div', { class: 'home-docs-row' }, state.docs.map(doc =>
        el('button', {
          class: `home-doc-card ${doc.id === state.activeDocId ? 'active' : ''}`,
          onclick: () => A.switchDocTab(doc.id)
        }, [
          el('span', { class: 'home-doc-icon', text: '📄' }),
          el('span', { class: 'home-doc-meta' }, [
            el('strong', { text: `${doc.fileName}${doc.isDirty ? ' •' : ''}` }),
            el('small', { text: `${doc.numPages} page${doc.numPages === 1 ? '' : 's'} · ${(doc.fileSize / 1024).toFixed(0)} KB` })
          ])
        ])
      ))
    ]);
    container.appendChild(strip);
  }

  // Filter toolbar: category pills + search box
  const filterInput = el('input', {
    class: 'home-search',
    type: 'search',
    autocomplete: 'off',
    'aria-label': 'Filter PDF tools',
    placeholder: 'Filter tools (e.g. watermark, sign, split, crop…)',
    value: searchTerm
  });
  filterInput.addEventListener('input', () => {
    searchTerm = filterInput.value;
    renderSectionsGrid(sectionsHost);
  });

  const catPills = el('div', { class: 'home-cat-pills' }, [
    el('button', {
      type: 'button',
      class: `btn small ${activeCategory === 'all' ? 'accent' : ''}`,
      text: 'All Tools',
      onclick: () => { activeCategory = 'all'; renderHome(); }
    }),
    ...TOOL_CATEGORIES.map(cat => el('button', {
      type: 'button',
      class: `btn small ${activeCategory === cat.id ? 'accent' : ''}`,
      text: cat.title,
      onclick: () => { activeCategory = cat.id; renderHome(); }
    }))
  ]);

  const controls = el('div', { class: 'home-controls' }, [catPills, filterInput]);
  container.appendChild(controls);

  const sectionsHost = el('div', { class: 'home-sections' });
  container.appendChild(sectionsHost);
  renderSectionsGrid(sectionsHost);
}

function renderSectionsGrid(host, { compact = false } = {}) {
  host.innerHTML = '';
  const needle = searchTerm.trim().toLowerCase();
  let visibleSections = 0;

  for (const cat of TOOL_CATEGORIES) {
    if (activeCategory !== 'all' && activeCategory !== cat.id) continue;
    const tools = needle
      ? cat.tools.filter(t =>
        t.name.toLowerCase().includes(needle) ||
        t.desc.toLowerCase().includes(needle) ||
        cat.title.toLowerCase().includes(needle)
      )
      : cat.tools;
    if (!tools.length) continue;

    visibleSections++;
    const section = el('section', { class: `home-section ${compact ? 'mobile-compact-section' : ''}` }, [
      el('div', { class: 'home-section-head' }, [
        el('div', {}, [
          el('h2', { text: cat.title }),
          compact ? null : el('p', { class: 'home-section-sub', text: cat.subtitle })
        ]),
        el('span', { class: 'home-badge', text: `${tools.length} tool${tools.length === 1 ? '' : 's'}` })
      ]),
      el('div', { class: `home-grid ${compact ? 'compact-2col' : ''}` }, tools.map(tool =>
        el('button', {
          type: 'button',
          class: `tool-card ${compact ? 'mobile-tool-card' : ''}`,
          onclick: () => tool.run()
        }, [
          el('span', {
            class: 'tool-card-icon',
            style: { borderColor: `${cat.accent}55`, background: `${cat.accent}22` },
            text: tool.icon
          }),
          el('span', { class: 'tool-card-body' }, [
            el('strong', { text: tool.name }),
            el('span', { class: 'tool-card-desc', text: tool.desc })
          ])
        ])
      ))
    ]);
    host.appendChild(section);
  }

  if (!visibleSections) {
    host.appendChild(el('div', { class: 'home-empty-filter' }, [
      el('p', { class: 'modal-note', text: `No tools matched “${searchTerm}”.` })
    ]));
  }
}
