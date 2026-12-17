/* Quick switcher (Ctrl+K / Ctrl+P): jump to any page or run a command.
 * With nothing typed it lists recent pages, the previous page first —
 * so Ctrl+K, Enter flips back and forth between two pages. Start with ">" for commands only. */
const Palette = (() => {
  const $ = (id) => document.getElementById(id);
  let els = null;
  let handlers = {};  // { open(id), actions() -> [{ label, icon, keys, run }] }
  let items = [];
  let active = 0;

  function init(h) {
    handlers = h;
    els = { dlg: $('palette'), input: $('palette-input'), list: $('palette-list') };
    els.input.addEventListener('input', () => { active = 0; render(); });
    els.input.addEventListener('keydown', onKey);
    els.list.addEventListener('mousedown', (e) => e.preventDefault()); // keep typing focus
    els.list.addEventListener('click', (e) => {
      const row = e.target.closest('[data-i]');
      if (row) choose(+row.dataset.i);
    });
    els.list.addEventListener('pointermove', (e) => {
      const row = e.target.closest('[data-i]');
      if (row && +row.dataset.i !== active) { active = +row.dataset.i; markActive(false); }
    });
    els.dlg.addEventListener('click', (e) => { if (e.target === els.dlg) close(); }); // backdrop
    els.dlg.addEventListener('close', () => { els.input.value = ''; });
  }

  function open(prefill = '') {
    if (els.dlg.open) { close(); return; } // the shortcut again toggles it closed
    els.input.value = prefill;
    active = 0;
    render();
    els.dlg.showModal();
    els.input.focus();
  }

  function close() { if (els.dlg.open) els.dlg.close(); }
  const isOpen = () => !!els && els.dlg.open;

  /* ---------- matching ---------- */

  const textCache = new Map();
  function pageText(p) {
    const c = textCache.get(p.id);
    if (c && c.at === p.updatedAt) return c.text;
    const text = Util.pageText(p);
    textCache.set(p.id, { at: p.updatedAt, text });
    return text;
  }

  function mark(text, q) {
    const i = q ? text.toLowerCase().indexOf(q) : -1;
    if (i < 0) return Util.esc(text);
    return Util.esc(text.slice(0, i)) + `<mark>${Util.esc(text.slice(i, i + q.length))}</mark>` + Util.esc(text.slice(i + q.length));
  }

  function pageItem(p, q, sub) {
    const title = p.title || 'Untitled';
    return {
      icon: p.type === 'board' ? 'board' : 'note',
      html: mark(title, q),
      sub: sub || `${p.type === 'board' ? 'Board' : 'Note'} · ${Util.esc(Util.timeAgo(p.updatedAt))}`,
      tag: p.color,
      pinned: p.pinned,
      run: () => handlers.open(p.id),
    };
  }

  function build() {
    const raw = els.input.value.trim();
    const commandsOnly = raw.startsWith('>');
    const q = (commandsOnly ? raw.slice(1) : raw).trim().toLowerCase();
    const out = [];
    const current = Store.state.activeId;

    if (!commandsOnly) {
      if (!q) {
        const recent = (Store.state.recent || []).map((id) => Store.getPage(id)).filter((p) => p && p.id !== current);
        const rest = Store.state.pages.filter((p) => p.id !== current && !recent.includes(p)).sort((a, b) => b.updatedAt - a.updatedAt);
        const pages = [...recent, ...rest].slice(0, 8);
        if (pages.length) {
          out.push({ header: 'Recent pages' });
          pages.forEach((p, i) => out.push(pageItem(p, '', i === 0 && recent[0] === p ? `Previous page · ${p.type === 'board' ? 'Board' : 'Note'}` : null)));
        }
      } else {
        const scored = [];
        for (const p of Store.state.pages) {
          const title = (p.title || 'Untitled').toLowerCase();
          let score = title.startsWith(q) ? 3 : title.includes(q) ? 2 : 0;
          let sub = null;
          if (!score) {
            const text = pageText(p);
            const i = text.toLowerCase().indexOf(q);
            if (i >= 0) {
              score = 1;
              const start = Math.max(0, i - 30);
              sub = (start > 0 ? '…' : '') + mark(text.slice(start, i + q.length + 70), q);
            }
          }
          if (score) scored.push({ p, score, sub });
        }
        scored.sort((a, b) => b.score - a.score || b.p.updatedAt - a.p.updatedAt);
        if (scored.length) {
          out.push({ header: 'Pages' });
          scored.slice(0, 12).forEach((s) => out.push(pageItem(s.p, q, s.sub)));
        }
      }
    }

    const actions = handlers.actions().filter((a) => !q || a.label.toLowerCase().includes(q));
    if (actions.length) {
      out.push({ header: 'Commands' });
      (q || commandsOnly ? actions : actions.slice(0, 6)).forEach((a) => out.push({ icon: a.icon || 'command', html: mark(a.label, q), keys: a.keys, run: a.run }));
    }
    return out;
  }

  /* ---------- rendering ---------- */

  function render() {
    const rows = build();
    items = rows.filter((r) => !r.header);
    let i = 0;
    els.list.innerHTML = rows.map((r) => {
      if (r.header) return `<div class="palette-header">${Util.esc(r.header)}</div>`;
      const n = i++;
      return `<div class="palette-item" data-i="${n}" role="option">
        <span class="palette-icon"${r.tag ? ` style="--tag:${r.tag}"` : ''}>${Icons.svg(r.icon, 16)}</span>
        <span class="palette-text"><span class="palette-title">${r.html}${r.pinned ? `<span class="palette-pin">${Icons.svg('star', 12)}</span>` : ''}</span>${r.sub ? `<span class="palette-sub">${r.sub}</span>` : ''}</span>
        ${r.keys ? `<span class="palette-keys">${r.keys.split(' / ')[0].split('+').map((k) => `<kbd>${Util.esc(k)}</kbd>`).join('')}</span>` : '<span class="palette-enter">↵</span>'}
      </div>`;
    }).join('') || '<div class="palette-empty">No matches — try another word, or type &gt; for commands</div>';
    if (active >= items.length) active = Math.max(0, items.length - 1);
    markActive(true);
  }

  function markActive(scroll) {
    els.list.querySelectorAll('.palette-item').forEach((row) => {
      const on = +row.dataset.i === active;
      row.classList.toggle('active', on);
      row.setAttribute('aria-selected', on);
      if (on && scroll) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function choose(i) {
    const it = items[i];
    if (!it) return;
    close();
    it.run();
  }

  function onKey(e) {
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      if (items.length) { active = (active + 1) % items.length; markActive(true); }
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) || (e.ctrlKey && e.key === 'p' && els.input.value)) {
      e.preventDefault();
      if (items.length) { active = (active - 1 + items.length) % items.length; markActive(true); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(active);
    }
  }

  return { init, open, close, isOpen };
})();
