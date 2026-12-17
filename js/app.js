/* App shell: sidebar, page switching, All pages view, quick switcher,
 * page actions (pin, colour tag, delete + undo), backup, global shortcuts. */
(() => {
  const $ = (id) => document.getElementById(id);
  const mobile = window.matchMedia('(max-width: 760px)');
  const TAGS = [null, '#f87171', '#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6'];

  const els = {
    app: $('app'), main: $('main'), list: $('page-list'), pinnedList: $('pinned-list'), pinnedSection: $('pinned-section'),
    homeLink: $('home-link'), pageCount: $('page-count'),
    noteView: $('note-view'), boardView: $('board-view'), homeView: $('home-view'), emptyView: $('empty-view'),
    themeBtn: $('theme-btn'), importFile: $('import-file'),
  };
  const VIEWS = { note: els.noteView, board: els.boardView, home: els.homeView, empty: els.emptyView };

  let current = null;     // 'note' | 'board' | 'home' | null
  let collapsed = false;
  const deleted = [];     // recently deleted pages, newest last: { page, index, t }

  /* ---------- views & pages ---------- */

  function showView(name) {
    for (const [key, el] of Object.entries(VIEWS)) {
      const show = key === name;
      if (show && el.hidden && Util.motion()) {
        el.classList.remove('view-enter');
        void el.offsetWidth;
        el.classList.add('view-enter');
      }
      el.hidden = !show;
    }
    document.getElementById('main').dataset.view = name || 'empty';
    // A page that scrolls: put the stars where its scroll says (a board sets them from its pan).
    const scroller = { note: 'note-scroll', home: 'home-scroll' }[name];
    if (scroller) Space.move(0, -document.getElementById(scroller).scrollTop * 2);
  }

  function closeCurrent() {
    if (current === 'note') Notes.close();
    else if (current === 'board') Board.close();
    current = null;
  }

  const activePage = () => (current === 'note' || current === 'board' ? Store.getPage(Store.state.activeId) : null);

  function openPage(id, force = false) {
    if (id === 'home') { showHome(); return; }
    const p = Store.getPage(id);
    if (!p) { showEmpty(); return; }
    if (!force && (current === 'note' || current === 'board') && Store.state.activeId === id) {
      if (mobile.matches) setCollapsed(true);
      return;
    }
    closeCurrent();
    Store.state.activeId = id;
    Store.recordOpen(id);
    showView(p.type);
    current = p.type;
    if (p.type === 'note') Notes.open(p);
    else Board.open(p);
    updatePageButtons();
    renderSidebar();
    if (mobile.matches) setCollapsed(true);
  }

  function showHome() {
    if (current !== 'home') closeCurrent();
    Store.state.activeId = 'home';
    Store.persist();
    showView('home');
    current = 'home';
    Home.render();
    renderSidebar();
    if (mobile.matches) setCollapsed(true);
  }

  function showEmpty() {
    closeCurrent();
    Store.state.activeId = null;
    showView('empty');
    renderSidebar();
  }

  let freshId = null; // newest page: slides into the sidebar
  function newPage(type) {
    const p = Store.createPage(type);
    freshId = p.id;
    setTimeout(() => { if (freshId === p.id) freshId = null; }, 1200);
    openPage(p.id);
    if (type === 'note') Notes.focusTitle();
    else Board.focusTitle();
  }

  /** Pinned pages first, then the rest — the order used by the sidebar and Alt+1…9. */
  function orderedPages() {
    const ps = Store.state.pages;
    return [...ps.filter((p) => p.pinned), ...ps.filter((p) => !p.pinned)];
  }

  /** Alt+↑ / Alt+↓ (with Shift: only pages of the same kind). */
  function stepPage(dir, sameType) {
    const cur = activePage();
    let pages = orderedPages();
    if (sameType && cur) pages = pages.filter((p) => p.type === cur.type);
    if (!pages.length) return;
    const i = cur ? pages.indexOf(cur) : -1;
    const next = pages[i < 0 ? (dir > 0 ? 0 : pages.length - 1) : (i + dir + pages.length) % pages.length];
    if (next) openPage(next.id);
  }

  function deletePage(id) {
    const page = Store.getPage(id);
    if (!page) return;
    const wasActive = Store.state.activeId === id;
    if (wasActive) closeCurrent();
    const removed = Store.deletePage(id);
    if (!removed) return;
    deleted.push({ ...removed, t: Date.now() });
    if (deleted.length > 30) deleted.shift();
    if (wasActive) {
      const next = Store.state.pages[Math.min(removed.index, Store.state.pages.length - 1)];
      if (next) openPage(next.id); else showEmpty();
    }
    Util.toast(`Deleted “${removed.page.title || 'Untitled'}”`, { label: 'Undo', run: () => restoreDeleted(removed.page.id) });
  }

  /** Bring back a deleted page (the newest one if no id is given). */
  function restoreDeleted(id) {
    const i = id ? deleted.findIndex((d) => d.page.id === id) : deleted.length - 1;
    if (i < 0) return false;
    const [d] = deleted.splice(i, 1);
    if (Store.getPage(d.page.id)) return false;
    Store.restorePage(d.page, d.index);
    if (current === 'home') Home.focusCard(d.page.id);
    else openPage(d.page.id);
    Util.toast(`Restored “${d.page.title || 'Untitled'}”`);
    return true;
  }

  /** Ctrl+Z outside a text field: undo the newest change — on this page, or a page deletion. */
  function globalUndo() {
    const lastDelete = deleted.length ? deleted[deleted.length - 1].t : 0;
    const local = current === 'board' ? Board.undoTime() : current === 'note' ? Notes.undoTime() : 0;
    let done = false;
    if (lastDelete && lastDelete >= local) done = restoreDeleted();
    else if (current === 'board') done = Board.undo();
    else if (current === 'note') done = Notes.undo();
    if (!done) Util.toast('Nothing to undo');
  }

  function globalRedo() {
    let done = false;
    if (current === 'board') done = Board.redo();
    else if (current === 'note') done = Notes.redo();
    if (!done) Util.toast('Nothing to redo');
  }

  /* ---------- page actions (pin, tag, rename, duplicate, lock) ---------- */

  function togglePin(id = Store.state.activeId) {
    const p = Store.getPage(id);
    if (!p) return;
    p.pinned = !p.pinned;
    Store.touchMeta();
    updatePageButtons();
    Util.toast(p.pinned ? `Pinned “${p.title || 'Untitled'}” to the top` : 'Unpinned');
  }

  function setTag(id, color) {
    const p = Store.getPage(id);
    if (!p) return;
    p.color = color || null;
    Store.touchMeta();
  }

  function rename(id = Store.state.activeId) {
    const p = Store.getPage(id);
    if (!p) return;
    openPage(id);
    if (p.type === 'note') Notes.focusTitle(); else Board.focusTitle();
  }

  function duplicatePage(id) {
    const copy = Store.duplicatePage(id);
    if (copy) { openPage(copy.id); Util.toast('Duplicated'); }
  }

  function toggleLock(id) {
    const p = Store.getPage(id);
    if (!p || p.type !== 'board') return;
    if (current === 'board' && Store.state.activeId === id) { Board.toggleLock(); return; }
    p.locked = !p.locked;
    Store.touchMeta();
    Util.toast(p.locked ? 'Board locked' : 'Board unlocked');
  }

  function pageMenu(id, x, y, anchor) {
    const p = Store.getPage(id);
    if (!p) return;
    const isOpen = Store.state.activeId === id;
    const items = [
      { header: p.title || 'Untitled' },
      !isOpen && { label: 'Open', icon: 'open', keys: 'Enter', run: () => openPage(id) },
      { label: p.pinned ? 'Unpin' : 'Pin to top', icon: 'star', keys: isOpen ? 'Alt+P' : 'P', run: () => togglePin(id) },
      { label: 'Rename', icon: 'edit', keys: 'F2', run: () => rename(id) },
      { label: 'Duplicate', icon: 'copy', run: () => duplicatePage(id) },
      p.type === 'board' && { label: p.locked ? 'Unlock board' : 'Lock board', icon: p.locked ? 'unlock' : 'lock', run: () => toggleLock(id) },
      '-',
      { header: 'Highlight colour' },
      { swatches: TAGS, current: p.color || '', run: (c) => setTag(id, c) },
      '-',
      { label: 'Delete', icon: 'trash', keys: 'Backspace', danger: true, run: () => deletePage(id) },
    ];
    if (anchor) Menu.showAt(anchor, items); else Menu.show(x, y, items);
  }

  function updatePageButtons() {
    const p = activePage();
    document.querySelectorAll('[data-page-action="pin"]').forEach((b) => {
      const on = !!(p && p.pinned);
      b.classList.toggle('active', on);
      b.dataset.tip = on ? 'Unpin' : 'Pin to the top of the sidebar';
    });
  }

  /* ---------- sidebar ---------- */

  function itemHTML(p, n) {
    const title = p.title || 'Untitled';
    const sub = p.type === 'board'
      ? `${p.boxes.length} box${p.boxes.length === 1 ? '' : 'es'} · ${Util.timeAgo(p.updatedAt)}`
      : Util.timeAgo(p.updatedAt);
    return `
      <div class="page-item${p.id === Store.state.activeId ? ' active' : ''}${p.color ? ' tagged' : ''}${p.id === freshId ? ' fresh' : ''}" data-id="${Util.esc(p.id)}" role="button" tabindex="0" style="--tag:${p.color || 'transparent'};--i:${Math.min(n, 20)}">
        <span class="pi-icon">${Icons.svg(p.type === 'board' ? 'board' : 'note')}${p.locked ? `<span class="pi-lock">${Icons.svg('lock', 10)}</span>` : ''}</span>
        <span class="pi-text">
          <span class="pi-title">${Util.esc(title)}</span>
          <span class="pi-sub">${Util.esc(sub)}</span>
        </span>
        ${n < 9 ? `<kbd class="pi-key">${n + 1}</kbd>` : ''}
        <button class="icon-btn pi-more" data-more="${Util.esc(p.id)}" data-tip="More">${Icons.svg('more', 15)}</button>
        <button class="icon-btn pi-del" data-del="${Util.esc(p.id)}" data-tip="Delete" data-keys="Backspace">${Icons.svg('trash', 15)}</button>
      </div>`;
  }

  function renderSidebar() {
    const focusedId = document.activeElement && document.activeElement.classList.contains('page-item') ? document.activeElement.dataset.id : null;
    const pages = orderedPages();
    const pinned = pages.filter((p) => p.pinned);
    const rest = pages.filter((p) => !p.pinned);
    els.pinnedSection.hidden = !pinned.length;
    els.pinnedList.innerHTML = pinned.map((p, i) => itemHTML(p, i)).join('');
    els.list.innerHTML = rest.map((p, i) => itemHTML(p, i + pinned.length)).join('') ||
      `<div class="empty-hint">${pinned.length ? 'Everything is pinned' : 'No pages yet — create one above'}</div>`;
    els.pageCount.textContent = Store.state.pages.length || '';
    els.homeLink.classList.toggle('active', current === 'home');
    if (focusedId) {
      const again = document.querySelector(`.page-item[data-id="${CSS.escape(focusedId)}"]`);
      if (again) again.focus({ preventScroll: true });
    }
  }

  function setCollapsed(v) {
    collapsed = v;
    els.app.classList.toggle('sidebar-collapsed', v);
    if (!mobile.matches) { Store.state.sidebarCollapsed = v; Store.persist(); }
  }

  function onSidebarClick(e) {
    const del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); deletePage(del.dataset.del); return; }
    const more = e.target.closest('[data-more]');
    if (more) { e.stopPropagation(); pageMenu(more.dataset.more, 0, 0, more); return; }
    const item = e.target.closest('.page-item');
    if (item) openPage(item.dataset.id);
  }

  function onSidebarKey(e) {
    const item = e.target.closest('.page-item');
    if (!item || e.target !== item || e.ctrlKey || e.metaKey || e.altKey) return;
    const all = [...document.querySelectorAll('.sidebar .page-item')];
    const i = all.indexOf(item);
    switch (e.key) {
      case 'Enter': case ' ':
        e.preventDefault();
        openPage(item.dataset.id);
        break;
      case 'Backspace': case 'Delete': { // delete the page you clicked
        e.preventDefault();
        const next = all[i + 1] || all[i - 1];
        deletePage(item.dataset.id);
        const again = next && document.querySelector(`.page-item[data-id="${CSS.escape(next.dataset.id)}"]`);
        if (again) again.focus();
        break;
      }
      case 'ArrowDown': e.preventDefault(); if (all[i + 1]) all[i + 1].focus(); break;
      case 'ArrowUp': e.preventDefault(); if (all[i - 1]) all[i - 1].focus(); break;
      case 'F2': e.preventDefault(); rename(item.dataset.id); break;
    }
  }

  /* ---------- theme & data ---------- */

  function updateThemeButton() {
    const dark = Settings.resolvedTheme() === 'dark';
    els.themeBtn.innerHTML = Icons.svg(dark ? 'sun' : 'moon');
    els.themeBtn.dataset.tip = dark ? 'Switch to light theme' : 'Switch to dark theme';
  }

  function toggleTheme() {
    Settings.set('theme', Settings.resolvedTheme() === 'dark' ? 'light' : 'dark');
  }

  async function deleteAll() {
    closeCurrent();
    Store.clearAll();
    deleted.length = 0;
    await Images.clear().catch(() => {});
    showEmpty();
    Util.toast('All pages deleted');
  }

  async function exportData() {
    const ids = Store.imageIds();
    const images = ids.length ? await Images.exportAll(ids) : {};
    const blob = new Blob([Store.exportData(images)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `noteweb-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    const n = Object.keys(images).length;
    Util.toast(n ? `Backup downloaded (with ${n} picture${n === 1 ? '' : 's'})` : 'Backup downloaded');
  }

  async function importData() {
    const file = els.importFile.files[0];
    els.importFile.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); }
    catch (err) { Util.toast('Couldn’t import: that file isn’t a Note Web backup'); return; }
    try {
      const pics = await Images.importAll(data && data.images).catch(() => 0);
      const r = Store.importData(data);
      const parts = [];
      if (r.added) parts.push(`${r.added} new`);
      if (r.updated) parts.push(`${r.updated} updated`);
      if (r.skipped) parts.push(`${r.skipped} unchanged`);
      if (pics) parts.push(`${pics} picture${pics === 1 ? '' : 's'}`);
      Util.toast(`Imported: ${parts.join(', ') || 'nothing'}`);
      // The open page may have been replaced by a newer copy.
      if (current === 'home') Home.render();
      else {
        const active = Store.state.activeId && Store.getPage(Store.state.activeId);
        if (active) openPage(active.id, true);
        else if (Store.state.pages[0]) openPage(Store.state.pages[0].id);
      }
    } catch (err) {
      Util.toast(`Couldn’t import: ${err.message}`);
    }
  }

  /* ---------- quick switcher commands ---------- */

  function actions() {
    const p = activePage();
    return [
      { label: 'New note', icon: 'note', keys: 'Alt+N', run: () => newPage('note') },
      { label: 'New board', icon: 'board', keys: 'Alt+B', run: () => newPage('board') },
      { label: 'All pages', icon: 'pages', keys: 'Alt+A', run: showHome },
      p && { label: p.pinned ? 'Unpin this page' : 'Pin this page', icon: 'star', keys: 'Alt+P', run: () => togglePin(p.id) },
      p && { label: 'Rename this page', icon: 'edit', keys: 'F2', run: () => rename(p.id) },
      p && { label: 'Duplicate this page', icon: 'copy', run: () => duplicatePage(p.id) },
      p && p.type === 'board' && { label: p.locked ? 'Unlock this board' : 'Lock this board', icon: p.locked ? 'unlock' : 'lock', keys: 'L', run: () => toggleLock(p.id) },
      p && p.type === 'board' && !p.locked && { label: 'New note box on this board', icon: 'notebox', keys: 'N', run: () => Board.addNoteBox() },
      { label: 'Previous page in the list', icon: 'chevronDown', keys: 'Alt+↑', run: () => stepPage(-1) },
      { label: 'Next page in the list', icon: 'chevronDown', keys: 'Alt+↓', run: () => stepPage(1) },
      { label: 'Toggle sidebar', icon: 'sidebar', keys: 'Ctrl+\\', run: () => setCollapsed(!collapsed) },
      { label: Settings.resolvedTheme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', icon: Settings.resolvedTheme() === 'dark' ? 'sun' : 'moon', run: toggleTheme },
      { label: 'Settings', icon: 'settings', keys: 'Ctrl+,', run: () => SettingsPanel.open() },
      { label: 'Keyboard shortcuts', icon: 'keyboard', keys: 'Ctrl+/', run: () => SettingsPanel.open('shortcuts') },
      { label: 'Export a backup', icon: 'download', run: exportData },
      { label: 'Import a backup', icon: 'upload', run: () => els.importFile.click() },
      p && { label: 'Delete this page', icon: 'trash', run: () => deletePage(p.id) },
    ].filter(Boolean);
  }

  /* ---------- global shortcuts ---------- */

  function onGlobalKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.key === 'Alt') els.app.classList.add('alt-held');

    if (mod && !e.altKey && e.key === ',') { e.preventDefault(); SettingsPanel.open(); return; }
    if (mod && !e.altKey && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); SettingsPanel.open('shortcuts'); return; }
    if (SettingsPanel.isOpen() || Menu.isOpen()) return;

    // Quick switcher works everywhere (in a note, Ctrl+K with text selected adds a link instead).
    if (mod && !e.altKey && !e.shiftKey && (key === 'k' || key === 'p')) { e.preventDefault(); Palette.open(); return; }
    if (Palette.isOpen()) return;
    if (mod && !e.altKey && key === 's') { e.preventDefault(); Store.flush(); Util.toast('Saved — Note Web saves automatically as you type'); return; }
    if (mod && e.key === '\\') { e.preventDefault(); setCollapsed(!collapsed); return; }

    if (e.altKey && !mod) {
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (e.code === 'KeyN' && !e.shiftKey) { e.preventDefault(); newPage('note'); }
      else if (e.code === 'KeyB' && !e.shiftKey) { e.preventDefault(); newPage('board'); }
      else if (e.code === 'KeyA' && !e.shiftKey) { e.preventDefault(); showHome(); }
      else if (e.code === 'KeyP' && !e.shiftKey) { e.preventDefault(); if (activePage()) togglePin(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); stepPage(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey); }
      else if (digit && !e.shiftKey) {
        e.preventDefault();
        const p = orderedPages()[+digit[1] - 1];
        if (p) openPage(p.id);
      }
      return;
    }

    if (e.defaultPrevented || Util.isTyping(e.target)) return;
    if (mod && !e.altKey && key === 'z') { e.preventDefault(); if (e.shiftKey) globalRedo(); else globalUndo(); return; }
    if (mod && !e.altKey && key === 'y') { e.preventDefault(); globalRedo(); return; }
    if (mod) return;
    if (e.key === 'F2' && activePage()) { e.preventDefault(); rename(); return; }
    if ((e.key === '?' || (e.code === 'Slash' && e.shiftKey)) && current !== 'board') { e.preventDefault(); SettingsPanel.open('shortcuts'); }
  }

  /* ---------- start ---------- */

  function init() {
    Icons.hydrate();
    Menu.init();
    Tooltip.init();
    updateThemeButton();
    Settings.on(updateThemeButton);
    Space.init();
    Notes.init();
    Board.init();
    Home.init({
      open: openPage,
      remove: deletePage,
      pin: togglePin,
      menu: (id, x, y) => pageMenu(id, x, y),
      newPage,
    });
    Palette.init({ open: openPage, actions });
    SettingsPanel.init({ exportData, importData: () => els.importFile.click(), deleteAll });

    collapsed = mobile.matches ? true : !!Store.state.sidebarCollapsed;
    els.app.classList.toggle('sidebar-collapsed', collapsed);

    $('new-note').addEventListener('click', () => newPage('note'));
    $('new-board').addEventListener('click', () => newPage('board'));
    document.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () => newPage(b.dataset.new)));
    els.homeLink.addEventListener('click', showHome);
    $('search-btn').addEventListener('click', () => Palette.open());

    for (const list of [els.list, els.pinnedList]) {
      list.addEventListener('click', onSidebarClick);
      list.addEventListener('keydown', onSidebarKey);
      list.addEventListener('contextmenu', (e) => {
        const item = e.target.closest('.page-item');
        if (!item) return;
        e.preventDefault();
        pageMenu(item.dataset.id, e.clientX, e.clientY);
      });
    }

    // Pin / "more" buttons in the note and board toolbars.
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-page-action]');
      if (!b || !activePage()) return;
      if (b.dataset.pageAction === 'pin') togglePin();
      else if (b.dataset.pageAction === 'more') pageMenu(Store.state.activeId, 0, 0, b);
    });

    $('collapse-sidebar').addEventListener('click', () => setCollapsed(true));
    $('show-sidebar').addEventListener('click', () => setCollapsed(false));
    els.main.addEventListener('pointerdown', (e) => {
      if (mobile.matches && !collapsed && !e.target.closest('#show-sidebar')) setCollapsed(true);
    });

    els.themeBtn.addEventListener('click', toggleTheme);
    $('settings-btn').addEventListener('click', () => SettingsPanel.open());
    $('shortcuts-btn').addEventListener('click', () => SettingsPanel.open('shortcuts'));
    $('export-btn').addEventListener('click', exportData);
    $('import-btn').addEventListener('click', () => els.importFile.click());
    els.importFile.addEventListener('change', importData);

    document.addEventListener('keydown', onGlobalKey);
    document.addEventListener('keyup', (e) => { if (e.key === 'Alt') els.app.classList.remove('alt-held'); });
    window.addEventListener('blur', () => els.app.classList.remove('alt-held'));
    document.addEventListener('pointerdown', () => els.app.classList.remove('alt-held'));
    // Dropping a file anywhere else must not navigate away from the app.
    window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (e.defaultPrevented || !e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      Util.toast('Open a note or a board, then drop pictures onto it');
    });
    window.addEventListener('beforeunload', () => Store.flush());
    document.addEventListener('visibilitychange', () => { if (document.hidden) Store.flush(); });

    Store.on(() => {
      renderSidebar();
      updatePageButtons();
      if (current === 'home') Home.render();
    });
    setInterval(() => { renderSidebar(); Notes.tick(); if (current === 'home') Home.render(); }, 60 * 1000);

    // The sidebar slides in once when the app opens.
    if (Util.motion()) {
      els.app.classList.add('intro');
      setTimeout(() => els.app.classList.remove('intro'), 1400);
    }

    const startId = Store.state.activeId;
    if (startId === 'home') { showHome(); return; }
    const start = Store.getPage(startId) || Store.state.pages[0];
    if (start) openPage(start.id); else showEmpty();
  }

  init();
})();
