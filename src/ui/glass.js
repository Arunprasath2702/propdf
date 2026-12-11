// Reusable Liquid Glass UI Component Library for PRO PDF.
import { el, openModal, toast } from './dom.js';

export function GlassTooltip(node, text) {
  if (!node || !text) return node;
  node.setAttribute('title', text);
  if (!node.getAttribute('aria-label')) node.setAttribute('aria-label', text);
  node.dataset.tooltip = text;
  return node;
}

export function GlassButton({
  label,
  variant = 'default', // 'default' | 'primary' | 'accent' | 'danger' | 'ghost'
  size = 'md',         // 'sm' | 'md' | 'lg'
  icon = null,
  tooltip = '',
  disabled = false,
  onClick,
  attrs = {}
} = {}) {
  const cls = [
    'lg-btn',
    'btn',
    variant !== 'default' ? variant : '',
    size === 'sm' ? 'small' : size === 'lg' ? 'large' : ''
  ].filter(Boolean).join(' ');

  const children = [];
  if (icon) children.push(el('span', { class: 'lg-btn-icon', 'aria-hidden': 'true', text: icon }));
  if (label) children.push(el('span', { class: 'lg-btn-label', text: label }));

  const btn = el('button', {
    type: 'button',
    class: cls,
    disabled,
    onclick: onClick,
    ...attrs
  }, children);
  if (tooltip) GlassTooltip(btn, tooltip);
  return btn;
}

export function GlassPanel({ className = '', elevated = false, children = [], attrs = {} } = {}) {
  return el('section', {
    class: `lg-panel ${elevated ? 'lg-panel-elevated' : ''} ${className}`.trim(),
    ...attrs
  }, children);
}

export function GlassCard({
  icon,
  title,
  description,
  category = '',
  badge = '',
  accent = '#C8B96B',
  compact = false,
  onClick
} = {}) {
  const iconBox = el('span', {
    class: 'tool-card-icon lg-card-icon',
    style: { '--card-accent': accent },
    'aria-hidden': 'true',
    text: icon || '•'
  });

  const metaRow = (category || badge)
    ? el('span', { class: 'lg-card-meta' }, [
      category ? el('span', { class: 'lg-card-category', text: category }) : null,
      badge ? el('span', { class: 'lg-card-badge', text: badge }) : null
    ])
    : null;

  return el('button', {
    type: 'button',
    class: `tool-card lg-card ${compact ? 'mobile-tool-card' : ''}`.trim(),
    onclick: onClick
  }, [
    iconBox,
    el('span', { class: 'tool-card-body lg-card-body' }, [
      el('span', { class: 'lg-card-head' }, [
        el('strong', { text: title }),
        metaRow
      ]),
      description ? el('span', { class: 'tool-card-desc', text: description }) : null
    ])
  ]);
}

export function GlassSearch({
  id = '',
  value = '',
  placeholder = 'Search tools, features, or shortcuts…',
  shortcutHint = 'Ctrl+K',
  onInput,
  onClear,
  onKeyDown,
  trailingAction = null
} = {}) {
  const input = el('input', {
    ...(id ? { id } : {}),
    class: 'lg-search-input',
    type: 'search',
    autocomplete: 'off',
    'aria-label': placeholder,
    placeholder,
    value
  });

  const clearBtn = el('button', {
    type: 'button',
    class: `icon-btn lg-search-clear ${value ? '' : 'hidden'}`,
    title: 'Clear search',
    'aria-label': 'Clear search',
    text: '✕',
    onclick: () => {
      input.value = '';
      clearBtn.classList.add('hidden');
      onInput?.('');
      onClear?.();
      input.focus();
    }
  });

  input.addEventListener('input', () => {
    clearBtn.classList.toggle('hidden', !input.value);
    onInput?.(input.value);
  });
  if (onKeyDown) input.addEventListener('keydown', onKeyDown);

  const root = el('div', { class: 'lg-search' }, [
    el('span', { class: 'lg-search-icon', 'aria-hidden': 'true', text: '⌕' }),
    input,
    clearBtn,
    shortcutHint ? el('kbd', { class: 'lg-kbd', text: shortcutHint }) : null,
    trailingAction
  ]);

  return { root, input, clearBtn };
}

/**
 * Updates a sliding CSS indicator inside a tab container (transform + width).
 */
export function updateSlidingIndicator(container, activeSelector = '.active', indicatorClass = 'lg-tab-indicator') {
  if (!container) return;
  let indicator = container.querySelector(`.${indicatorClass}`);
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = indicatorClass;
    indicator.setAttribute('aria-hidden', 'true');
    container.prepend(indicator);
  }
  const active = container.querySelector(activeSelector);
  if (!active || active.offsetParent === null) {
    indicator.style.opacity = '0';
    return;
  }
  indicator.style.opacity = '1';
  indicator.style.width = `${active.offsetWidth}px`;
  indicator.style.height = `${active.offsetHeight}px`;
  indicator.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
}

export function GlassTabNavigation(container, { activeSelector = '.active', onSelect } = {}) {
  if (!container) return { refresh: () => {} };
  const refresh = () => requestAnimationFrame(() => updateSlidingIndicator(container, activeSelector));
  container.addEventListener('click', e => {
    const item = e.target.closest('button');
    if (!item || !container.contains(item)) return;
    onSelect?.(item);
    refresh();
  });
  window.addEventListener('resize', refresh);
  refresh();
  return { refresh };
}

export function GlassNavigation(headerEl) {
  return {
    el: headerEl,
    syncIndicator: (tabContainer) => updateSlidingIndicator(tabContainer, '.tab.active')
  };
}

export function GlassToolbar(children = [], attrs = {}) {
  return el('div', { class: 'lg-toolbar', ...attrs }, children);
}

export function GlassSidebar(sidebarEl) {
  return {
    el: sidebarEl,
    setCollapsed(collapsed) {
      sidebarEl?.classList.toggle('collapsed', Boolean(collapsed));
    }
  };
}

export function GlassDropdown({ anchor, items = [] } = {}) {
  const menu = el('div', { class: 'lg-dropdown context-menu', role: 'menu' });
  for (const item of items) {
    menu.appendChild(el('button', {
      type: 'button',
      role: 'menuitem',
      text: item.label,
      onclick: () => {
        close();
        item.onSelect?.();
      }
    }));
  }
  const close = () => {
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('keydown', onEsc, true);
    menu.remove();
  };
  const onOutside = e => {
    if (!menu.contains(e.target) && (!anchor || !anchor.contains(e.target))) close();
  };
  const onEsc = e => {
    if (e.key === 'Escape') close();
  };
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 210))}px`;
    menu.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 180)}px`;
  }
  document.body.appendChild(menu);
  setTimeout(() => {
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('keydown', onEsc, true);
  }, 0);
  return { menu, close };
}

export function GlassModal(options) {
  return openModal(options);
}

export function GlassNotification(message, type = 'info', ms = 2800) {
  const node = document.getElementById('toast');
  if (node) node.dataset.variant = type;
  toast(message, ms);
}
