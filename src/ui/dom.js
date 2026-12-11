// Small DOM helpers used across the UI.

let toastTimer = null;
export function toast(message, ms = 2600, variant = '') {
  const node = document.getElementById('toast');
  if (!node) return;
  const text = String(message || '');
  const inferred = variant || (
    /fail|error|invalid|could not/i.test(text)
      ? 'error'
      : /saved|applied|exported|converted|added|updated|deleted|copied|created|flattened|reset/i.test(text)
        ? 'success'
        : 'info'
  );
  node.dataset.variant = inferred;
  node.textContent = text;
  node.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), ms);
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'checked' || key === 'disabled' || key === 'selected') node[key] = Boolean(value);
    else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function openModal({ title, body, confirmLabel = 'OK', cancelLabel = 'Cancel', onConfirm, onCancel, width }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = '';
  const backdrop = el('div', { class: 'modal-backdrop lg-modal-backdrop' });
  const modal = el('div', { class: 'modal lg-modal', role: 'dialog', 'aria-modal': 'true' });
  if (width) {
    modal.dataset.customWidth = 'true';
    modal.style.setProperty('--modal-custom-width', width);
  }
  modal.appendChild(el('h3', { text: title }));
  const bodyEl = typeof body === 'string' ? el('div', { html: body }) : body;
  modal.appendChild(bodyEl);
  const actions = el('div', { class: 'modal-actions' });
  let closed = false;
  const onEsc = e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      cancel();
    }
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onEsc, true);
    root.innerHTML = '';
  };
  const cancel = () => {
    cleanup();
    onCancel?.();
  };
  if (cancelLabel) {
    actions.appendChild(el('button', { class: 'btn', type: 'button', text: cancelLabel, onclick: cancel }));
  }
  const confirmBtn = el('button', {
    class: 'btn primary', type: 'button', text: confirmLabel,
    onclick: async () => {
      const result = await onConfirm?.(bodyEl);
      if (result !== false) cleanup();
    }
  });
  actions.appendChild(confirmBtn);
  modal.appendChild(actions);
  backdrop.appendChild(modal);
  backdrop.addEventListener('pointerdown', e => { if (e.target === backdrop) cancel(); });
  modal.addEventListener('focusin', e => {
    const target = e.target;
    if (target && /INPUT|SELECT|TEXTAREA/.test(target.tagName)) {
      setTimeout(() => target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), 120);
    }
  });
  window.addEventListener('keydown', onEsc, true);
  root.appendChild(backdrop);
  const first = bodyEl.querySelector('input,select,textarea,button');
  first?.focus();
  return { body: bodyEl, close: cleanup };
}

export function showPrompt(title, label, defaultValue = '') {
  return new Promise(resolve => {
    const input = el('input', { type: 'text', value: defaultValue });
    openModal({
      title,
      body: el('div', {}, [el('label', { text: label }), input]),
      onConfirm: () => resolve(input.value),
      onCancel: () => resolve(null)
    });
  });
}

export function showConfirm(title, message) {
  return new Promise(resolve => {
    openModal({
      title,
      body: el('p', { class: 'modal-note', text: message }),
      confirmLabel: 'Confirm',
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false)
    });
  });
}

export function fileToBytes(file) {
  return file.arrayBuffer().then(buf => new Uint8Array(buf));
}

export function dataUrlToBytes(dataUrl) {
  const [meta, base64] = dataUrl.split(',');
  const mime = meta.match(/:(.*?);/)?.[1] || 'application/octet-stream';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, mime };
}

export function bytesToDataUrl(bytes, mime = 'image/png') {
  const blob = new Blob([bytes.slice()], { type: mime });
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}
