# PRO PDF (`propdf`)

An original, open-source, local-first PDF viewer, editor, and document converter providing Acrobat-style core workflows directly in your browser or as a standalone Windows desktop web app. Built from scratch with [PDF.js](https://mozilla.github.io/pdf.js/), [pdf-lib](https://pdf-lib.js.org/), [Tesseract.js](https://tesseract.projectnaptha.com/), [docx](https://docx.js.org/), and [JSZip](https://stuk.github.io/jszip/), without using Adobe code, proprietary engines, or trademarks.

---

## Features

PRO PDF includes a categorized **Homepage** organizing all workflows by function, a multi-document tabbed workspace, Light/Dark themes, and desktop app launch support.

| Area | Functions |
| --- | --- |
| **Create & Open** | Open single or multiple PDFs (drag & drop, password-protected files), create blank PDFs (Letter, A4, Legal), Word (`.docx`) to PDF, Image to PDF (PNG, JPG, WebP, GIF, BMP, SVG) |
| **View & Navigate** | Continuous scroll or single-page mode, page thumbnails, outlines/bookmarks, clickable links, text selection, hand/pan tool, zoom (Fit width, Fit page, 50%–200%), print |
| **Search** | Full-document text search with match list, page highlighting, and jump-to-result |
| **Comment & Markup** | Highlight, underline, strikethrough, freehand ink/draw, line, rectangle, ellipse, sticky notes, free text, stamps, color/line-width/font-size controls, comments panel, select/move/resize/delete annotations |
| **Edit & Sign** | Image Text Editor (OCR detection + region color sampling + in-place text replacement on image-based/scanned pages), draw/upload signatures, add images, configurable watermark positioning (center, corners, custom X/Y, rotation), headers & footers, crop pages, document metadata properties, apply/bake annotations, undo/redo (`Ctrl+Z` / `Ctrl+Y`) |
| **Pages** | Rotate left/right, insert blank pages, duplicate, delete, extract, reorder/move pages, customizable page numbers |
| **Organize** | Merge multiple PDFs, split PDFs into page groups, Save / Save As |
| **Forms** | Interactive AcroForm field inventory, fill text/checkbox/dropdown/radio fields, reset fields, flatten forms into static page content |
| **Convert & Export** | **Word to PDF** (`.docx` → `.pdf`), **PDF to Word** (`.pdf` → `.docx`), export text (`.txt`), export pages as PNG images, Image to PDF |
| **Save Behavior** | Downloading/saving preserves editable pending annotations; use **Apply annotations** when you want markup permanently baked into page streams |

---

## Removing Markup

1. Select an annotation (underline, highlight, shape, signature, note, etc.).
2. Press **Delete** or **Backspace**, click **Delete selected** in the **Comment** or **Edit** tab, right-click the annotation and choose **Delete annotation**, or click **Delete** in the Comments panel.
3. Deletions can be reversed with **Ctrl+Z** (or the **Undo** button).
4. Use **Clear pending** to remove unbaked annotations, or **Apply annotations** when you are ready to bake them permanently into the PDF.

---

## Technology Stack

- **PDF Rendering & Text Extraction:** `pdfjs-dist` (`PDF.js`)
- **PDF Creation & Manipulation:** `pdf-lib`
- **Client-Side OCR & Image Text Editing:** `tesseract.js` + `@tesseract.js-data/eng`
- **Word (`.docx`) Conversion:** `docx` + `jszip`
- **Bundling & App Runtime:** `rollup` (`@rollup/plugin-node-resolve`, `@rollup/plugin-commonjs`), `vite` (dev server), and a built-in Node.js static server (`scripts/app-server.mjs`)

---

## Installation & Setup

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended) and `npm`

### Install Dependencies

```powershell
npm install
```

Running `npm install` automatically executes the `postinstall` script (`node scripts/copy-cmaps.mjs`), which copies PDF.js `cmaps`, `standard_fonts`, and Tesseract worker/language assets into `public/`.

