/* "All pages": every note and board as a card.
 * Click selects a card, Enter / double-click opens it, Backspace deletes it, P pins it. */
const Home = (() => {
  const $ = (id) => document.getElementById(id);
  const SORTS = { edited: 'Last edited', created: 'Newest first', title: 'Title A–Z' };

  let els = null;
  let handlers = {};   // { open(id), remove(id), pin(id), menu(id, x, y), newPage(type) }
  let filter = 'all';
  let sort = 'edited';
  let query = '';
  let selectedId = null;

  function init(h) {
    handlers = h;
    els = {
      view: $('home-view'), grid: $('home-grid'), sub: $('home-sub'), search: $('home-search'),
      filter: $('home-filter'), sort: $('home-sort'), sortLabel: $('home-sort-label'), scroll: $('home-scroll'),
    };

    els.search.addEventListener('input', () => { query = els.search.value.trim().toLowerCase(); render(); });
    els.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (els.search.value) { els.search.value = ''; query = ''; render(); } else els.search.blur();
      } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
        const first = els.grid.querySelector('.card[data-id]');
        if (!first) return;
        e.preventDefault();
        if (e.key === 'Enter') handlers.open(first.dataset.id); else focusCard(first.dataset.id);
      }
    });
    els.filter.addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      filter = b.dataset.filter;
      render();
    });
    els.sort.addEventListener('click', () => Menu.showAt(els.sort, Object.entries(SORTS).map(([k, label]) => ({
      label, checked: sort === k, run: () => { sort = k; render(); },
    }))));

    els.grid.addEventListener('click', onClick);
    els.grid.addEventListener('dblclick', (e) => {
      const c = e.target.closest('.card[data-id]');
      if (c && !e.target.closest('button')) handlers.open(c.dataset.id);
    });
    els.grid.addEventListener('keydown', onKey);
    els.grid.addEventListener('contextmenu', (e) => {
      const c = e.target.closest('.card[data-id]');
      if (!c) return;
      e.preventDefault();
      focusCard(c.dataset.id);
      handlers.menu(c.dataset.id, e.clientX, e.clientY);
    });
    els.scroll.addEventListener('mousedown', (e) => {
      if (e.target === els.scroll || e.target === els.grid) { selectedId = null; markSelected(); }
    });
    // Arrow keys with nothing focused jump into the grid.
    document.addEventListener('keydown', (e) => {
      if (els.view.hidden || e.defaultPrevented || Util.isTyping(e.target) || document.querySelector('dialog[open]')) return;
      if (els.grid.contains(e.target) || (e.target.closest && e.target.closest('.sidebar'))) return;
      if (/^Arrow/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const first = els.grid.querySelector('.card[data-id]');
        if (first) { e.preventDefault(); focusCard(selectedId || first.dataset.id); }
      }
    });
  }

  /* ---------- data ---------- */

  const textCache = new Map(); // page id -> { at, text }
  function pageText(p) {
    const c = textCache.get(p.id);
    if (c && c.at === p.updatedAt) return c.text;
    const text = Util.pageText(p);
    textCache.set(p.id, { at: p.updatedAt, text });
    return text;
  }

  function list() {
    let pages = Store.state.pages.slice();
    if (filter === 'note' || filter === 'board') pages = pages.filter((p) => p.type === filter);
    else if (filter === 'pinned') pages = pages.filter((p) => p.pinned);
    if (query) pages = pages.filter((p) => (p.title || 'Untitled').toLowerCase().includes(query) || pageText(p).toLowerCase().includes(query));
    const by = {
      edited: (a, b) => b.updatedAt - a.updatedAt,
      created: (a, b) => b.createdAt - a.createdAt,
      title: (a, b) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled', undefined, { sensitivity: 'base' }),
    }[sort];
    return pages.sort((a, b) => (sort !== 'title' && a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : by(a, b)));
  }

  /* ---------- rendering ---------- */

  /** A tiny map of a board's boxes and lines. */
  function miniMap(p) {
    if (!p.boxes.length) return '<div class="card-empty">Empty board</div>';
    const W = 300, H = 150, pad = 16;
    const size = (b) => ({ w: b.w, h: b.img ? b.w * (b.ratio || 0.75) + 24 : Math.max(b.h, 64) });
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const b of p.boxes) {
      const s = size(b);
      minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + s.w); maxY = Math.max(maxY, b.y + s.h);
    }
    const k = Math.min((W - pad * 2) / (maxX - minX || 1), (H - pad * 2) / (maxY - minY || 1), 0.5);
    const ox = (W - (maxX - minX) * k) / 2 - minX * k;
    const oy = (H - (maxY - minY) * k) / 2 - minY * k;
    const centers = new Map();
    const rects = p.boxes.map((b) => {
      const s = size(b);
      const x = b.x * k + ox, y = b.y * k + oy, w = s.w * k, h = s.h * k;
      centers.set(b.id, [x + w / 2, y + h / 2]);
      return `<rect class="${b.img ? 'pic' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(5, h / 4).toFixed(1)}" style="--c:${b.color || 'var(--box-default)'}"/>`;
    });
    const lines = p.links.map((l) => {
      const a = centers.get(l.from), b = centers.get(l.to);
      return a && b ? `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>` : '';
    });
    return `<svg class="mini" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g class="mini-lines">${lines.join('')}</g>${rects.join('')}</svg>`;
  }

  function highlight(text) {
    if (!query) return Util.esc(text);
    const i = text.toLowerCase().indexOf(query);
    if (i < 0) return Util.esc(text);
    return Util.esc(text.slice(0, i)) + `<mark>${Util.esc(text.slice(i, i + query.length))}</mark>` + Util.esc(text.slice(i + query.length));
  }

  function cardHTML(p, i) {
    const title = p.title || 'Untitled';
    let preview, meta;
    if (p.type === 'board') {
      preview = miniMap(p);
      meta = `${p.boxes.length} box${p.boxes.length === 1 ? '' : 'es'} · ${p.links.length} line${p.links.length === 1 ? '' : 's'}`;
    } else {
      const text = pageText(p);
      const img = (p.content || '').match(/data-img="(img_[a-z0-9]+)"/i);
      const words = (text.match(/\S+/g) || []).length;
      // Checklist items (they can carry other classes too, e.g. "checked al-center").
      const lists = (p.content || '').match(/<ul\b[^>]*\bclass="[^"]*\bchecklist\b[^"]*"[^>]*>[\s\S]*?<\/ul>/g) || [];
      const items = lists.join('').match(/<li\b[^>]*>/g) || [];
      const done = items.filter((t) => /\bclass="[^"]*\bchecked\b/.test(t)).length;
      const todo = items.length;
      let excerpt = text;
      if (query) { const at = text.toLowerCase().indexOf(query); if (at > 60) excerpt = `…${text.slice(at - 40)}`; }
      preview = (img ? `<img class="card-cover" data-img="${img[1]}" alt="">` : '')
        + (excerpt ? `<p class="card-excerpt">${highlight(excerpt.slice(0, 320))}</p>` : (img ? '' : '<div class="card-empty">Empty note</div>'));
      meta = `${words} word${words === 1 ? '' : 's'}${todo ? ` · ${done}/${todo} done` : ''}`;
    }
    return `
      <div class="card${p.id === selectedId ? ' selected' : ''}${p.color ? ' tagged' : ''}${p.type === 'board' ? ' is-board' : ' is-note'}"
           data-id="${Util.esc(p.id)}" tabindex="0" role="button" aria-label="${Util.esc(title)}"
           style="--tag:${p.color || 'transparent'}; --i:${Math.min(i, 18)}">
        <div class="card-preview">${preview}</div>
        <div class="card-body">
          <div class="card-title">${p.locked ? `<span class="card-lock">${Icons.svg('lock', 13)}</span>` : ''}${highlight(title)}</div>
          <div class="card-meta"><span class="card-type">${Icons.svg(p.type === 'board' ? 'board' : 'note', 13)}${p.type === 'board' ? 'Board' : 'Note'}</span><span>${Util.esc(meta)}</span><span class="card-time">${Util.esc(Util.timeAgo(p.updatedAt))}</span></div>
        </div>
        <div class="card-actions">
          <button class="icon-btn card-pin${p.pinned ? ' active' : ''}" data-act="pin" data-tip="${p.pinned ? 'Unpin' : 'Pin to top'}" data-keys="P">${Icons.svg('star', 15)}</button>
          <button class="icon-btn" data-act="more" data-tip="More">${Icons.svg('more', 15)}</button>
        </div>
        <button class="card-open" data-act="open" data-keys="Enter" data-tip="Open">${Icons.svg('open', 14)}Open</button>
      </div>`;
  }

  function render() {
    if (!els || els.view.hidden) return;
    const hadFocus = els.grid.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const pages = list();
    const all = Store.state.pages;
    const notes = all.filter((p) => p.type === 'note').length;
    els.sub.textContent = `${all.length} page${all.length === 1 ? '' : 's'} · ${notes} note${notes === 1 ? '' : 's'} · ${all.length - notes} board${all.length - notes === 1 ? '' : 's'}`;
    els.filter.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b.dataset.filter === filter));
    els.sortLabel.textContent = SORTS[sort];
    if (selectedId && !pages.some((p) => p.id === selectedId)) selectedId = null;

    const newCard = !query && filter !== 'pinned'
      ? `<div class="card new-card">
          ${filter !== 'board' ? `<button data-new="note"><span class="new-icon">${Icons.svg('note', 18)}</span>New note<kbd>Alt N</kbd></button>` : ''}
          ${filter !== 'note' ? `<button data-new="board"><span class="new-icon">${Icons.svg('board', 18)}</span>New board<kbd>Alt B</kbd></button>` : ''}
        </div>` : '';
    const empty = !pages.length
      ? `<div class="home-empty">${query ? `Nothing matches “${Util.esc(query)}”` : filter === 'pinned' ? 'No pinned pages yet — press <kbd>P</kbd> on a card or <kbd>Alt P</kbd> on a page to pin it' : 'No pages yet'}</div>` : '';
    els.grid.innerHTML = newCard + pages.map(cardHTML).join('') + empty;

    for (const img of els.grid.querySelectorAll('img[data-img]')) {
      Images.url(img.dataset.img).then((u) => { if (u) img.src = u; else img.remove(); });
    }
    if (hadFocus) focusCard(hadFocus, false);
  }

  function markSelected() {
    els.grid.querySelectorAll('.card[data-id]').forEach((c) => c.classList.toggle('selected', c.dataset.id === selectedId));
  }

  function focusCard(id, scroll = true) {
    const c = els.grid.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (!c) return;
    selectedId = id;
    markSelected();
    c.focus({ preventScroll: !scroll });
    if (scroll) c.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- events ---------- */

  function onClick(e) {
    const nb = e.target.closest('[data-new]');
    if (nb) { handlers.newPage(nb.dataset.new); return; }
    const c = e.target.closest('.card[data-id]');
    if (!c) return;
    const id = c.dataset.id;
    const act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'open') handlers.open(id);
      else if (act.dataset.act === 'pin') { focusCard(id, false); handlers.pin(id); }
      else if (act.dataset.act === 'more') { focusCard(id, false); const r = act.getBoundingClientRect(); handlers.menu(id, r.left, r.bottom + 6); }
      return;
    }
    focusCard(id, false);
  }

  function onKey(e) {
    const c = e.target.closest('.card[data-id]');
    if (!c || e.target !== c || e.ctrlKey || e.metaKey || e.altKey) return;
    const id = c.dataset.id;
    const cards = [...els.grid.querySelectorAll('.card[data-id]')];
    const i = cards.indexOf(c);
    const move = (j) => { const t = cards[Math.max(0, Math.min(cards.length - 1, j))]; if (t) focusCard(t.dataset.id); };
    // Cards per row = how many share the first card's top edge.
    const cols = Math.max(1, cards.filter((x) => x.offsetTop === cards[0].offsetTop).length);
    switch (e.key) {
      case 'Enter': e.preventDefault(); handlers.open(id); break;
      case 'Backspace': case 'Delete': {
        e.preventDefault();
        const next = cards[i + 1] || cards[i - 1];
        handlers.remove(id);
        if (next) focusCard(next.dataset.id, false);
        break;
      }
      case 'p': case 'P': e.preventDefault(); handlers.pin(id); break;
      case 'Escape': selectedId = null; markSelected(); c.blur(); break;
      case 'ArrowRight': e.preventDefault(); move(i + 1); break;
      case 'ArrowLeft': e.preventDefault(); move(i - 1); break;
      case 'ArrowDown': e.preventDefault(); move(i + cols); break;
      case 'ArrowUp': e.preventDefault(); move(i - cols); break;
      case 'Home': e.preventDefault(); move(0); break;
      case 'End': e.preventDefault(); move(cards.length - 1); break;
    }
  }

  return { init, render, focusCard };
})();
