/* Data store: every page lives in localStorage under one key.
 *
 * Page shapes
 *   note : { id, type:'note',  title, content (HTML), titleAlign?, createdAt, updatedAt }
 *   board: { id, type:'board', title, boxes[], links[], view{x,y,zoom}|null, createdAt, updatedAt }
 *   box  : { id, x, y, w, h, title, desc, color|null, img|null, ratio|null }
 *          note boxes have kind:'note', no title, and note (rich text HTML, cleaned when shown)
 *          free text (kind:'text') is the same rich text written straight on the grid: no box, no picture
 *   link : { id, from, to, label, arrow, dashed, color|null }
 */
const Store = (() => {
  const KEY = 'noteweb:data:v1';
  const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
  const listeners = new Set();
  let saveTimer = null;
  let state = load();

  /* ---------- loading & validation ---------- */

  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (s && Array.isArray(s.pages)) {
          return { ...settings(), ...s, pages: s.pages.map(normalizePage).filter(Boolean) };
        }
      } catch (e) {
        // Keep the unreadable data around instead of silently overwriting it.
        try { localStorage.setItem(`${KEY}:corrupt-${Date.now()}`, raw); } catch (_) {}
        console.warn('Note Web: saved data was unreadable; a copy was kept.', e);
      }
    }
    return seed();
  }

  function settings() {
    return { version: 1, activeId: null, sidebarCollapsed: false, recent: [] };
  }

  function normalizePage(p) {
    if (!p || typeof p !== 'object' || (p.type !== 'note' && p.type !== 'board')) return null;
    const now = Date.now();
    const base = {
      id: typeof p.id === 'string' && p.id ? p.id : Util.uid(),
      type: p.type,
      title: typeof p.title === 'string' ? p.title : '',
      createdAt: Number(p.createdAt) || now,
      updatedAt: Number(p.updatedAt) || now,
      pinned: !!p.pinned,
      color: typeof p.color === 'string' && COLOR_RE.test(p.color) ? p.color : null, // page highlight
    };
    if (p.type === 'note') {
      return {
        ...base, content: typeof p.content === 'string' ? p.content : '',
        ...(['left', 'center', 'right'].includes(p.titleAlign) ? { titleAlign: p.titleAlign } : {}), // title to a side / centred
      };
    }

    const boxes = (Array.isArray(p.boxes) ? p.boxes : [])
      .filter((b) => b && b.id != null)
      .map((b) => {
        const note = b.kind === 'note' || b.kind === 'text'; // rich text: a note box or free text
        const text = b.kind === 'text';
        const title = String(b.title ?? '').trim();
        return {
          id: String(b.id),
          x: Number(b.x) || 0,
          y: Number(b.y) || 0,
          w: Math.max(80, Number(b.w) || 220),
          h: Math.max(30, Number(b.h) || 80),
          title: note ? '' : String(b.title ?? ''),
          desc: String(b.desc ?? ''),
          color: typeof b.color === 'string' && COLOR_RE.test(b.color) ? b.color : null,
          img: !text && typeof b.img === 'string' && /^img_[a-z0-9]+$/i.test(b.img) ? b.img : null,
          ratio: Number(b.ratio) > 0 ? Number(b.ratio) : null, // picture height / width
          // Note boxes have no title: an older one's title becomes a heading at the top of its note.
          ...(note ? { kind: b.kind, note: ((title ? `<h3>${Util.esc(title)}</h3>` : '') + String(b.note ?? '')).slice(0, 500000) } : {}),
          ...(note && Number(b.ts) >= 0.5 && Number(b.ts) <= 3 && Number(b.ts) !== 1 ? { ts: Number(b.ts) } : {}), // text size
        };
      });
    const ids = new Set(boxes.map((b) => b.id));
    const links = (Array.isArray(p.links) ? p.links : [])
      .filter((l) => l && ids.has(String(l.from)) && ids.has(String(l.to)))
      .map((l) => ({
        id: l.id != null ? String(l.id) : Util.uid(),
        from: String(l.from),
        to: String(l.to),
        label: String(l.label ?? ''),
        arrow: l.arrow !== false,
        dashed: !!l.dashed,
        color: typeof l.color === 'string' && COLOR_RE.test(l.color) ? l.color : null,
      }));
    const v = p.view;
    const view = v && Number.isFinite(+v.x) && Number.isFinite(+v.y) && +v.zoom > 0
      ? { x: +v.x, y: +v.y, zoom: +v.zoom } : null;
    return { ...base, boxes, links, view, locked: !!p.locked };
  }

  /* ---------- first-run content ---------- */

  function seed() {
    const now = Date.now();
    const welcome = {
      id: Util.uid(), type: 'note', title: 'Welcome to Note Web 👋',
      createdAt: now, updatedAt: now,
      content: [
        '<p>A fast little space for your notes and ideas. Everything saves automatically in this browser — use the <b>export</b> button at the bottom of the sidebar to make a backup.</p>',
        '<h2>Write faster with shortcuts</h2>',
        '<ul>',
        '<li>Type <code>#</code>, <code>##</code> or <code>###</code> then space for a heading</li>',
        '<li>Type <code>-</code> then space for a bullet list, <code>1.</code> for a numbered list</li>',
        '<li>Type <code>[]</code> then space for a checklist</li>',
        '<li>Type <code>&gt;</code> for a quote, <code>```</code> for a code block, <code>---</code> for a divider</li>',
        '<li><b>Ctrl+B</b>, <b>Ctrl+I</b>, <b>Ctrl+U</b> for bold, italic and underline</li>',
        '</ul>',
        '<h2>Try the checklist</h2>',
        '<ul class="checklist">',
        '<li class="checked">Open Note Web</li>',
        '<li>Open <b>My first board</b> in the sidebar and drag some boxes around</li>',
        '<li>Make a board of your own with the <b>Board</b> button</li>',
        '</ul>',
        '<blockquote>Press <b>Ctrl+K</b> to search everything, <b>Alt+N</b> for a new note and <b>Alt+B</b> for a new board.</blockquote>',
      ].join(''),
    };

    const b = (id, x, y, title, desc, color) => ({ id, x, y, w: 240, h: 80, title, desc, color });
    const l = (from, to, extra = {}) => ({ id: Util.uid(), from, to, label: '', arrow: true, dashed: false, color: null, ...extra });
    const board = {
      id: Util.uid(), type: 'board', title: 'My first board',
      createdAt: now - 1, updatedAt: now - 1, view: null,
      boxes: [
        b('idea', 0, 0, '💡 Big idea', 'Double-click any box to edit its title and description.', '#facc15'),
        b('research', 360, -160, 'Research', 'Drag a dot on a box edge onto another box to connect them.', '#60a5fa'),
        b('sketch', 360, 0, 'Sketch', 'Drop a connection on empty space to create a new connected box.', '#a78bfa'),
        b('build', 360, 160, 'Build', 'Select a box and press Tab to add a connected box. Enter edits it.', '#2dd4bf'),
        b('ship', 720, 0, '🚀 Ship it', 'Scroll or Space+drag to pan, Ctrl+scroll to zoom. Press ? for every shortcut.', '#4ade80'),
      ],
      links: [
        l('idea', 'research'),
        l('idea', 'sketch', { label: 'next' }),
        l('idea', 'build'),
        l('research', 'ship', { dashed: true }),
        l('sketch', 'ship'),
        l('build', 'ship'),
      ],
    };

    return { ...settings(), activeId: welcome.id, pages: [welcome, board] };
  }

  /* ---------- persistence & events ---------- */

  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function emit() { listeners.forEach((fn) => fn()); }

  /** Save soon (debounced). */
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 300);
  }

  /** Save right now. */
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.error(e);
      Util.toast('Could not save — browser storage may be full or blocked');
    }
  }

  /** Mark a page as edited, save, and notify listeners (sidebar). */
  function touch(page) {
    page.updatedAt = Date.now();
    persist();
    emit();
  }

  /* ---------- pages ---------- */

  const getPage = (id) => state.pages.find((p) => p.id === id) || null;

  function createPage(type) {
    const page = normalizePage({ type, id: Util.uid(), title: '' });
    state.pages.unshift(page);
    persist();
    emit();
    return page;
  }

  function deletePage(id) {
    const index = state.pages.findIndex((p) => p.id === id);
    if (index < 0) return null;
    const [page] = state.pages.splice(index, 1);
    if (state.activeId === id) state.activeId = null;
    persist();
    emit();
    return { page, index };
  }

  function restorePage(page, index) {
    state.pages.splice(Math.min(index, state.pages.length), 0, page);
    persist();
    emit();
  }

  /** Save without changing "last edited" (pin, colour tag, lock…). */
  function touchMeta() {
    persist();
    emit();
  }

  /** Remember the order pages were opened in (for the quick switcher). */
  function recordOpen(id) {
    state.recent = [id, ...(state.recent || []).filter((x) => x !== id)].slice(0, 30);
    persist();
  }

  function duplicatePage(id) {
    const src = getPage(id);
    if (!src) return null;
    const copy = normalizePage({ ...JSON.parse(JSON.stringify(src)), id: Util.uid(), title: `${src.title || 'Untitled'} (copy)`, createdAt: Date.now(), updatedAt: Date.now(), pinned: false });
    state.pages.splice(state.pages.indexOf(src) + 1, 0, copy);
    persist();
    emit();
    return copy;
  }

  /** Remove every page (Settings → Data → Delete everything). */
  function clearAll() {
    state.pages = [];
    state.activeId = null;
    flush();
    emit();
  }

  /** Approximate bytes used by the saved pages. */
  function usage() {
    return new Blob([JSON.stringify(state)]).size;
  }

  /* ---------- backup ---------- */

  /** Ids of every picture used by the given pages. */
  function imageIds(pages = state.pages) {
    const ids = new Set();
    for (const p of pages) {
      if (p.type === 'board') p.boxes.forEach((b) => b.img && ids.add(b.img));
      else for (const m of (p.content || '').matchAll(/data-img="(img_[a-z0-9]+)"/gi)) ids.add(m[1]);
    }
    return [...ids];
  }

  function exportData(images = {}) {
    return JSON.stringify({ app: 'note-web', version: 2, exportedAt: new Date().toISOString(), pages: state.pages, images }, null, 2);
  }

  /** Merge pages from a parsed backup. Same id: the newer copy wins. */
  function importData(data) {
    const list = Array.isArray(data) ? data : data && data.pages;
    if (!Array.isArray(list)) throw new Error('no pages found in that file');
    const result = { added: 0, updated: 0, skipped: 0 };
    for (const raw of list) {
      const page = normalizePage(raw);
      if (!page) { result.skipped++; continue; }
      const i = state.pages.findIndex((p) => p.id === page.id);
      if (i < 0) { state.pages.push(page); result.added++; }
      else if (page.updatedAt > state.pages[i].updatedAt) { state.pages[i] = page; result.updated++; }
      else result.skipped++;
    }
    persist();
    emit();
    return result;
  }

  return {
    get state() { return state; },
    on, emit, persist, flush, touch,
    getPage, createPage, deletePage, restorePage, clearAll, usage,
    touchMeta, recordOpen, duplicatePage, imageIds,
    exportData, importData,
  };
})();