---

## Running & Building

### Development Server

```powershell
npm run dev
```

Open `http://127.0.0.1:5173/` in your browser.

### Production Build & Preview

```powershell
npm run build
npm run preview
```

`npm run build` bundles the application into `dist/` using `scripts/build.mjs` (Rollup 3), and `npm run preview` starts the local app server (`scripts/app-server.mjs`).

### Standalone Desktop App Mode (Windows)

```powershell
npm run app
```

You can also create a Windows Desktop shortcut (**PRO PDF**) pointing to the local launcher (`scripts/launch-app.vbs` / `scripts/launch-app.mjs`):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/create-shortcut.ps1
```

---

## Verification & Tests

```powershell
npm test                          # offline PDF, Word conversion, and OCR engine tests (scripts/test-core.mjs)
node scripts/browser-smoke.mjs    # live UI smoke test (requires running server + Chrome CDP on :9222)
```

---

## Project Architecture

```text
.
├── index.html                        # App shell, tabs, workspace, and dialog containers
├── package.json                      # Dependencies and npm scripts
├── public/                           # Icons, manifest, and postinstall-copied PDF.js/Tesseract assets
├── scripts/
│   ├── app-server.mjs                # Local HTTP server for dist/
│   ├── apply-logo.mjs                # Branding asset helper
│   ├── browser-smoke.mjs             # Live Chrome CDP smoke test
│   ├── build.mjs                     # Rollup 3 production bundler
│   ├── copy-cmaps.mjs                # Postinstall asset copier (cmaps, fonts, tesseract)
│   ├── create-shortcut.ps1           # Windows Desktop shortcut installer
│   ├── generate-icon.mjs             # Desktop app icon generator
│   ├── launch-app.mjs                # Standalone app launcher
│   ├── launch-app.vbs                # Silent Windows launcher wrapper
│   └── test-core.mjs                 # Offline engine test suite
└── src/
    ├── main.js                       # Application bootstrap and event wiring
    ├── actions.js                    # High-level commands, dialogs, and workflows
    ├── styles.css                    # Golden-hour frosted-glass UI theme (Dark & Light)
    ├── core/
    │   ├── state.js                  # Application state and event bus
    │   ├── pdfjsEngine.js            # PDF rendering, text search, outlines, metadata
    │   ├── pdfLibEditor.js           # Annotations, page ops, watermarks, merge/split, forms
    │   ├── wordConverter.js          # Word (.docx) <-> PDF conversion
    │   └── imageTextEditor.js        # OCR text detection, background sampling, image-text replacement
    └── ui/
        ├── dom.js                    # DOM helpers and toast notifications
        ├── home.js                   # Categorized PRO PDF Homepage
        ├── ribbon.js                 # Tabbed ribbon toolbar
        ├── viewer.js                 # Page canvases and interactive annotation overlay
        ├── panels.js                 # Thumbnails, outline, search, comments, properties, fields
        └── imageTextEditorModal.js   # Interactive Image Text Editor modal
```

---

## Important Limitations

- PRO PDF is an **original open-source replacement for common PDF workflows**, not a byte-for-byte clone of Adobe Acrobat. It does not include proprietary Adobe engines, cloud sync, DRM, or enterprise JavaScript form/e-signature servers.
- Retained Chrome verification evidence from development is stored in `rea-evidence.json`.

---

## Contributing

1. Fork the repository and create a feature branch (`git checkout -b feature/your-feature`).
2. Make your changes inside `src/` or `scripts/`.
3. Verify offline engine tests and the production bundle pass:
   ```powershell
   npm test
   npm run build
   ```
4. Commit your changes and open a Pull Request against `main`.

---

## Legal Note

Do not use this project to infringe copyrights, bypass software licensing, or impersonate Adobe. Maintain your own branding and comply with the licenses of all included third-party libraries.
