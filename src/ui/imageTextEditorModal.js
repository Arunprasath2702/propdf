// Interactive visual Image Text Editor modal (OCR detection + in-place text replacement & export).
import { state, Tool, set, setTool, setStatus, setActiveView } from '../core/state.js';
import {
  recognizeImageText, renderEditedImageToCanvas, createSearchablePdfFromEditedImage, sampleRegionColors
} from '../core/imageTextEditor.js';
import { downloadBytes } from '../core/pdfLibEditor.js';
import { recordFileModification } from '../core/fileHistory.js';
import { el, openModal, toast } from './dom.js';

export function openImageTextEditorModal({ onOpenPdfBytes } = {}) {
  let baseImage = null;
  let sourceName = 'edited-image';
  let regions = [];
  let selectedId = null;
  let addBoxMode = false;
  let ocrBusy = false;

  const rootBody = el('div', { class: 'ite-shell' });

  // Top action bar
  const fileInput = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const btnUpload = el('button', { class: 'btn small primary', type: 'button', text: 'Upload Image' });
  const btnFromPdf = el('button', {
    class: `btn small ${state.pdfjsDoc ? '' : 'hidden'}`,
    type: 'button',
    text: `Use PDF Page ${state.currentPage || 1}`
  });
  const btnOcr = el('button', { class: 'btn small', type: 'button', text: 'Detect Text (OCR)', disabled: true });
  const btnAddBox = el('button', { class: 'btn small', type: 'button', text: '+ Add Text Box', disabled: true });
  const btnCopyAll = el('button', { class: 'btn small', type: 'button', text: 'Copy OCR Text', disabled: true });
  const statusEl = el('span', { class: 'ite-status', text: 'Upload an image or load the current PDF page to edit text.' });

  const toolbar = el('div', { class: 'ite-toolbar' }, [
    fileInput, btnUpload, btnFromPdf, btnOcr, btnAddBox, btnCopyAll, statusEl
  ]);

  // Stage (canvas + region boxes)
  const canvas = el('canvas', { class: 'ite-canvas' });
  const overlay = el('div', { class: 'ite-overlay' });
  const stageWrap = el('div', { class: 'ite-stage-wrap hidden' }, [canvas, overlay]);
  const emptyPrompt = el('div', { class: 'ite-empty' }, [
    el('p', { text: 'Drop an image here, click "Upload Image", or load a PDF page.' }),
    el('button', { class: 'btn primary', type: 'button', text: 'Choose Image', onclick: () => fileInput.click() })
  ]);
  const stageArea = el('div', { class: 'ite-stage' }, [emptyPrompt, stageWrap]);

  // Right inspector
  const inspectorHost = el('div', { class: 'ite-inspector-fields' });
  const regionsListHost = el('div', { class: 'ite-regions-list' });
  const sidebar = el('div', { class: 'ite-sidebar' }, [
    el('div', { class: 'ite-side-title', text: 'Text Region Inspector' }),
    inspectorHost,
    el('div', { class: 'ite-side-title', style: { marginTop: '12px' }, text: 'Detected / Edited Text' }),
    regionsListHost
  ]);

  // Export footer inside body
  const btnDownloadImg = el('button', { class: 'btn small', type: 'button', text: 'Download PNG', disabled: true });
  const btnInsertPdf = el('button', {
    class: `btn small ${state.pdfLibDoc ? '' : 'hidden'}`,
    type: 'button',
    text: 'Place on PDF Page',
    disabled: true
  });
  const btnSearchablePdf = el('button', { class: 'btn small accent', type: 'button', text: 'Save Searchable PDF', disabled: true });
  const footerBar = el('div', { class: 'ite-footer' }, [
    btnDownloadImg, btnInsertPdf, btnSearchablePdf
  ]);

  const workspace = el('div', { class: 'ite-workspace' }, [stageArea, sidebar]);
  rootBody.append(toolbar, workspace, footerBar);

  const modalHandle = openModal({
    title: 'Image Text Editor (OCR & Replace)',
    width: 'min(1140px, 95vw)',
    body: rootBody,
    confirmLabel: 'Done',
    cancelLabel: null
  });

  function getSelected() {
    return regions.find(r => r.id === selectedId) || null;
  }

  function redrawCanvas() {
    if (!baseImage) return;
    renderEditedImageToCanvas(baseImage, regions, canvas);
    overlay.style.width = `${canvas.clientWidth}px`;
    overlay.style.height = `${canvas.clientHeight}px`;
    renderOverlayBoxes();
  }

  function renderOverlayBoxes() {
    overlay.innerHTML = '';
    if (!baseImage) return;
    const natW = baseImage.naturalWidth || baseImage.width || 1;
    const natH = baseImage.naturalHeight || baseImage.height || 1;
    const scaleX = (canvas.clientWidth || natW) / natW;
    const scaleY = (canvas.clientHeight || natH) / natH;

    overlay.classList.toggle('add-mode', addBoxMode);

    for (const r of regions) {
      const box = el('div', {
        class: `ite-box ${r.id === selectedId ? 'selected' : ''} ${r.edited || r.isNew ? 'edited' : ''}`,
        style: {
          left: `${r.x * scaleX}px`,
          top: `${r.y * scaleY}px`,
          width: `${Math.max(10, r.width * scaleX)}px`,
          height: `${Math.max(10, r.height * scaleY)}px`
        },
        title: r.text || '(erased)'
      });

      box.addEventListener('pointerdown', e => {
        if (addBoxMode) return;
        e.stopPropagation();
        selectedId = r.id;
        renderOverlayBoxes();
        renderInspector();
        renderRegionsList();
        startDragRegion(r, scaleX, scaleY, e);
      });

      if (r.id === selectedId) {
        const handle = el('div', { class: 'ite-resize-se' });
        handle.addEventListener('pointerdown', e => {
          e.stopPropagation();
          e.preventDefault();
          startResizeRegion(r, scaleX, scaleY, e);
        });
        box.appendChild(handle);
      }
      overlay.appendChild(box);
    }
  }

  function startDragRegion(r, scaleX, scaleY, e) {
    const start = { cx: e.clientX, cy: e.clientY, x: r.x, y: r.y };
    let moved = false;
    const onMove = ev => {
      const dx = (ev.clientX - start.cx) / scaleX;
      const dy = (ev.clientY - start.cy) / scaleY;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (!moved) return;
      r.x = Math.max(0, start.x + dx);
      r.y = Math.max(0, start.y + dy);
      r.edited = true;
      redrawCanvas();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      if (moved) renderRegionsList();
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  }

  function startResizeRegion(r, scaleX, scaleY, e) {
    const start = { cx: e.clientX, cy: e.clientY, w: r.width, h: r.height };
    let resized = false;
    const onMove = ev => {
      const dx = (ev.clientX - start.cx) / scaleX;
      const dy = (ev.clientY - start.cy) / scaleY;
      if (!resized && Math.abs(dx) + Math.abs(dy) > 2) resized = true;
      if (!resized) return;
      r.width = Math.max(16, start.w + dx);
      r.height = Math.max(12, start.h + dy);
      r.edited = true;
      redrawCanvas();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  }

  // Draw new box on overlay when addBoxMode is active
  let drawNew = null;
  let drawPreview = null;
  overlay.addEventListener('pointerdown', e => {
    if (!addBoxMode || !baseImage) return;
    const rect = overlay.getBoundingClientRect();
    const natW = baseImage.naturalWidth || baseImage.width || 1;
    const natH = baseImage.naturalHeight || baseImage.height || 1;
    const scaleX = (canvas.clientWidth || natW) / natW;
    const scaleY = (canvas.clientHeight || natH) / natH;
    drawNew = {
      x0: (e.clientX - rect.left) / scaleX,
      y0: (e.clientY - rect.top) / scaleY,
      scaleX, scaleY, rect
    };
    drawPreview = el('div', { class: 'ite-box selected' });
    overlay.appendChild(drawPreview);
    overlay.setPointerCapture?.(e.pointerId);
  });

  overlay.addEventListener('pointermove', e => {
    if (!drawNew || !drawPreview) return;
    const x1 = (e.clientX - drawNew.rect.left) / drawNew.scaleX;
    const y1 = (e.clientY - drawNew.rect.top) / drawNew.scaleY;
    const x = Math.min(drawNew.x0, x1);
    const y = Math.min(drawNew.y0, y1);
    const w = Math.abs(x1 - drawNew.x0);
    const h = Math.abs(y1 - drawNew.y0);
    Object.assign(drawPreview.style, {
      left: `${x * drawNew.scaleX}px`,
      top: `${y * drawNew.scaleY}px`,
      width: `${w * drawNew.scaleX}px`,
      height: `${h * drawNew.scaleY}px`
    });
  });

  overlay.addEventListener('pointerup', e => {
    if (!drawNew) return;
    const x1 = (e.clientX - drawNew.rect.left) / drawNew.scaleX;
    const y1 = (e.clientY - drawNew.rect.top) / drawNew.scaleY;
    const x = Math.max(0, Math.min(drawNew.x0, x1));
    const y = Math.max(0, Math.min(drawNew.y0, y1));
    const width = Math.max(80, Math.abs(x1 - drawNew.x0));
    const height = Math.max(26, Math.abs(y1 - drawNew.y0));
    drawPreview?.remove();
    drawPreview = null;
    drawNew = null;

    const sample = getBaseImageData();
    const colors = sample ? sampleRegionColors(sample, { x, y, width, height }) : { bgColor: '#ffffff', textColor: '#111111' };
    const created = {
      id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      x, y, width, height,
      originalText: '',
      text: 'New text',
      fontSize: Math.max(12, Math.min(48, Math.round(height * 0.7))),
      fontFamily: 'sans-serif',
      bold: false,
      italic: false,
      align: 'left',
      bgColor: colors.bgColor,
      textColor: colors.textColor,
      maskOriginal: true,
      edited: true,
      isNew: true
    };
    regions.push(created);
    selectedId = created.id;
    addBoxMode = false;
    btnAddBox.classList.remove('accent');
    redrawCanvas();
    renderInspector();
    renderRegionsList();
  });

  function renderInspector() {
    inspectorHost.innerHTML = '';
    const r = getSelected();
    if (!r) {
      inspectorHost.appendChild(el('p', {
        class: 'modal-note',
        text: regions.length
          ? 'Click any highlighted text box on the image or list below to edit or erase it.'
          : 'Run "Detect Text (OCR)" or click "+ Add Text Box" to edit text.'
      }));
      return;
    }

    const ta = el('textarea', { rows: 3, placeholder: 'Leave empty with Cover checked to erase' });
    ta.value = r.text;
    ta.addEventListener('input', () => {
      r.text = ta.value;
      r.edited = true;
      redrawCanvas();
      renderRegionsList();
    });

    const sizeIn = el('input', { type: 'number', min: 6, max: 200, value: r.fontSize });
    sizeIn.addEventListener('input', () => {
      r.fontSize = Math.max(6, Number(sizeIn.value) || 12);
      r.edited = true;
      redrawCanvas();
    });

    const familySel = el('select', {}, [
      el('option', { value: 'sans-serif', text: 'Sans-Serif' }),
      el('option', { value: 'serif', text: 'Serif' }),
      el('option', { value: 'mono', text: 'Monospace' })
    ]);
    familySel.value = r.fontFamily || 'sans-serif';
    familySel.addEventListener('change', () => {
      r.fontFamily = familySel.value;
      r.edited = true;
      redrawCanvas();
    });

    const alignSel = el('select', {}, [
      el('option', { value: 'left', text: 'Left' }),
      el('option', { value: 'center', text: 'Center' }),
      el('option', { value: 'right', text: 'Right' })
    ]);
    alignSel.value = r.align || 'left';
    alignSel.addEventListener('change', () => {
      r.align = alignSel.value;
      r.edited = true;
      redrawCanvas();
    });

    const btnBold = el('button', {
      type: 'button',
      class: `btn small ${r.bold ? 'accent' : ''}`,
      text: 'B',
      onclick: () => { r.bold = !r.bold; r.edited = true; btnBold.classList.toggle('accent', r.bold); redrawCanvas(); }
    });
    const btnItalic = el('button', {
      type: 'button',
      class: `btn small ${r.italic ? 'accent' : ''}`,
      text: 'I',
      onclick: () => { r.italic = !r.italic; r.edited = true; btnItalic.classList.toggle('accent', r.italic); redrawCanvas(); }
    });

    const fgColor = el('input', { type: 'color', value: r.textColor || '#111111' });
    fgColor.addEventListener('input', () => { r.textColor = fgColor.value; r.edited = true; redrawCanvas(); });

    const bgColor = el('input', { type: 'color', value: r.bgColor && r.bgColor !== 'transparent' ? r.bgColor : '#ffffff' });
    bgColor.addEventListener('input', () => { r.bgColor = bgColor.value; r.edited = true; redrawCanvas(); });

    const maskCheck = el('input', { type: 'checkbox', checked: r.maskOriginal !== false });
    maskCheck.addEventListener('change', () => { r.maskOriginal = maskCheck.checked; r.edited = true; redrawCanvas(); });

    const btnReset = el('button', {
      type: 'button',
      class: 'btn small',
      text: 'Reset',
      onclick: () => {
        if (r.isNew) {
          regions = regions.filter(x => x.id !== r.id);
          selectedId = null;
        } else {
          r.text = r.originalText;
          r.edited = false;
        }
        redrawCanvas();
        renderInspector();
        renderRegionsList();
      }
    });

    const btnErase = el('button', {
      type: 'button',
      class: 'btn small danger',
      text: 'Erase text',
      onclick: () => {
        r.text = '';
        r.maskOriginal = true;
        r.edited = true;
        ta.value = '';
        redrawCanvas();
        renderRegionsList();
      }
    });

    inspectorHost.append(
      el('label', { text: 'Text' }), ta,
      el('div', { class: 'ite-row' }, [
        el('div', { style: { flex: '1' } }, [el('label', { text: 'Size' }), sizeIn]),
        el('div', { style: { flex: '1.4' } }, [el('label', { text: 'Font' }), familySel])
      ]),
      el('div', { class: 'ite-row', style: { marginTop: '6px' } }, [
        el('div', { style: { flex: '1' } }, [el('label', { text: 'Align' }), alignSel]),
        el('div', { style: { display: 'flex', gap: '5px', alignItems: 'flex-end' } }, [btnBold, btnItalic])
      ]),
      el('div', { class: 'ite-row', style: { marginTop: '6px' } }, [
        el('div', { style: { flex: '1' } }, [el('label', { text: 'Text color' }), fgColor]),
        el('div', { style: { flex: '1' } }, [el('label', { text: 'Mask color' }), bgColor])
      ]),
      el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px' } }, [
        maskCheck, ' Cover original text behind box'
      ]),
      el('div', { class: 'ite-row', style: { marginTop: '8px' } }, [btnReset, btnErase])
    );
  }

  function renderRegionsList() {
    regionsListHost.innerHTML = '';
    if (!regions.length) {
      regionsListHost.appendChild(el('p', { class: 'modal-note', text: 'No text regions yet.' }));
      return;
    }
    for (const r of regions) {
      const preview = r.text.trim() ? r.text : '(Erased region)';
      regionsListHost.appendChild(el('button', {
        type: 'button',
        class: `ite-region-item ${r.id === selectedId ? 'active' : ''} ${r.edited || r.isNew ? 'edited' : ''}`,
        onclick: () => {
          selectedId = r.id;
          renderOverlayBoxes();
          renderInspector();
          renderRegionsList();
        }
      }, [
        el('span', { class: 'ite-region-text', text: preview }),
        el('small', { text: r.isNew ? 'New' : (r.edited ? 'Edited' : `${r.confidence || 0}%`) })
      ]));
    }
  }

  function getBaseImageData() {
    if (!baseImage) return null;
    const tmp = document.createElement('canvas');
    tmp.width = baseImage.naturalWidth || baseImage.width || 1;
    tmp.height = baseImage.naturalHeight || baseImage.height || 1;
    const tctx = tmp.getContext('2d');
    tctx.drawImage(baseImage, 0, 0);
    return tctx.getImageData(0, 0, tmp.width, tmp.height);
  }

  async function runOcr() {
    if (!baseImage || ocrBusy) return;
    ocrBusy = true;
    btnOcr.disabled = true;
    statusEl.textContent = 'Starting OCR engine…';
    try {
      const tmp = document.createElement('canvas');
      tmp.width = baseImage.naturalWidth || baseImage.width || 1;
      tmp.height = baseImage.naturalHeight || baseImage.height || 1;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(baseImage, 0, 0);
      const imageData = tctx.getImageData(0, 0, tmp.width, tmp.height);

      const res = await recognizeImageText(tmp, {
        imageData,
        onProgress: m => {
          if (m?.status) {
            const pct = typeof m.progress === 'number' ? ` ${Math.round(m.progress * 100)}%` : '';
            statusEl.textContent = `${m.status}${pct}`;
          }
        }
      });
      const customBoxes = regions.filter(r => r.isNew);
      regions = [...res.regions, ...customBoxes];
      selectedId = regions[0]?.id || null;
      btnCopyAll.disabled = !res.text;
      statusEl.textContent = `Detected ${res.regions.length} text line(s). Click any box to edit.`;
      redrawCanvas();
      renderInspector();
      renderRegionsList();
    } catch (err) {
      console.error(err);
      statusEl.textContent = `OCR error: ${err.message}`;
      toast(`OCR failed: ${err.message}`);
    } finally {
      ocrBusy = false;
      btnOcr.disabled = false;
    }
  }

  function loadImageFromUrl(url, name = 'image') {
    const img = new Image();
    img.onload = () => {
      baseImage = img;
      sourceName = name.replace(/\.[^.]+$/, '') || 'image';
      regions = [];
      selectedId = null;
      emptyPrompt.classList.add('hidden');
      stageWrap.classList.remove('hidden');
      btnOcr.disabled = false;
      btnAddBox.disabled = false;
      btnDownloadImg.disabled = false;
      btnInsertPdf.disabled = !state.pdfLibDoc;
      btnSearchablePdf.disabled = false;
      redrawCanvas();
      renderInspector();
      renderRegionsList();
      runOcr();
    };
    img.src = url;
  }

  btnUpload.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => loadImageFromUrl(reader.result, f.name);
    reader.readAsDataURL(f);
    fileInput.value = '';
  });

  stageArea.addEventListener('dragover', e => { e.preventDefault(); stageArea.style.outline = '2px dashed var(--accent)'; });
  stageArea.addEventListener('dragleave', () => { stageArea.style.outline = ''; });
  stageArea.addEventListener('drop', e => {
    e.preventDefault();
    stageArea.style.outline = '';
    const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/'));
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => loadImageFromUrl(reader.result, f.name);
    reader.readAsDataURL(f);
  });

  btnFromPdf.addEventListener('click', async () => {
    if (!state.pdfjsDoc) return;
    statusEl.textContent = `Rendering PDF page ${state.currentPage}…`;
    const { renderThumbnail } = await import('../core/pdfjsEngine.js');
    const c = await renderThumbnail(state.pdfjsDoc, state.currentPage || 1, 1400);
    loadImageFromUrl(c.toDataURL('image/png'), `${state.fileName}-page-${state.currentPage || 1}`);
  });

  btnOcr.addEventListener('click', runOcr);
  btnAddBox.addEventListener('click', () => {
    addBoxMode = !addBoxMode;
    btnAddBox.classList.toggle('accent', addBoxMode);
    renderOverlayBoxes();
    statusEl.textContent = addBoxMode ? 'Drag on the image to draw a new text box.' : 'Click a box to edit.';
  });

  btnCopyAll.addEventListener('click', async () => {
    const text = regions.map(r => r.text).filter(Boolean).join('\n');
    if (!text) return toast('No text to copy');
    await navigator.clipboard?.writeText(text);
    toast('Extracted text copied');
  });

  btnDownloadImg.addEventListener('click', () => {
    if (!baseImage) return;
    redrawCanvas();
    const outName = `${sourceName}-edited.png`;
    canvas.toBlob(blob => {
      if (blob) {
        blob.arrayBuffer().then(buf => recordFileModification({
          fileName: outName,
          bytes: new Uint8Array(buf),
          numPages: 1,
          actionLabel: 'OCR Edited Image',
          fileType: 'image',
          mime: 'image/png'
        }));
      }
    }, 'image/png');
    const a = el('a', { href: canvas.toDataURL('image/png'), download: outName });
    document.body.appendChild(a); a.click(); a.remove();
    toast(`Downloaded ${outName}`);
  });

  btnInsertPdf.addEventListener('click', () => {
    if (!baseImage || !state.pdfLibDoc) return;
    redrawCanvas();
    set({ overlayImage: canvas.toDataURL('image/png') });
    setActiveView('workspace');
    setTool(Tool.IMAGE);
    modalHandle.close();
    toast('Click on a PDF page to place the edited image');
  });

  btnSearchablePdf.addEventListener('click', async () => {
    if (!baseImage) return;
    redrawCanvas();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const pngBytes = new Uint8Array(await blob.arrayBuffer());
    const pdfBytes = await createSearchablePdfFromEditedImage(pngBytes, canvas.width, canvas.height, regions);
    const outName = `${sourceName}-ocr.pdf`;
    await downloadBytes(pdfBytes, outName);
    if (onOpenPdfBytes) await onOpenPdfBytes(pdfBytes, outName);
    modalHandle.close();
    setStatus(`Created searchable PDF ${outName}`);
    toast(`Saved ${outName}`);
  });

  const resizeObserver = new ResizeObserver(() => {
    if (baseImage) {
      overlay.style.width = `${canvas.clientWidth}px`;
      overlay.style.height = `${canvas.clientHeight}px`;
      renderOverlayBoxes();
    }
  });
  resizeObserver.observe(canvas);
}
