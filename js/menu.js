/* Right-click menus / small popovers, and hover tooltips that show shortcuts.
 *
 * Menu.show(x, y, items) — items:
 *   { label, icon, keys, run, disabled, danger, checked }
 *   '-'                                   separator
 *   { swatches: [hex|null…], current, run(color) }   colour row
 *
 * Tooltips: any element with data-tip="Text" (and optional data-keys="Ctrl+K",
 * data-tip-pos="right|top|left") gets a tooltip on hover.
 */
const Menu = (() => {
  let el = null;
  let items = [];
  let active = -1;

  function host() { return document.querySelector('dialog[open]') || document.body; }

  function init() {
    el = document.createElement('div');
    el.className = 'menu';
    el.hidden = true;
    el.setAttribute('role', 'menu');
    document.body.appendChild(el);

    el.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-swatch]');
      if (sw) {
        const item = items[+sw.closest('[data-i]').dataset.i];
        close();
        item.run(sw.dataset.swatch || null);
        return;
      }
      const row = e.target.closest('.menu-item[data-i]');
      if (!row || row.classList.contains('disabled')) return;
      const item = items[+row.dataset.i];
      close();
      item.run();
    });
    el.addEventListener('pointermove', (e) => {
      const row = e.target.closest('.menu-item[data-i]');
      if (row) setActive(+row.dataset.i);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // Keep focus and the text selection where they were (e.g. the note being highlighted).
    el.addEventListener('mousedown', (e) => e.preventDefault());

    document.addEventListener('pointerdown', (e) => { if (!el.hidden && !el.contains(e.target)) close(); }, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    document.addEventListener('wheel', () => close(), { passive: true, capture: true });
  }

  function onKey(e) {
    if (el.hidden) return;
    const usable = items.map((it, i) => (it.label && !it.disabled ? i : -1)).filter((i) => i >= 0);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      if (!usable.length) return;
      const pos = usable.indexOf(active);
      const next = e.key === 'ArrowDown' ? usable[(pos + 1) % usable.length] : usable[(pos - 1 + usable.length) % usable.length];
      setActive(next);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault(); e.stopPropagation();
      const item = items[active];
      close();
      item.run();
    } else {
      e.stopPropagation(); // don't let shortcuts fire behind an open menu
      if (e.key.length === 1 || e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Tab') e.preventDefault();
    }
  }

  function setActive(i) {
    active = i;
    el.querySelectorAll('.menu-item').forEach((r) => r.classList.toggle('active', +r.dataset.i === i));
  }

  function itemHTML(it, i) {
    if (it === '-') return '<div class="menu-sep"></div>';
    if (it.swatches) {
      return `<div class="menu-swatches" data-i="${i}">${it.swatches.map((c) =>
        `<button type="button" class="swatch${(c || '') === (it.current || '') ? ' active' : ''}${c ? '' : ' none'}" data-swatch="${c || ''}" style="--c:${c || 'transparent'}" title="${c ? c : 'None'}"></button>`).join('')}</div>`;
    }
    if (it.header) return `<div class="menu-header">${Util.esc(it.header)}</div>`;
    return `<div class="menu-item${it.disabled ? ' disabled' : ''}${it.danger ? ' danger' : ''}" data-i="${i}" role="menuitem">
      <span class="menu-icon">${it.checked ? Icons.svg('check', 15) : it.icon ? Icons.svg(it.icon, 15) : ''}</span>
      <span class="menu-label">${Util.esc(it.label)}</span>
      ${it.keys ? `<span class="menu-keys">${Util.esc(it.keys)}</span>` : ''}
    </div>`;
  }

  function show(x, y, list) {
    items = list.filter(Boolean);
    // drop leading/trailing/double separators
    items = items.filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'));
    el.innerHTML = items.map(itemHTML).join('');
    if (el.parentElement !== host()) host().appendChild(el);
    el.hidden = false;
    active = -1;
    const r = el.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - r.width - 8);
    const top = y + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height) : y;
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${top}px`;
  }

  /** Show a menu under (or beside) an element. */
  function showAt(anchor, list) {
    const r = anchor.getBoundingClientRect();
    show(r.left, r.bottom + 6, list);
  }

  function close() { if (el && !el.hidden) { el.hidden = true; items = []; } }
  const isOpen = () => !!el && !el.hidden;

  return { init, show, showAt, close, isOpen };
})();

const Tooltip = (() => {
  let tip = null;
  let timer = null;
  let current = null;

  function init() {
    tip = document.createElement('div');
    tip.className = 'tooltip';
    tip.hidden = true;
    document.body.appendChild(tip);
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const t = e.target.closest ? e.target.closest('[data-tip]') : null;
      if (t === current) return;
      hide();
      if (!t) return;
      current = t;
      timer = setTimeout(() => show(t), 380);
    });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    // Give icon buttons an accessible name from their tooltip.
    document.querySelectorAll('[data-tip]').forEach((b) => { if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', b.dataset.tip); });
  }

  function show(t) {
    if (!t.isConnected) return;
    const keys = t.dataset.keys ? t.dataset.keys.split(' / ').map((k) => `<kbd>${Util.esc(k)}</kbd>`).join(' or ') : '';
    tip.innerHTML = `<span>${Util.esc(t.dataset.tip)}</span>${keys ? `<span class="tooltip-keys">${keys}</span>` : ''}`;
    const host = document.querySelector('dialog[open]') || document.body;
    if (tip.parentElement !== host) host.appendChild(tip);
    tip.hidden = false;
    const r = t.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x, y;
    switch (t.dataset.tipPos) {
      case 'right': x = r.right + 8; y = r.top + r.height / 2 - h / 2; break;
      case 'left': x = r.left - w - 8; y = r.top + r.height / 2 - h / 2; break;
      case 'top': x = r.left + r.width / 2 - w / 2; y = r.top - h - 8; break;
      default: x = r.left + r.width / 2 - w / 2; y = r.bottom + 8;
    }
    tip.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 6))}px`;
    tip.style.top = `${Math.max(6, Math.min(y, window.innerHeight - h - 6))}px`;
  }

  function hide() {
    clearTimeout(timer);
    current = null;
    if (tip) tip.hidden = true;
  }

  return { init, hide };
})();
