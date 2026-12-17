/* Rich-text note editor: Markdown-style shortcuts, checklists, highlights,
 * pictures, and its own undo history (the browser's breaks on custom edits). */
const Notes = (() => {
  const $ = (id) => document.getElementById(id);
  const BLOCK_RE = /^(P|DIV|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE)$/;
  const HL = { yellow: '#facc15', green: '#4ade80', blue: '#60a5fa', pink: '#f472b6', purple: '#a78bfa', orange: '#fb923c' };
  const SENTINEL = 'rgb(1, 2, 3)'; // temporary highlight colour, swapped for a <mark>

  let els = null;
  let page = null;
  let hlColor = 'yellow';
  let selectedImg = null;
  let linking = null;          // { img, target, x, y } while choosing what to connect a picture to
  let hoverLine = null;        // { img, k } line under the pointer (shows its × button)
  let freshKey = null;         // line that was just made (draws itself in)
  let drawQueued = 0;
  const ALIGN_CLASSES = ['al-left', 'al-center', 'al-right'];
  const KEY_RE = /^[a-z0-9]{4,12}$/;
  const histories = new Map(); // page id -> { undo: [], redo: [], kind, at }
  let pending = null;          // state captured just before an edit

  /* Typing one of these at the start of a line, then a space, converts the line. */
  function markdownRule(marker) {
    switch (marker) {
      case '#': return () => setBlock('h1');
      case '##': return () => setBlock('h2');
      case '###': return () => setBlock('h3');
      case '-': case '*': return () => toggleList('ul');
      case '[]': case '[ ]': return () => toggleList('check');
      case '[x]': return () => { toggleList('check'); const li = closest('LI'); if (li) li.classList.add('checked'); };
      case '>': return () => setBlock('blockquote');
      case '```': return () => setBlock('pre');
      case '---': return () => exec('insertHorizontalRule');
      default: return /^\d+\.$/.test(marker) ? () => toggleList('ol') : null;
    }
  }

  /* ---------- setup ---------- */

  function init() {
    els = {
      view: $('note-view'), toolbar: $('note-toolbar'), scroll: $('note-scroll'), page: $('note-page'),
      title: $('note-title'), meta: $('note-meta'), body: $('note-body'), hlBar: $('hl-bar'), titleTools: $('title-tools'),
    };
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* older browsers */ }
    const applySpellcheck = () => { els.body.spellcheck = !!Settings.get('spellcheck'); };
    applySpellcheck();
    Settings.on(applySpellcheck);
    updateHlBar();

    // Floating buttons for a selected picture.
    els.imgTools = document.createElement('div');
    els.imgTools.className = 'img-tools';
    els.imgTools.hidden = true;
    els.imgTools.innerHTML =
      '<button data-size="s" data-tip="Small" data-tip-pos="top">S</button>' +
      '<button data-size="m" data-tip="Medium" data-tip-pos="top">M</button>' +
      '<button data-size="l" data-tip="Full width" data-tip-pos="top">L</button>' +
      '<span class="sep"></span>' +
      `<button data-img-align="left" data-tip="Picture on the left" data-keys="Ctrl+Shift+L" data-tip-pos="top">${Icons.svg('alignLeft', 15)}</button>` +
      `<button data-img-align="center" data-tip="Picture in the centre" data-keys="Ctrl+Shift+E" data-tip-pos="top">${Icons.svg('alignCenter', 15)}</button>` +
      `<button data-img-align="right" data-tip="Picture on the right" data-keys="Ctrl+Shift+R" data-tip-pos="top">${Icons.svg('alignRight', 15)}</button>` +
      '<span class="sep"></span>' +
      `<button data-img-act="link" data-tip="Connect to text: then click a paragraph or a list" data-tip-pos="top">${Icons.svg('connect', 15)}</button>` +
      `<button data-img-act="unlink" data-tip="Remove this picture's lines" data-tip-pos="top">${Icons.svg('unlink', 15)}</button>` +
      '<span class="sep"></span>' +
      `<button data-img-act="open" data-tip="Open in a new tab" data-tip-pos="top">${Icons.svg('open', 15)}</button>` +
      `<button data-img-act="delete" class="danger" data-tip="Delete picture" data-keys="Backspace" data-tip-pos="top">${Icons.svg('trash', 15)}</button>`;
    els.page.appendChild(els.imgTools);
    els.imgTools.addEventListener('mousedown', (e) => e.preventDefault());
    els.imgTools.addEventListener('click', onImgToolClick);

    // Lines from pictures to text. Drawn behind the text, in the page margin.
    els.links = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    els.links.setAttribute('class', 'pic-links');
    els.links.setAttribute('aria-hidden', 'true');
    els.page.insertBefore(els.links, els.page.firstChild);
    els.linkX = document.createElement('button');
    els.linkX.className = 'pic-link-x';
    els.linkX.hidden = true;
    els.linkX.dataset.tip = 'Remove line';
    els.linkX.innerHTML = Icons.svg('x', 13);
    els.page.appendChild(els.linkX);
    els.linkX.addEventListener('mousedown', (e) => e.preventDefault());
    els.linkX.addEventListener('click', () => { if (hoverLine) removeLine(hoverLine.img, hoverLine.k); });
    els.linkX.addEventListener('pointerenter', () => clearTimeout(unhoverTimer));
    els.linkX.addEventListener('pointerleave', unhoverSoon);
    els.links.addEventListener('pointerover', (e) => {
      const g = e.target.closest && e.target.closest('.pl[data-i]');
      if (g && !linking) { clearTimeout(unhoverTimer); hoverLine = lineData[+g.dataset.i] || null; drawLinks(); }
    });
    els.links.addEventListener('pointerout', (e) => { if (!els.linkX.contains(e.relatedTarget)) unhoverSoon(); });
    new ResizeObserver(scheduleDraw).observe(els.body);
    new ResizeObserver(scheduleDraw).observe(els.page);
    new ResizeObserver(() => { layoutSides(); scheduleDraw(); }).observe(els.scroll);
    Settings.on(() => { layoutSides(); scheduleDraw(); });

    els.title.addEventListener('input', () => {
      if (!page) return;
      page.title = els.title.value;
      Store.touch(page);
      updateMeta();
    });
    els.titleTools.addEventListener('mousedown', (e) => e.preventDefault()); // keep the caret where it is
    els.titleTools.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-title-align]');
      if (btn) alignTitle(btn.dataset.titleAlign);
    });
    els.title.addEventListener('focus', () => setAlignIcon(titleAlignNow()));
    els.title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); focusBody(false); return; }
      const where = (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey ? { l: 'left', e: 'center', r: 'right' }[e.key.toLowerCase()] : null;
      if (where) { e.preventDefault(); e.stopPropagation(); alignTitle(where); }
    });

    els.body.addEventListener('focus', () => {
      if (!els.body.firstChild) {
        els.body.innerHTML = '<p><br></p>';
        placeCaret(els.body.firstChild, true);
      }
    });
    els.body.addEventListener('beforeinput', onBeforeInput);
    els.body.addEventListener('input', onInput);
    els.body.addEventListener('keydown', onKeyDown);
    els.body.addEventListener('mousedown', onMouseDown);
    els.body.addEventListener('click', onClick);
    els.body.addEventListener('paste', onPaste);

    // Pictures can be dropped anywhere on the page.
    els.scroll.addEventListener('dragover', (e) => {
      if (page && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
    });
    els.scroll.addEventListener('drop', onDrop);
    els.scroll.addEventListener('scroll', positionImgTools, { passive: true });
    window.addEventListener('resize', positionImgTools);

    // Clicking the empty space under the text puts the caret at the end.
    els.scroll.addEventListener('mousedown', (e) => {
      if (e.target === els.scroll || e.target.classList.contains('note-page')) {
        if (e.clientY > els.body.getBoundingClientRect().bottom) { e.preventDefault(); focusBody(true); }
      }
    });

    // Toolbar buttons must not steal the text selection.
    els.toolbar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    els.toolbar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cmd]');
      if (btn) run(btn.dataset.cmd, btn);
    });

    document.addEventListener('selectionchange', () => {
      updateToolbarState();
      if (selectedImg && !els.body.contains(selectedImg)) deselectImage();
    });
  }

  function open(p) {
    cancelLinking();
    deselectImage();
    hoverLine = null;
    pending = null;
    page = p;
    els.title.value = p.title || '';
    showTitleAlign();
    els.body.innerHTML = sanitize(p.content || '');
    hydrateImages();
    els.scroll.scrollTop = 0;
    ensureTrailingParagraph();
    updatePlaceholder();
    updateMeta();
    updateUndoButtons();
    layoutSides();
    scheduleDraw();
  }

  function close() {
    cancelLinking();
    deselectImage();
    if (page) page.content = serialize();
    pending = null;
    page = null;
    hoverLine = null;
    drawLinks();
  }

  function focusTitle() { els.title.focus(); els.title.select(); }

  function tick() { if (page) updateMeta(); }

  /* ---------- undo / redo ---------- */

  function hist() {
    let h = histories.get(page.id);
    if (!h) histories.set(page.id, (h = { undo: [], redo: [], kind: '', at: 0 }));
    return h;
  }

  /** Path of child indexes from the editor down to `node`. */
  function nodePath(node) {
    const path = [];
    while (node && node !== els.body) {
      const parent = node.parentNode;
      if (!parent) return null;
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, node));
      node = parent;
    }
    return node === els.body ? path : null;
  }

  function nodeAt(path) {
    let n = els.body;
    for (const i of path) { n = n.childNodes[i]; if (!n) return null; }
    return n;
  }

  const nodeLen = (n) => (n.nodeType === 3 ? n.length : n.childNodes.length);

  function getSel() {
    const sel = selectionInBody();
    if (!sel) return null;
    const r = sel.getRangeAt(0);
    const sp = nodePath(r.startContainer), ep = nodePath(r.endContainer);
    return sp && ep ? { sp, so: r.startOffset, ep, eo: r.endOffset } : null;
  }

  function setSel(s) {
    els.body.focus({ preventScroll: true });
    const sc = s && nodeAt(s.sp), ec = s && nodeAt(s.ep);
    if (!sc || !ec) { focusBody(true); return; }
    try {
      const r = document.createRange();
      r.setStart(sc, Math.min(s.so, nodeLen(sc)));
      r.setEnd(ec, Math.min(s.eo, nodeLen(ec)));
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (e) { focusBody(true); }
  }

  /** Remember the note as it is right before an edit (kept only if the edit changes something). */
  function record(kind = 'edit') {
    if (!page || pending) return;
    pending = { html: els.body.innerHTML, sel: getSel(), kind, ta: page.titleAlign || null };
  }

  /** Nothing changed since `step` (the text, and where the title is)? */
  const sameAs = (step) => els.body.innerHTML === step.html && (page.titleAlign || null) === (step.ta || null);

  /** Forget the remembered state if nothing changed after all. */
  function dropPending() {
    if (pending && sameAs(pending)) pending = null;
  }

  /** The edit happened: turn the remembered state into an undo step. Typing and
   *  deleting in quick succession share one step. */
  function commitHistory() {
    if (!pending || !page) return;
    const p = pending;
    pending = null;
    if (sameAs(p)) return;
    const h = hist();
    const now = Date.now();
    const grouped = (p.kind === 'typing' || p.kind === 'delete') && h.kind === p.kind && now - h.at < 1200 && h.undo.length;
    if (grouped) h.undo[h.undo.length - 1].t = now;
    else {
      h.undo.push({ html: p.html, sel: p.sel, t: now, ta: p.ta });
      if (h.undo.length > 300) h.undo.shift();
    }
    h.redo.length = 0;
    h.kind = p.kind;
    h.at = now;
    updateUndoButtons();
  }

  function applyStep(step) {
    deselectImage();
    if ('ta' in step) { if (step.ta) page.titleAlign = step.ta; else delete page.titleAlign; showTitleAlign(); }
    els.body.innerHTML = step.html;
    hydrateImages();
    setSel(step.sel);
    changed();
  }

  function undo() {
    if (!page) return false;
    pending = null;
    const h = hist();
    if (!h.undo.length) return false;
    const step = h.undo.pop();
    h.redo.push({ html: els.body.innerHTML, sel: getSel(), t: step.t, ta: page.titleAlign || null });
    h.kind = '';
    applyStep(step);
    return true;
  }

  function redo() {
    if (!page) return false;
    pending = null;
    const h = hist();
    if (!h.redo.length) return false;
    const step = h.redo.pop();
    h.undo.push({ html: els.body.innerHTML, sel: getSel(), t: step.t, ta: page.titleAlign || null });
    h.kind = '';
    applyStep(step);
    return true;
  }

  /** When the newest undo step was made (0 = nothing to undo). */
  function undoTime() {
    if (!page) return 0;
    const h = hist();
    return h.undo.length ? h.undo[h.undo.length - 1].t : 0;
  }

  function updateUndoButtons() {
    if (!page) return;
    const h = hist();
    els.toolbar.querySelector('[data-cmd="undo"]').disabled = !h.undo.length;
    els.toolbar.querySelector('[data-cmd="redo"]').disabled = !h.redo.length;
  }

  /* ---------- editing helpers ---------- */

  function exec(cmd, value = null) { return document.execCommand(cmd, false, value); }

  function selectionInBody() {
    const sel = getSelection();
    return sel.rangeCount > 0 && els.body.contains(sel.anchorNode) ? sel : null;
  }

  /** Nearest ancestor (inside the editor) of the caret with this tag name. */
  function closest(tag, from) {
    let n = from;
    if (!n) {
      const sel = selectionInBody();
      if (!sel) return null;
      n = sel.anchorNode;
    }
    for (; n && n !== els.body; n = n.parentNode) {
      if (n.nodeName === tag) return n;
    }
    return null;
  }

  /** Block element containing the caret (or the editor itself for bare text). */
  function currentBlock() {
    const sel = selectionInBody();
    if (!sel) return null;
    for (let n = sel.anchorNode; n && n !== els.body; n = n.parentNode) {
      if (n.nodeType === 1 && BLOCK_RE.test(n.nodeName)) return n;
    }
    return els.body;
  }

  function placeCaret(node, atEnd) {
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(!atEnd);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function focusBody(atEnd) {
    els.body.focus();
    const target = atEnd ? els.body.lastChild : els.body.firstChild;
    if (target) placeCaret(target.nodeType === 1 ? target : els.body, atEnd);
  }

  /** The block directly inside the editor that holds `node`. */
  function topBlock(node) {
    while (node && node.parentNode !== els.body) node = node.parentNode;
    return node && node.nodeType === 1 ? node : null;
  }

  /** Alignment class and line key of a block, so they survive it changing type. */
  const keepOf = (el) => (el ? { k: el.dataset.k, al: [...el.classList].filter((c) => ALIGN_CLASSES.includes(c)) } : null);
  function giveKeep(el, keep) {
    if (!el || !keep) return;
    if (keep.k && !el.dataset.k) el.dataset.k = keep.k;
    if (keep.al.length && !ALIGN_CLASSES.some((c) => el.classList.contains(c))) el.classList.add(...keep.al);
  }

  function setBlock(tag) {
    const sel = selectionInBody();
    const keep = keepOf(sel && topBlock(sel.anchorNode));
    exec('formatBlock', `<${tag}>`);
    const now = selectionInBody();
    giveKeep(now && topBlock(now.anchorNode), keep);
  }

  function toggleBlock(tag) {
    if (closest(tag.toUpperCase())) {
      if (tag === 'blockquote' && !exec('formatBlock', '<p>')) exec('outdent');
      else setBlock('p');
    } else {
      setBlock(tag);
    }
  }

  function unwrap(el) {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
  }

  /* ---------- lists ----------
   * Done with direct DOM changes rather than execCommand('insertUnorderedList'):
   * Chrome nests the new list inside the <p> and merges it into neighbouring lists. */

  const listKind = (list) => (list.nodeName === 'OL' ? 'ol' : list.classList.contains('checklist') ? 'check' : 'ul');

  function saveSelection() {
    const sel = selectionInBody();
    if (!sel) return null;
    const r = sel.getRangeAt(0);
    return { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset };
  }

  /** Restore a saved selection; `remap` maps replaced elements to their replacements. */
  function restoreSelection(saved, remap, fallback) {
    const fix = (node, offset) => {
      const m = remap.get(node);
      return m ? [m, Math.min(offset, m.childNodes.length)] : [node, offset];
    };
    const sel = getSelection();
    if (saved) {
      const [sc, so] = fix(saved.sc, saved.so);
      const [ec, eo] = fix(saved.ec, saved.eo);
      if (sc !== els.body && ec !== els.body && els.body.contains(sc) && els.body.contains(ec)) {
        try {
          const r = document.createRange();
          r.setStart(sc, Math.min(so, nodeLen(sc)));
          r.setEnd(ec, Math.min(eo, nodeLen(ec)));
          sel.removeAllRanges();
          sel.addRange(r);
          return;
        } catch (e) { /* fall through */ }
      }
    }
    if (fallback && fallback.isConnected) placeCaret(fallback, false);
  }

  /** Wrap stray inline content sitting directly in the editor into paragraphs. */
  function normalizeBody() {
    let run = null;
    for (const n of [...els.body.childNodes]) {
      const isBlock = n.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE|PRE|HR|TABLE)$/.test(n.nodeName);
      if (isBlock) { run = null; continue; }
      if (n.nodeType === 3 && !n.textContent.trim() && !run) continue;
      if (!run) { run = document.createElement('p'); n.before(run); }
      run.appendChild(n);
    }
  }

  /** Top-level blocks touched by the selection. */
  function selectedTopBlocks() {
    const sel = selectionInBody();
    if (!sel) return [];
    const r = sel.getRangeAt(0);
    const top = (node, offset) => {
      if (node === els.body) node = els.body.childNodes[Math.min(offset, els.body.childNodes.length - 1)];
      while (node && node.parentNode !== els.body) node = node.parentNode;
      return node;
    };
    const start = top(r.startContainer, r.startOffset);
    const end = top(r.endContainer, Math.max(0, r.endOffset - 1)) || start;
    const out = [];
    for (let n = start; n; n = n.nextSibling) { out.push(n); if (n === end) break; }
    return out;
  }

  function fillEmpty(el) {
    if (!el.textContent && !el.querySelector('br,hr,img')) el.innerHTML = '<br>';
  }

  function blocksToList(blocks, kind) {
    const list = document.createElement(kind === 'ol' ? 'ol' : 'ul');
    if (kind === 'check') list.className = 'checklist';
    blocks[0].before(list);
    const remap = new Map();
    for (const b of blocks) {
      const li = document.createElement('li');
      const keep = keepOf(b);
      if (keep.al.length) li.className = keep.al.join(' ');
      if (keep.k && !list.dataset.k) list.dataset.k = keep.k; // a line to the paragraph now goes to the list
      li.append(...b.childNodes);
      fillEmpty(li);
      list.appendChild(li);
      remap.set(b, li);
      b.remove();
    }
    return { remap, first: list.firstElementChild };
  }

  function listItemsToParagraphs(list, items) {
    const after = [];
    for (let n = items[items.length - 1].nextElementSibling; n; n = n.nextElementSibling) after.push(n);
    const remap = new Map();
    const paras = items.map((li) => {
      const p = document.createElement('p');
      const al = keepOf(li).al;
      if (al.length) p.className = al.join(' ');
      p.append(...li.childNodes);
      fillEmpty(p);
      remap.set(li, p);
      return p;
    });
    list.after(...paras);
    if (after.length) {
      const tail = list.cloneNode(false);
      tail.append(...after);
      paras[paras.length - 1].after(tail);
    }
    items.forEach((li) => li.remove());
    if (!list.children.length) {
      if (list.dataset.k) paras[0].dataset.k = list.dataset.k; // keep its line
      list.remove();
    }
    return { remap, first: paras[0] };
  }

  function retypeList(list, kind) {
    const tag = kind === 'ol' ? 'OL' : 'UL';
    let target = list;
    const remap = new Map();
    if (list.nodeName !== tag) {
      target = document.createElement(tag);
      if (list.dataset.k) target.dataset.k = list.dataset.k;
      target.append(...list.childNodes);
      list.replaceWith(target);
      remap.set(list, target);
    }
    target.classList.toggle('checklist', kind === 'check');
    if (!target.classList.length) target.removeAttribute('class');
    return { remap, first: target.firstElementChild };
  }

  /** Bullet / numbered / checklist toggle for the current line(s). */
  function toggleList(kind) {
    const saved = saveSelection();
    if (!saved) return;
    let result;
    const li = closest('LI');
    if (li) {
      const list = li.parentElement;
      if (listKind(list) === kind) {
        const range = getSelection().getRangeAt(0);
        let items = [...list.children].filter((x) => x.nodeName === 'LI' && range.intersectsNode(x));
        if (!items.length) items = [li];
        result = listItemsToParagraphs(list, items);
      } else {
        result = retypeList(list, kind);
      }
    } else {
      normalizeBody();
      restoreSelection(saved, new Map());
      const blocks = selectedTopBlocks().filter((b) => b.nodeType === 1 && /^(P|DIV|H[1-6]|BLOCKQUOTE|PRE)$/.test(b.nodeName));
      if (!blocks.length) return;
      result = blocksToList(blocks, kind);
    }
    restoreSelection(saved, result.remap, result.first);
  }

  /* ---------- alignment ---------- */

  /** What a line without its own alignment does: 'left' (Side layout), 'center' (Centred), or null (Middle: a column). */
  const noteDefault = () => ({ side: 'left', center: 'center' })[Settings.get('noteLayout')] || null;
  const ownAlign = (el) => { const c = ALIGN_CLASSES.find((x) => el.classList.contains(x)); return c ? c.slice(3) : null; };

  /** Where the side line is: lined up under the toolbar's H1 button. Lines set to the left / right
   *  side reach out to it (--gap-l / --gap-r); the Side layout starts the whole note there (--side-x). */
  function layoutSides() {
    if (!els || !page) return;
    const sr = els.scroll.getBoundingClientRect();
    const h1 = els.toolbar.querySelector('[data-cmd="h1"]').getBoundingClientRect();
    const inset = Math.round(Math.max(16, Math.min(h1.width ? h1.left - sr.left : 32, sr.width * 0.2)));
    els.page.style.setProperty('--side-x', `${inset}px`);
    const br = els.body.getBoundingClientRect();
    const right = sr.left + els.scroll.clientWidth - inset;
    els.page.style.setProperty('--gap-l', `${Math.max(0, Math.round(br.left - sr.left - inset))}px`);
    els.page.style.setProperty('--gap-r', `${Math.max(0, Math.round(right - br.right))}px`);
  }

  /** The note's title can go to a side or the centre too (saved with the note). */
  function showTitleAlign() {
    if (page && page.titleAlign) els.page.dataset.titleAlign = page.titleAlign;
    else delete els.page.dataset.titleAlign;
    const now = page ? page.titleAlign || null : null;
    els.titleTools.querySelectorAll('[data-title-align]').forEach((b) => b.classList.toggle('active', b.dataset.titleAlign === now));
    if (document.activeElement === els.title) setAlignIcon(titleAlignNow());
  }

  /** Where the title is shown: its own place, or the note's. */
  const titleAlignNow = () => (page && page.titleAlign) || noteDefault() || 'left';

  /** Put the title somewhere (null = with the rest of the note). Undo-able like any edit. */
  function setTitleAlign(where) {
    if (!page) return;
    const value = where && where !== noteDefault() ? where : null;
    if ((page.titleAlign || null) === value) return;
    if (value) page.titleAlign = value; else delete page.titleAlign;
    showTitleAlign();
  }

  /** Same as lines: the same choice again puts the title back with the rest of the note. */
  function alignTitle(where) {
    if (!page) return;
    record('format');
    setTitleAlign(page.titleAlign === where ? null : where);
    changed();
  }

  /** The toolbar's align button shows how the current line (or the title) is aligned. */
  function setAlignIcon(al) {
    const btn = els.toolbar.querySelector('[data-cmd="alignMenu"]');
    if (!btn || btn.dataset.al === al) return;
    btn.dataset.al = al;
    btn.innerHTML = Icons.svg(`align${al[0].toUpperCase()}${al.slice(1)}`, 17);
  }

  /** left | center | right, as the block is shown (its own class or the note setting). */
  function alignOf(el) {
    const a = getComputedStyle(el).textAlign;
    return a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : 'left';
  }

  /** The lines the selection touches: paragraphs / headings / quotes, or single list items. */
  function alignTargets() {
    const sel = selectionInBody();
    if (!sel) return [];
    const r = sel.getRangeAt(0);
    const own = closest('LI', r.startContainer);
    const out = [];
    for (const top of selectedTopBlocks()) {
      if (!top || top.nodeType !== 1) continue;
      if (top.nodeName === 'UL' || top.nodeName === 'OL') {
        const lis = [...top.querySelectorAll('li')].filter((li) => r.intersectsNode(li));
        // An item only "touched" because its sub-list is selected stays as it is.
        out.push(...lis.filter((li) => li === own || !lis.some((o) => o !== li && li.contains(o))));
      } else if (/^(P|DIV|H[1-6]|BLOCKQUOTE|PRE)$/.test(top.nodeName)) out.push(top);
    }
    return out;
  }

  /** Align the selected lines. The same alignment again puts them back to the note's own. */
  function align(where) {
    const saved = saveSelection();
    if (!saved) return;
    normalizeBody();
    restoreSelection(saved, new Map());
    const targets = alignTargets();
    if (!targets.length) return;
    const cls = `al-${where}`;
    const off = targets.every((el) => el.classList.contains(cls));
    // The whole note selected (Ctrl+A): the title goes along.
    if (wholeNoteSelected()) setTitleAlign(off ? null : where);
    if (!off && where === noteDefault() && targets.every((el) => !ownAlign(el))) return; // the note already does that
    for (const el of targets) {
      el.classList.remove(...ALIGN_CLASSES);
      if (!off) el.classList.add(cls);
      if (!el.classList.length) el.removeAttribute('class');
    }
  }

  /** Is all of the note selected (Ctrl+A), not just part of its first or last line? */
  function wholeNoteSelected() {
    const sel = selectionInBody();
    if (!sel || sel.isCollapsed) return false;
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    const all = norm(els.body.innerText);
    return !!all && norm(sel.toString()) === all;
  }

  function alignMenu(anchor) {
    const saved = saveSelection();
    const again = () => { if (saved) restoreSelection(saved, new Map()); else focusBody(true); };
    const block = currentBlock();
    const own = block && block !== els.body ? ownAlign(block) : null;
    const cap = (w) => w[0].toUpperCase() + w.slice(1);
    const item = (where, label, keys) => ({
      label, keys, icon: `align${cap(where)}`, checked: own === where,
      run: () => { again(); if (own !== where) run(`align${cap(where)}`); },
    });
    const titleItem = (where, label, keys) => ({ label, keys, icon: `align${cap(where)}`, checked: page.titleAlign === where, run: () => alignTitle(where) });
    const layout = Settings.get('noteLayout');
    const whole = (value, label, icon) => ({ label, icon, checked: layout === value, run: () => Settings.set('noteLayout', value) });
    const inTitle = document.activeElement === els.title;
    const lineItems = [
      { header: 'This line' },
      item('left', 'All the way to the left side', 'Ctrl+Shift+L'),
      item('center', 'Centred', 'Ctrl+Shift+E'),
      item('right', 'All the way to the right side', 'Ctrl+Shift+R'),
      { label: 'Same as the whole note', icon: 'undo', checked: !own, run: () => {
        again(); record('format');
        if (wholeNoteSelected()) setTitleAlign(null);
        for (const el of alignTargets()) { el.classList.remove(...ALIGN_CLASSES); if (!el.classList.length) el.removeAttribute('class'); }
        changed();
      } },
    ];
    // Typing in the title: the menu is about the title first.
    const titleItems = [
      { header: 'Title' },
      titleItem('left', 'Title all the way to the left side', inTitle ? 'Ctrl+Shift+L' : null),
      titleItem('center', 'Title centred', inTitle ? 'Ctrl+Shift+E' : null),
      titleItem('right', 'Title all the way to the right side', inTitle ? 'Ctrl+Shift+R' : null),
      ...(inTitle ? [{ label: 'Same as the whole note', icon: 'undo', checked: !page.titleAlign, run: () => { record('format'); setTitleAlign(null); changed(); } }] : []),
    ];
    Menu.showAt(anchor, [
      ...(inTitle ? titleItems : lineItems),
      '-',
      ...(inTitle ? [] : [...titleItems, '-']),
      { header: 'All notes' },
      whole('side', 'Side: start at the left edge', 'alignLeft'),
      whole('middle', 'Middle: a column in the middle', 'notebox'),
      whole('center', 'Centred: every line centred', 'alignCenter'),
    ]);
  }

  /* ---------- inline formatting ---------- */

  function addLink() {
    const sel = selectionInBody();
    if (!sel) return;
    const range = sel.getRangeAt(0).cloneRange();
    const existing = closest('A');
    const input = prompt('Link address (leave empty to remove the link)', existing ? existing.getAttribute('href') : 'https://');
    if (input === null) return;
    els.body.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    const url = input.trim();
    record('format');
    if (!url) {
      if (existing) { const r = document.createRange(); r.selectNodeContents(existing); sel.removeAllRanges(); sel.addRange(r); exec('unlink'); }
      changed();
      return;
    }
    const href = /^(https?:|mailto:|tel:|#|\/)/i.test(url) ? url : `https://${url}`;
    if (range.collapsed) exec('insertHTML', `<a href="${Util.esc(href)}">${Util.esc(url)}</a>&nbsp;`);
    else exec('createLink', href);
    changed();
  }

  /** Highlight the selection (or toggle it off if it's already that colour). */
  function highlight(color = hlColor) {
    const sel = selectionInBody();
    if (!sel) return;
    if (sel.isCollapsed) {
      const m = closest('MARK');
      if (m) { unwrap(m); return; }
      Util.toast('Select some text to highlight it');
      return;
    }
    const r = sel.getRangeAt(0);
    const a = closest('MARK', r.startContainer);
    const b = closest('MARK', r.endContainer);
    hlColor = color;
    updateHlBar();
    if (a && a === b && a.classList.contains(`hl-${color}`)) { // already highlighted: remove
      const saved = saveSelection();
      unwrap(a);
      restoreSelection(saved, new Map());
      return;
    }
    exec('styleWithCSS', true);
    exec('hiliteColor', SENTINEL);
    exec('styleWithCSS', false);
    const saved = saveSelection();
    for (const span of [...els.body.querySelectorAll('[style]')]) {
      if (!/background-color:\s*rgb\(1,\s*2,\s*3\)/i.test(span.getAttribute('style') || '')) continue;
      const m = document.createElement('mark');
      m.className = `hl hl-${color}`;
      m.append(...span.childNodes);
      span.replaceWith(m);
    }
    restoreSelection(saved, new Map());
  }

  function removeHighlight() {
    const sel = selectionInBody();
    if (!sel) return;
    const r = sel.getRangeAt(0);
    const marks = [...els.body.querySelectorAll('mark')].filter((m) => r.intersectsNode(m));
    const around = closest('MARK');
    if (around && !marks.includes(around)) marks.push(around);
    if (!marks.length) return;
    const saved = saveSelection();
    marks.forEach(unwrap);
    restoreSelection(saved, new Map());
  }

  function highlightMenu(anchor) {
    const saved = saveSelection();
    const again = () => { if (saved) restoreSelection(saved, new Map()); };
    Menu.showAt(anchor, [
      { header: 'Highlight colour' },
      { swatches: Object.values(HL), current: HL[hlColor], run: (hex) => {
        again();
        const name = Object.keys(HL).find((k) => HL[k] === hex) || 'yellow';
        run('highlight', null, name);
      } },
      '-',
      { label: 'Remove highlight', icon: 'x', run: () => { again(); record('format'); removeHighlight(); changed(); } },
    ]);
  }

  function updateHlBar() { if (els.hlBar) els.hlBar.style.background = HL[hlColor]; }

  /** `inline code` for the selection (or remove it). */
  function inlineCode() {
    const sel = selectionInBody();
    if (!sel) return;
    const code = closest('CODE');
    if (code && !closest('PRE')) { unwrap(code); return; }
    if (sel.isCollapsed) { Util.toast('Select some text first — or type `code` between backticks'); return; }
    const text = sel.toString();
    if (text.includes('\n')) { toggleBlock('pre'); return; }
    exec('insertHTML', `<code>${Util.esc(text)}</code>`);
  }

  function toggleChecked() {
    const li = closest('LI');
    if (li && li.parentElement.classList.contains('checklist')) li.classList.toggle('checked');
  }

  /** Toolbar buttons and shortcuts. */
  function run(cmd, btn, arg) {
    if (!page) return;
    if (cmd === 'undo') { undo(); return; }
    if (cmd === 'redo') { redo(); return; }
    if (cmd === 'image') { pickImages(); return; }
    if (cmd === 'alignMenu') { alignMenu(btn); return; }
    if (!selectionInBody()) focusBody(true);
    if (cmd === 'highlightMenu') { highlightMenu(btn); return; }
    if (cmd === 'link') { addLink(); return; }
    record('format');
    switch (cmd) {
      case 'h1': case 'h2': case 'h3': toggleBlock(cmd); break;
      case 'p': setBlock('p'); break;
      case 'quote': toggleBlock('blockquote'); break;
      case 'code': toggleBlock('pre'); break;
      case 'bold': case 'italic': case 'underline': case 'strikeThrough': exec(cmd); break;
      case 'inlineCode': inlineCode(); break;
      case 'highlight': highlight(arg); break;
      case 'ul': toggleList('ul'); break;
      case 'ol': toggleList('ol'); break;
      case 'check': toggleList('check'); break;
      case 'toggleChecked': toggleChecked(); break;
      case 'hr': exec('insertHorizontalRule'); break;
      case 'alignLeft': align('left'); break;
      case 'alignCenter': align('center'); break;
      case 'alignRight': align('right'); break;
    }
    changed();
  }

  /* ---------- pictures ---------- */

  /** Fill in picture sources (pages only store the picture id). */
  function hydrateImages(root = els.body) {
    for (const img of root.querySelectorAll('img[data-img]')) {
      if (img.getAttribute('src')) continue;
      const id = img.dataset.img;
      img.addEventListener('load', scheduleDraw, { once: true });
      Images.url(id).then((u) => {
        if (img.dataset.img !== id) return;
        if (u) { img.src = u; img.classList.remove('missing'); } else img.classList.add('missing');
      });
    }
  }

  async function insertImages(files) {
    if (!page || !files.length) return;
    const p = page;
    let sel = selectionInBody();
    if (!sel) { focusBody(true); sel = selectionInBody(); }
    const saved = saveSelection();
    const added = [];
    for (const f of files) {
      try { added.push(await Images.add(f)); }
      catch (err) { Util.toast(err.message || 'Could not add that picture'); }
    }
    if (!added.length || page !== p) return;
    if (saved) restoreSelection(saved, new Map());
    record('image');
    // Put the pictures in their own paragraph(s) after the current block.
    let block = saved ? saved.sc : null;
    while (block && block.parentNode !== els.body) block = block.parentNode;
    let last = null;
    for (const im of added) {
      const para = document.createElement('p');
      const img = document.createElement('img');
      img.dataset.img = im.id;
      img.dataset.size = im.width < 300 ? 's' : 'm';
      img.alt = '';
      para.appendChild(img);
      if (!last && block && block.nodeType === 1 && !block.textContent.trim() && !block.querySelector('img,hr') && block.nodeName === 'P') block.replaceWith(para);
      else if (last) last.after(para);
      else if (block) block.after(para);
      else els.body.appendChild(para);
      last = para;
    }
    let next = last.nextElementSibling;
    if (!next || next.querySelector('img')) {
      next = document.createElement('p');
      next.innerHTML = '<br>';
      last.after(next);
    }
    hydrateImages();
    placeCaret(next, false);
    changed();
  }

  async function pickImages() {
    if (!page) return;
    const saved = saveSelection();
    const files = await Images.pick(true);
    if (!files.length) return;
    els.body.focus({ preventScroll: true });
    if (saved) restoreSelection(saved, new Map());
    insertImages(files);
  }

  function onDrop(e) {
    if (!page) return;
    const files = Images.filesFrom(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    els.body.focus({ preventScroll: true });
    if (r && els.body.contains(r.startContainer)) {
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } else {
      focusBody(true);
    }
    insertImages(files);
  }

  function selectImage(img) {
    if (selectedImg === img) return;
    deselectImage();
    selectedImg = img;
    img.classList.add('selected');
    els.imgTools.hidden = false;
    syncImgTools();
    positionImgTools();
    scheduleDraw();
  }

  function deselectImage() {
    if (selectedImg) { selectedImg.classList.remove('selected'); scheduleDraw(); }
    selectedImg = null;
    if (els) els.imgTools.hidden = true;
  }

  function syncImgTools() {
    const img = selectedImg;
    if (!img) return;
    const block = imgBlock(img);
    const al = (block && ownAlign(block)) || noteDefault();
    els.imgTools.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('active', b.dataset.size === (img.dataset.size || 'm')));
    els.imgTools.querySelectorAll('[data-img-align]').forEach((b) => b.classList.toggle('active', b.dataset.imgAlign === al));
    els.imgTools.querySelector('[data-img-act="unlink"]').hidden = !keysOf(img).some((k) => blockByKey(k));
  }

  function positionImgTools() {
    if (!selectedImg || !els || els.imgTools.hidden) return;
    const r = selectedImg.getBoundingClientRect();
    const pr = els.page.getBoundingClientRect();
    const half = els.imgTools.offsetWidth / 2;
    const x = r.left - pr.left + r.width / 2;
    els.imgTools.style.left = `${Math.max(half + 4, Math.min(pr.width - half - 4, x))}px`;
    els.imgTools.style.top = `${r.top - pr.top + 10}px`;
  }

  /** The paragraph a picture sits in (where its alignment is set). */
  function imgBlock(img) {
    const p = img.parentElement;
    return p && p !== els.body && /^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/.test(p.nodeName) ? p : null;
  }

  function alignImage(where) {
    const img = selectedImg;
    if (!img) return;
    record('format');
    let block = imgBlock(img);
    if (!block) { // a bare picture: give it a paragraph
      block = document.createElement('p');
      img.before(block);
      block.appendChild(img);
    }
    block.classList.remove(...ALIGN_CLASSES);
    if (where !== noteDefault()) block.classList.add(`al-${where}`);
    if (!block.classList.length) block.removeAttribute('class');
    changed();
    syncImgTools();
    requestAnimationFrame(positionImgTools);
  }

  function deleteSelectedImage() {
    const img = selectedImg;
    if (!img) return;
    record('delete-image');
    deselectImage();
    const para = img.parentElement;
    img.remove();
    if (para && para !== els.body && !para.textContent.trim() && !para.querySelector('img,br,hr')) para.innerHTML = '<br>';
    if (para && para !== els.body) placeCaret(para, false);
    changed();
  }

  function onImgToolClick(e) {
    const btn = e.target.closest('button');
    if (!btn || !selectedImg) return;
    if (btn.dataset.size) {
      record('format');
      selectedImg.dataset.size = btn.dataset.size;
      els.imgTools.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('active', b === btn));
      changed();
      requestAnimationFrame(positionImgTools);
    } else if (btn.dataset.imgAlign) {
      alignImage(btn.dataset.imgAlign);
    } else if (btn.dataset.imgAct === 'link') {
      startLinking(selectedImg);
    } else if (btn.dataset.imgAct === 'unlink') {
      const img = selectedImg;
      record('unlink');
      delete img.dataset.to;
      changed();
      syncImgTools();
      Util.toast('Lines removed', { label: 'Undo', run: undo });
    } else if (btn.dataset.imgAct === 'delete') {
      deleteSelectedImage();
    } else if (btn.dataset.imgAct === 'open') {
      Images.url(selectedImg.dataset.img).then((u) => { if (u) window.open(u, '_blank'); });
    }
  }

  /* ---------- lines from pictures to text ----------
   * A picture keeps the keys of the blocks it points to (<img data-to="k1 k2">);
   * a paragraph / list carries its key (<p data-k="k1">). */

  const keysOf = (img) => (img.dataset.to || '').split(' ').filter(Boolean);
  const blockByKey = (k) => (KEY_RE.test(k) ? els.body.querySelector(`[data-k="${k}"]`) : null);
  const newKey = () => {
    let k;
    do k = Math.random().toString(36).slice(2, 8).padEnd(6, '0'); while (els.body.querySelector(`[data-k="${k}"]`));
    return k;
  };

  /** Paragraphs, headings, quotes, code and whole lists with some text in them. */
  function linkable(block, img) {
    return !!block && block.parentNode === els.body && block !== topBlock(img)
      && /^(P|DIV|H1|H2|H3|BLOCKQUOTE|PRE|UL|OL)$/.test(block.nodeName) && !!block.textContent.trim();
  }

  /** Connect a picture to a block, or remove the line if they're already connected. */
  function toggleLine(img, block) {
    record('link');
    const k = block.dataset.k || newKey();
    block.dataset.k = k;
    const keys = keysOf(img);
    const removing = keys.includes(k);
    if (removing) img.dataset.to = keys.filter((x) => x !== k).join(' ');
    else { img.dataset.to = [...keys, k].join(' '); freshKey = k; }
    if (!img.dataset.to) delete img.dataset.to;
    changed();
    syncImgTools();
    Util.toast(removing ? 'Line removed' : 'Connected', { label: 'Undo', run: undo });
  }

  function removeLine(img, k) {
    if (!img || !els.body.contains(img)) return;
    record('unlink');
    const keys = keysOf(img).filter((x) => x !== k);
    if (keys.length) img.dataset.to = keys.join(' '); else delete img.dataset.to;
    hoverLine = null;
    els.linkX.hidden = true;
    changed();
    syncImgTools();
  }

  /** Enter copies a block's attributes onto the new line: a key must stay on one block only. */
  function fixKeys() {
    const seen = new Map();
    for (const el of els.body.querySelectorAll('[data-k]')) {
      const k = el.dataset.k;
      const other = seen.get(k);
      if (!other) { seen.set(k, el); continue; }
      const keep = el.textContent.trim().length > other.textContent.trim().length ? el : other;
      delete (keep === el ? other : el).dataset.k;
      seen.set(k, keep);
    }
  }

  function startLinking(img) {
    cancelLinking();
    if (!img || !els.body.contains(img)) return;
    linking = { img, target: null, x: 0, y: 0 };
    hoverLine = null;
    els.linkX.hidden = true;
    els.imgTools.hidden = true;
    els.page.classList.add('pic-linking');
    document.addEventListener('pointermove', onLinkMove, true);
    document.addEventListener('mousedown', onLinkDown, true);
    document.addEventListener('keydown', onLinkKey, true);
    Util.toast('Click a paragraph or a list to connect it to the picture', { label: 'Cancel', run: cancelLinking });
  }

  function cancelLinking() {
    if (!linking) return;
    linking = null;
    els.page.classList.remove('pic-linking');
    document.removeEventListener('pointermove', onLinkMove, true);
    document.removeEventListener('mousedown', onLinkDown, true);
    document.removeEventListener('keydown', onLinkKey, true);
    if (selectedImg) { els.imgTools.hidden = false; syncImgTools(); positionImgTools(); }
    scheduleDraw();
  }

  /** The block under a point, also when pointing into the margin next to it. */
  function linkTargetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    let block = el && els.body.contains(el) && el !== els.body ? topBlock(el) : null;
    if (!block && el && els.page.contains(el)) {
      block = [...els.body.children].find((b) => { const r = b.getBoundingClientRect(); return y >= r.top && y <= r.bottom; }) || null;
    }
    return linkable(block, linking.img) ? block : null;
  }

  function onLinkMove(e) {
    if (!linking) return;
    linking.x = e.clientX;
    linking.y = e.clientY;
    linking.target = linkTargetAt(e.clientX, e.clientY);
    scheduleDraw();
  }

  function onLinkDown(e) {
    if (!linking) return;
    if (e.target.closest && e.target.closest('#toast')) return; // its Cancel button
    if (!els.page.contains(e.target)) { cancelLinking(); return; } // clicked elsewhere in the app
    e.preventDefault();
    e.stopPropagation();
    const img = linking.img;
    const target = linkTargetAt(e.clientX, e.clientY);
    cancelLinking();
    if (target) toggleLine(img, target);
    else if (e.target !== img) Util.toast('Not connected: click a paragraph or a list with text in it');
  }

  function onLinkKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      cancelLinking();
      const t = document.getElementById('toast');
      if (t) t.hidden = true; // the "click a paragraph" hint
    }
  }

  let unhoverTimer = 0;
  function unhoverSoon() {
    clearTimeout(unhoverTimer);
    unhoverTimer = setTimeout(() => { hoverLine = null; els.linkX.hidden = true; drawLinks(); }, 220);
  }

  function scheduleDraw() {
    if (!drawQueued) drawQueued = requestAnimationFrame(drawLinks);
  }

  /** Where a line meets a block: its edge on the side the text is on. */
  function blockAnchor(block) {
    const B = block.getBoundingClientRect();
    const isList = block.nodeName === 'UL' || block.nodeName === 'OL';
    const ref = isList ? block.querySelector('li') || block : block;
    const al = alignOf(ref);
    if (al === 'right') return { side: 1, x: B.right, top: B.top, bottom: B.bottom, left: B.left, right: B.right };
    if (al === 'center' && !block.classList.contains('checklist')) {
      const left = textLeft(block);
      const em = parseFloat(getComputedStyle(ref).fontSize) || 16;
      if (left !== null) return { side: -1, x: left - (isList ? 1.3 * em : 0), top: B.top, bottom: B.bottom, left: B.left, right: B.right };
    }
    return { side: -1, x: B.left, top: B.top, bottom: B.bottom, left: B.left, right: B.right };
  }

  /** Left edge of the text itself (a range over a list would measure whole list items). */
  function textLeft(block) {
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    let left = null;
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.data.trim()) continue;
      r.selectNodeContents(t);
      for (const rect of r.getClientRects()) if (rect.width && (left === null || rect.left < left)) left = rect.left;
    }
    return left;
  }

  /** Curve from the picture's side, out into the margin and back to a bracket beside the block. */
  function lineGeometry(P, A, pr, room, spread = 0) {
    const s = A.side; // -1 = left margin, 1 = right
    const x0 = (s < 0 ? P.left - 4 : P.right + 4) - pr.left;
    const y0 = P.top + P.height / 2 - pr.top + spread;
    const x1 = A.x + s * 10 - pr.left;
    const top = A.top - pr.top + 2, bottom = Math.max(A.bottom - pr.top - 2, A.top - pr.top + 6);
    const y1 = (top + bottom) / 2;
    const bend = Math.min(110, Math.max(24, Math.abs(y1 - y0) * 0.18 + 16)); // farther text: wider curve, so lines nest
    let a = s < 0 ? Math.min(x0, x1) - bend : Math.max(x0, x1) + bend;
    a = s < 0 ? Math.max(a, Math.min(room.left, Math.min(x0, x1) - 6)) : Math.min(a, Math.max(room.right, Math.max(x0, x1) + 6));
    const hook = -s * 4;
    return {
      d: `M${x0},${y0} C${a},${y0} ${a},${y1} ${x1},${y1}`,
      bracket: `M${x1 + hook},${top} Q${x1},${top} ${x1},${top + 4} L${x1},${bottom - 4} Q${x1},${bottom} ${x1 + hook},${bottom}`,
      start: { x: x0, y: y0 },
      mid: { x: (x0 + x1 + 6 * a) / 8, y: (y0 + y1) / 2 },
      glow: (() => { // soft highlight behind the block and its bracket
        const lo = Math.min(A.left - pr.left, x1) - 8, hi = Math.max(A.right - pr.left, x1) + 8;
        return { x: lo, y: A.top - pr.top - 4, w: hi - lo, h: A.bottom - A.top + 8 };
      })(),
    };
  }

  let lineData = [];
  function drawLinks() {
    drawQueued = 0;
    if (!els) return;
    const svg = els.links;
    const imgs = page ? [...els.body.querySelectorAll('img[data-to]')] : [];
    if (!imgs.length && !linking) {
      lineData = [];
      if (svg.firstChild) svg.textContent = '';
      els.linkX.hidden = true;
      return;
    }
    const pr = els.page.getBoundingClientRect();
    const sr = els.scroll.getBoundingClientRect();
    const room = { left: sr.left + 6 - pr.left, right: sr.right - 16 - pr.left };
    const glowRect = (g) => `<rect class="pl-glow" x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="8"/>`;
    lineData = [];
    let html = '';
    let hoverMid = null;
    for (const img of imgs) {
      if (img.offsetParent === null) continue; // not shown
      const P = img.getBoundingClientRect();
      // Each line leaves from its own spot on the picture's edge, in the order of the text
      // it goes to (top to bottom), so they fan out instead of crossing.
      const lines = keysOf(img).map((k) => ({ k, block: blockByKey(k) })).filter((l) => l.block && linkable(l.block, img))
        .map((l) => ({ ...l, A: blockAnchor(l.block) }))
        .sort((a, b) => a.A.top - b.A.top);
      const sides = { '-1': lines.filter((l) => l.A.side < 0), 1: lines.filter((l) => l.A.side > 0) };
      const gap = (n) => Math.min(12, (P.height - 16) / Math.max(1, n - 1));
      for (const { k, block, A } of lines) {
        const group = sides[A.side];
        const n = group.length;
        const spread = n > 1 ? (group.findIndex((l) => l.k === k) - (n - 1) / 2) * gap(n) : 0;
        const geo = lineGeometry(P, A, pr, room, spread);
        const i = lineData.push({ img, k }) - 1;
        const hovered = hoverLine && hoverLine.img === img && hoverLine.k === k;
        if (hovered) hoverMid = geo.mid;
        const on = hovered || img === selectedImg || (linking && linking.img === img && linking.target === block);
        const draw = freshKey === k && Util.motion();
        html += `<g class="pl${on ? ' on' : ''}${hovered ? ' hover' : ''}${draw ? ' draw' : ''}" data-i="${i}">`
          + glowRect(geo.glow)
          + `<path class="pl-line" d="${geo.d}"${draw ? ' pathLength="1"' : ''}/>`
          + `<path class="pl-bracket" d="${geo.bracket}"/>`
          + `<circle class="pl-dot" cx="${geo.start.x}" cy="${geo.start.y}" r="3.5"/>`
          + `<path class="pl-hit" d="${geo.d}"/></g>`;
      }
    }
    freshKey = null;
    if (linking && els.body.contains(linking.img)) { // preview while choosing
      const P = linking.img.getBoundingClientRect();
      const t = linking.target;
      if (t) {
        const geo = lineGeometry(P, blockAnchor(t), pr, room);
        const already = keysOf(linking.img).includes(t.dataset.k);
        html += `<g class="pl on preview${already ? ' undo' : ''}">${glowRect(geo.glow)}<path class="pl-line" d="${geo.d}"/><path class="pl-bracket" d="${geo.bracket}"/><circle class="pl-dot" cx="${geo.start.x}" cy="${geo.start.y}" r="3.5"/></g>`;
      } else if (linking.x || linking.y) {
        const x0 = P.left + P.width / 2 - pr.left, y0 = P.top + P.height / 2 - pr.top;
        html += `<g class="pl on preview"><path class="pl-line" d="M${x0},${y0} L${linking.x - pr.left},${linking.y - pr.top}"/></g>`;
      }
    }
    svg.innerHTML = html;
    if (hoverMid && !linking) {
      els.linkX.hidden = false;
      els.linkX.style.left = `${hoverMid.x}px`;
      els.linkX.style.top = `${hoverMid.y}px`;
    } else if (!hoverLine) els.linkX.hidden = true;
  }

  /* ---------- events ---------- */

  function onBeforeInput(e) {
    if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); return; }
    if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); return; }
    const t = e.inputType;
    record(t === 'insertText' || t === 'insertCompositionText' ? 'typing' : t.startsWith('delete') ? 'delete' : 'edit');
  }

  function onKeyDown(e) {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

    const alignKey = mod && e.shiftKey && !e.altKey ? { l: 'left', e: 'center', r: 'right' }[key] : null;
    if (selectedImg) {
      if (alignKey) { e.preventDefault(); e.stopPropagation(); alignImage(alignKey); return; }
      if (key === 'Backspace' || key === 'Delete') { e.preventDefault(); deleteSelectedImage(); return; }
      if (key === 'Escape') { deselectImage(); return; }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(key)) deselectImage();
    }

    // Navigation breaks the current typing step, so undo doesn't swallow too much.
    if (/^(Arrow|Home|End|Page)/.test(key)) { if (page) hist().kind = ''; return; }

    if (mod && !e.altKey) {
      let cmd = null;
      if (key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (key === 'y') { e.preventDefault(); redo(); return; }
      if (e.shiftKey) {
        if (e.code === 'Digit7') cmd = 'ol';
        else if (e.code === 'Digit8') cmd = 'ul';
        else if (e.code === 'Digit9') cmd = 'check';
        else if (key === 'h') cmd = 'highlight';
        else if (key === 'x' || key === 's') cmd = 'strikeThrough';
        else if (key === 'i') cmd = 'image';
        else if (alignKey) cmd = `align${alignKey[0].toUpperCase()}${alignKey.slice(1)}`;
      } else if (key === 'e') cmd = 'inlineCode';
      else if (key === 'Enter') cmd = 'toggleChecked';
      else if (key === 'k') {
        const sel = selectionInBody();
        if (sel && (!sel.isCollapsed || closest('A'))) cmd = 'link'; // otherwise Ctrl+K opens the page switcher
      }
      if (cmd) { e.preventDefault(); e.stopPropagation(); run(cmd); }
      return;
    }
    if (mod && e.altKey && !e.shiftKey) {
      const heading = { Digit1: 'h1', Digit2: 'h2', Digit3: 'h3', Digit0: 'p' }[e.code];
      if (heading) { e.preventDefault(); e.stopPropagation(); run(heading); }
      return;
    }

    if (key === ' ' && !e.altKey) {
      if (tryMarkdown()) e.preventDefault();
    } else if (key === 'Tab') {
      e.preventDefault();
      record('indent');
      if (closest('LI')) exec(e.shiftKey ? 'outdent' : 'indent');
      else if (!e.shiftKey) exec('insertText', '    ');
      changed();
    } else if (key === 'Enter' && page) {
      hist().kind = ''; // a new line starts a new undo step
    }
  }

  /** Convert "# " / "- " / "[] " … at the start of a paragraph, and `code` + space. */
  function tryMarkdown() {
    let sel = selectionInBody();
    if (!sel || !sel.isCollapsed || sel.anchorNode.nodeType !== 3) return false;
    const before = sel.anchorNode.textContent.slice(0, sel.anchorOffset);

    // `inline code`
    const tick = before.match(/`([^`\n]+)`$/);
    if (tick && !closest('PRE') && !closest('CODE')) {
      record('format');
      const r = document.createRange();
      r.setStart(sel.anchorNode, sel.anchorOffset - tick[0].length);
      r.setEnd(sel.anchorNode, sel.anchorOffset);
      sel.removeAllRanges();
      sel.addRange(r);
      exec('insertHTML', `<code>${Util.esc(tick[1])}</code>&nbsp;`);
      changed();
      return true;
    }

    const marker = before.replace(/ /g, ' ');
    const rule = markdownRule(marker);
    if (!rule) return false;

    let block = currentBlock();
    record('format');
    if (block === els.body) { // bare text directly in the editor: wrap it first
      setBlock('p');
      block = currentBlock();
      sel = selectionInBody();
    }
    if (!block || !sel || !/^(P|DIV)$/.test(block.nodeName)) { dropPending(); return false; }

    const range = document.createRange();
    range.setStart(block, 0);
    range.setEnd(sel.anchorNode, sel.anchorOffset);
    if (range.toString().replace(/ /g, ' ') !== marker) { dropPending(); return false; } // marker must start the line

    sel.removeAllRanges();
    sel.addRange(range);
    exec('delete');
    rule();
    changed();
    return true;
  }

  function onInput(e) {
    // A fresh checklist item created with Enter should start unchecked.
    if (e.inputType === 'insertParagraph') {
      const li = closest('LI');
      if (li && li.parentElement.classList.contains('checklist') && !li.textContent.trim()) li.classList.remove('checked');
    }
    changed();
  }

  function onMouseDown(e) {
    if (page) hist().kind = ''; // clicking somewhere else starts a new undo step
    if (e.target.nodeName === 'IMG') return;
    if (selectedImg) deselectImage();
    // Clicking the checkbox area (left padding) of a checklist item toggles it.
    const li = e.target;
    if (li.nodeName !== 'LI' || !li.parentElement.classList.contains('checklist')) return;
    const cs = getComputedStyle(li);
    const r = li.getBoundingClientRect();
    const onBox = Settings.get('checkSide') === 'right'
      ? r.right - e.clientX <= (parseFloat(cs.paddingRight) || 28)
      : e.clientX - r.left <= (parseFloat(cs.paddingLeft) || 28);
    if (onBox) {
      e.preventDefault();
      record('check');
      li.classList.toggle('checked');
      changed();
    }
  }

  function onClick(e) {
    if (e.target.nodeName === 'IMG' && els.body.contains(e.target)) { selectImage(e.target); return; }
    const a = e.target.closest('a');
    if (a && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      window.open(a.href, '_blank', 'noopener');
    }
  }

  function onPaste(e) {
    const dt = e.clipboardData;
    if (!dt) return;
    const files = Images.filesFrom(dt);
    if (files.length) { e.preventDefault(); insertImages(files); return; }
    const html = dt.getData('text/html');
    const text = dt.getData('text/plain');
    if (!html && !text) return;
    e.preventDefault();
    record('paste');
    if (html) exec('insertHTML', sanitize(html, false, true));
    else exec('insertText', text);
    hydrateImages();
    changed();
  }

  /* ---------- state & UI ---------- */

  /** The note's HTML as saved: picture sources and selection marks removed. */
  function serialize() {
    const clone = els.body.cloneNode(true);
    for (const img of clone.querySelectorAll('img')) {
      img.removeAttribute('class');
      if (img.dataset.img) img.removeAttribute('src');
    }
    // Lines: drop keys no picture points to, and pointers to blocks that are gone.
    const keys = new Set([...clone.querySelectorAll('[data-k]')].map((el) => el.dataset.k));
    const used = new Set();
    for (const img of clone.querySelectorAll('img[data-to]')) {
      const ks = img.dataset.to.split(' ').filter((k) => keys.has(k));
      ks.forEach((k) => used.add(k));
      if (ks.length) img.dataset.to = ks.join(' '); else img.removeAttribute('data-to');
    }
    for (const el of clone.querySelectorAll('[data-k]')) if (!used.has(el.dataset.k)) el.removeAttribute('data-k');
    return clone.innerHTML;
  }

  function changed() {
    if (!page) return;
    commitHistory();
    fixKeys();
    ensureTrailingParagraph();
    page.content = serialize();
    Store.touch(page);
    updatePlaceholder();
    updateMeta();
    updateToolbarState();
    updateUndoButtons();
    if (selectedImg) { syncImgTools(); positionImgTools(); }
    scheduleDraw();
  }

  /* Keep a paragraph after a final code block / quote / divider so you can always type below it. */
  function ensureTrailingParagraph() {
    const last = els.body.lastElementChild;
    if (last && /^(PRE|BLOCKQUOTE|HR)$/.test(last.nodeName)) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      els.body.appendChild(p);
    }
  }

  function updatePlaceholder() {
    const empty = !els.body.textContent.trim() && !els.body.querySelector('li,hr,h1,h2,h3,blockquote,pre,img');
    els.body.classList.toggle('is-empty', empty);
  }

  function updateMeta() {
    if (!page) return;
    const words = (els.body.innerText.match(/\S+/g) || []).length;
    const pics = els.body.querySelectorAll('img').length;
    els.meta.textContent = `${words} word${words === 1 ? '' : 's'}${pics ? ` · ${pics} picture${pics === 1 ? '' : 's'}` : ''} · Edited ${Util.timeAgo(page.updatedAt)}`;
  }

  function updateToolbarState() {
    if (!page || !selectionInBody()) return;
    const block = currentBlock();
    const tag = block ? block.nodeName : '';
    const ul = closest('UL');
    const isCheck = !!(ul && ul.classList.contains('checklist'));
    const state = {
      h1: tag === 'H1', h2: tag === 'H2', h3: tag === 'H3',
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strikeThrough: document.queryCommandState('strikeThrough'),
      inlineCode: !!closest('CODE') && !closest('PRE'),
      highlight: !!closest('MARK'),
      ul: !!ul && !isCheck, ol: !!closest('OL'), check: isCheck,
      quote: !!closest('BLOCKQUOTE'), code: !!closest('PRE'), link: !!closest('A'),
    };
    els.toolbar.querySelectorAll('button[data-cmd]').forEach((b) => {
      b.classList.toggle('active', !!state[b.dataset.cmd]);
    });
    // The alignment button shows how the current line is aligned.
    setAlignIcon(block && block !== els.body ? alignOf(block) : noteDefault() || 'left');
  }

  /* ---------- sanitizing (paste + imported files) ---------- */

  const ALLOWED = new Set(['P', 'DIV', 'BR', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'A', 'BLOCKQUOTE', 'PRE', 'CODE', 'HR', 'MARK', 'IMG']);
  const DROP = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|NOSCRIPT|META|LINK|TITLE|SVG|MATH|FORM|INPUT|BUTTON|SELECT|TEXTAREA)$/;
  const HEADING = { H4: 'H3', H5: 'H3', H6: 'H3' };
  const HL_CLASS = /^hl-(yellow|green|blue|pink|purple|orange)$/;

  const BLOCK_TAGS = /^(P|DIV|H1|H2|H3|BLOCKQUOTE|PRE|UL|OL|LI)$/;
  const KEEP_CLASSES = new Set(['checklist', 'checked', ...ALIGN_CLASSES]);
  const TO_RE = /^[a-z0-9]{4,12}( [a-z0-9]{4,12}){0,49}$/;

  let keepImages = true;
  let keepLines = true;
  /** Clean pasted / imported HTML down to what notes support.
   *  noImages: drop pictures too (note boxes). pasted: drop picture lines (their keys belong to another note). */
  function sanitize(html, noImages = false, pasted = false) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    keepImages = !noImages;
    keepLines = !noImages && !pasted;
    try { clean(doc.body, doc); } finally { keepImages = true; keepLines = true; }
    return doc.body.innerHTML;
  }

  function keepAttr(el, attr) {
    const v = attr.value.trim();
    switch (el.nodeName) {
      case 'A': return attr.name === 'href' && /^(https?:|mailto:|tel:|#|\/)/i.test(v);
      case 'MARK': return attr.name === 'class';
      case 'IMG':
        return (attr.name === 'data-img' && Images.isId(v))
          || (attr.name === 'data-size' && /^(s|m|l)$/.test(v))
          || (attr.name === 'src' && /^https:\/\//i.test(v) && !el.hasAttribute('data-img'))
          || (attr.name === 'data-to' && keepLines && TO_RE.test(v))
          || attr.name === 'alt';
      default:
        return BLOCK_TAGS.test(el.nodeName)
          && (attr.name === 'class' || (attr.name === 'data-k' && keepLines && KEY_RE.test(v)));
    }
  }

  /** "center" / "right" from pasted HTML (style="text-align: center" or align="right"). */
  function pastedAlign(el) {
    if (!BLOCK_TAGS.test(el.nodeName)) return null;
    const m = (el.getAttribute('style') || '').match(/text-align\s*:\s*(center|right|left)/i) || (el.getAttribute('align') || '').match(/^(center|right|left)$/i);
    return m ? m[1].toLowerCase() : null;
  }

  function clean(node, doc) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) continue;
      if (child.nodeType !== 1) { child.remove(); continue; }
      const name = child.nodeName.toUpperCase();
      if (DROP.test(name) || (name === 'IMG' && !keepImages)) { child.remove(); continue; }

      let el = child;
      if (HEADING[name]) { // map h4–h6 down to h3
        el = doc.createElement(HEADING[name]);
        el.append(...child.childNodes);
        child.replaceWith(el);
      }
      // Google Docs wraps everything in <b style="font-weight:normal">.
      const fakeBold = name === 'B' && /font-weight:\s*(normal|400)/i.test(child.getAttribute('style') || '');
      if (!ALLOWED.has(el.nodeName) || fakeBold) {
        clean(el, doc);
        el.replaceWith(...el.childNodes);
        continue;
      }
      const pasteAl = pastedAlign(el);
      for (const attr of [...el.attributes]) if (!keepAttr(el, attr)) el.removeAttribute(attr.name);
      if (el.nodeName === 'IMG') {
        if (!el.hasAttribute('data-img') && !el.hasAttribute('src')) { el.remove(); continue; }
        if (!el.hasAttribute('data-size')) el.dataset.size = 'm';
      }
      if (el.nodeName === 'MARK') {
        const color = [...el.classList].find((c) => HL_CLASS.test(c)) || 'hl-yellow';
        el.className = `hl ${color}`;
      } else if (el.hasAttribute('class') || pasteAl) {
        const allowed = [...el.classList].filter((c) => KEEP_CLASSES.has(c));
        if (pasteAl && pasteAl !== 'left' && !allowed.some((c) => ALIGN_CLASSES.includes(c))) allowed.push(`al-${pasteAl}`);
        if (allowed.length) el.className = allowed.join(' '); else el.removeAttribute('class');
      }
      clean(el, doc);
    }
  }

  return { init, open, close, focusTitle, tick, undo, redo, undoTime, sanitize };
})();
