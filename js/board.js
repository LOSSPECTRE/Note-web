/* Board: an infinite, zoomable grid of boxes connected by lines.
 *
 * Coordinates: boxes live in "world" space. The world layer is transformed by
 * translate(view.x, view.y) scale(view.zoom), so screen = world * zoom + view.
 *
 * Tools: Select (V) and Snip (S — drag a frame to grab several boxes at once).
 * A board can be locked (L): the view is frozen (no panning or zooming) and
 * nothing can be changed — boxes can still be selected and copied.
 *
 * Two kinds of box: plain boxes (title + description) and note boxes (N), which
 * hold rich text (lists, checklists, headings, highlights) and scroll inside.
 *
 * "Floating": boxes drift in a slow wave and lines follow them; light pulses
 * travel along the lines (Settings → Boxes → Floating, Lines → Light pulses).
 */
const Board = (() => {
  let GRID = 20;    // grid size = snapping step (from settings)
  let BOX_W = 220;  // width of new boxes (from settings)
  const MIN_ZOOM = 0.2;
  const MAX_ZOOM = 2.5;
  const BOX_H = 80;
  const IMG_BOX_H = 30;  // picture boxes size to their picture
  const NOTE_W = 300;    // new note boxes
  const NOTE_H = 220;
  const NOTE_MIN_H = 110;
  const TEXT_W = 360;    // free text wraps at this width (drag its corner to change)
  // Floating: how far boxes drift (px) and how long one wave takes (s).
  const FLOAT = { calm: { amp: 2.2, period: 5.5 }, lively: { amp: 4.5, period: 3.6 } };
  const PULSE_S = 2.8;   // one light pulse along a line
  const DRAW_MS = 520;   // line draw-in animation
  const COLORS = [null, '#facc15', '#fb923c', '#f87171', '#f472b6', '#a78bfa', '#60a5fa', '#2dd4bf', '#4ade80'];
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DIRS = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

  // Use plain-text editing where the browser supports it (no pasted styling).
  const EDITABLE = (() => {
    const d = document.createElement('div');
    try { d.contentEditable = 'plaintext-only'; } catch (e) { return 'true'; }
    return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true';
  })();

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const snapValue = (v) => Math.round(v / GRID) * GRID;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : (word.endsWith('x') ? 'es' : 's')}`;

  let els = {};
  let page = null;
  const boxEls = new Map();      // box id -> element
  let selected = new Set();      // selected box ids (in the order they were picked)
  let selectedLink = null;       // selected link id
  let editing = null;            // { id, before } while a box is being edited
  let editingLabel = null;       // link id whose label is being edited
  let drag = null;               // active pointer gesture
  let spaceDown = false;
  let spacePanned = false;       // was Space used for panning (vs. tapped)?
  let lastNudge = 0;
  let liveColor = false;         // custom colour picker is being dragged (one undo step)
  let tool = 'select';           // select | snip | text (click the grid to write there)
  let hoverLink = null;          // line under the pointer (shows the × button)
  let hoverTimer = null;
  let clipboard = null;          // { text, boxes, links, at, pastes }
  let pointer = null;            // last pointer position over the board (client coords)
  let intro = false;             // first render after opening: stagger the entrance
  let lockHintAt = 0;
  let pasteFallback = null;
  const histories = new Map();   // page id -> { undo: [{s, t}], redo: [{s, t}] }
  const linkSeen = new Map();    // link id -> time its draw-in animation starts
  const displayPos = new Map();  // box id -> {x, y} while gliding to its real position
  const floatOff = new Map();    // box id -> {x, y} current floating offset
  const floatState = new Map();  // box id -> { el, anim, k (0..1 how much it floats), shown, amp, dur, ph }
  const sizeCache = new Map();   // box id -> {w, h} last measured size (floating avoids re-measuring)
  let life = { raf: 0, cfg: null, frame: 0 };
  const noteSrc = new WeakMap(); // note body element -> HTML it was last rendered from
  let prevSelected = new Set();  // to pop boxes that just got selected
  const tweenFrom = new Map();
  let tween = { start: 0, dur: 0, raf: 0 };
  let viewAnim = { raf: 0, target: null };

  const getBox = (id) => page.boxes.find((b) => b.id === id);
  const getLink = (id) => page.links.find((l) => l.id === id);
  const snapEnabled = (e) => !!Settings.get('snap') && !(e && e.altKey);
  const isActive = () => !!page && !els.view.hidden && !document.querySelector('dialog[open]');

  /* =====================================================================
     Setup
     ===================================================================== */

  function init() {
    els = {
      view: $('board-view'), viewport: $('board-viewport'), world: $('board-world'),
      links: $('links-layer'), linksFx: $('links-fx'), temp: $('temp-link'), labels: $('labels-layer'),
      boxes: $('boxes-layer'), fx: $('fx-layer'), frame: $('sel-frame'), selCount: $('sel-count'), linkDel: $('link-del'),
      marquee: $('marquee'), selBar: $('selection-bar'), swatches: $('swatches'),
      linkTools: $('link-tools'), boxTools: $('box-tools'), connectBtn: $('connect-btn'),
      disconnectBtn: $('disconnect-btn'), boxImageBtn: $('box-image-btn'),
      title: $('board-title'), undo: $('undo-btn'), redo: $('redo-btn'), snap: $('snap-btn'),
      lockBtn: $('lock-btn'), lockPill: $('lock-pill'), dock: $('tool-dock'), addBox: $('add-box'), addImage: $('add-image'),
      addNote: $('add-note-box'), textTool: $('text-tool'), zoomDock: $('zoom-dock'), noteTools: $('note-tools'),
      zoomLabel: $('zoom-label'), help: $('help-card'), empty: $('board-empty'), dropHint: $('drop-hint'),
      grid: $('board-grid'),
    };

    els.swatches.innerHTML = COLORS.map((c) =>
      `<button class="swatch" data-color="${c || ''}" style="--c:${c || 'var(--box-default)'}" data-tip="${c ? 'Colour' : 'Default colour'}" data-tip-pos="top"></button>`
    ).join('') + '<label class="swatch custom" data-tip="Pick any colour" data-tip-pos="top"><input type="color" id="custom-color" value="#7c83ff"></label>';
    els.customColor = $('custom-color');
    els.customSwatch = els.customColor.parentElement;
    els.customColor.addEventListener('input', () => { setColor(els.customColor.value, liveColor); liveColor = true; });
    els.customColor.addEventListener('change', () => { liveColor = false; });

    GRID = Number(Settings.get('gridSize')) || 20;
    BOX_W = Number(Settings.get('boxWidth')) || 220;
    Settings.on(applySettings);

    const vp = els.viewport;
    vp.addEventListener('pointerdown', onPointerDown);
    vp.addEventListener('dblclick', onDblClick);
    vp.addEventListener('wheel', onWheel, { passive: false });
    vp.addEventListener('contextmenu', onContextMenu);
    vp.addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY }; });
    vp.addEventListener('pointerleave', () => { pointer = null; });
    vp.addEventListener('pointerover', onPointerOver);
    // Typing can scroll an overflow container to reveal the caret; keep it pinned.
    vp.addEventListener('scroll', () => { vp.scrollTop = 0; vp.scrollLeft = 0; });
    vp.addEventListener('dragover', onDragOver);
    vp.addEventListener('dragleave', (e) => { if (!vp.contains(e.relatedTarget)) els.dropHint.hidden = true; });
    vp.addEventListener('drop', onDrop);

    els.boxes.addEventListener('input', onBoxInput);
    els.boxes.addEventListener('keydown', onBoxKeyDown);
    els.boxes.addEventListener('focusout', onBoxFocusOut);
    els.boxes.addEventListener('paste', onPlainPaste);
    els.labels.addEventListener('paste', onPlainPaste);
    els.linkDel.addEventListener('click', () => deleteLink(els.linkDel.dataset.id));

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', (e) => {
      if (e.key !== ' ' || !spaceDown) return;
      const tapped = !spacePanned;
      setSpace(false);
      // A quick tap of Space (no dragging) connects the selected boxes.
      if (tapped && isActive() && selected.size >= 2) connectSelected();
    });
    document.addEventListener('copy', onClipboardEvent);
    document.addEventListener('cut', onClipboardEvent);
    document.addEventListener('paste', onPaste);
    window.addEventListener('blur', () => setSpace(false));

    els.title.addEventListener('input', () => {
      if (!page) return;
      page.title = els.title.value;
      Store.touch(page);
    });
    els.title.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') els.title.blur(); });

    els.dock.addEventListener('mousedown', (e) => e.preventDefault());
    els.dock.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tool]');
      if (t) setTool(t.dataset.tool);
    });
    els.addBox.addEventListener('click', addBoxAtCenter);
    els.addNote.addEventListener('click', () => addNoteBox());
    els.addImage.addEventListener('click', () => pickImages());
    els.lockBtn.addEventListener('click', toggleLock);
    els.lockPill.addEventListener('click', toggleLock);
    els.undo.addEventListener('click', undo);
    els.redo.addEventListener('click', redo);
    els.snap.addEventListener('click', toggleSnap);
    $('board-style-btn').addEventListener('click', () => SettingsPanel.open('boxes'));
    $('zoom-in').addEventListener('click', () => zoomBy(1.2));
    $('zoom-out').addEventListener('click', () => zoomBy(1 / 1.2));
    els.zoomLabel.addEventListener('click', () => zoomBy(1 / currentView().zoom));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) startLife(); });
    $('zoom-fit').addEventListener('click', fitView);
    $('help-btn').addEventListener('click', toggleHelp);

    // Selection bar: buttons shouldn't take focus (keeps keyboard shortcuts working).
    els.selBar.addEventListener('mousedown', (e) => { if (!e.target.closest('.custom')) e.preventDefault(); });
    els.selBar.addEventListener('click', onSelectionBarClick);
  }

  function open(p) {
    finishEdit();
    stopTween();
    cancelView();
    page = p;
    selected = new Set();
    selectedLink = null;
    editingLabel = null;
    drag = null;
    hoverLink = null;
    boxEls.clear();
    linkSeen.clear();
    for (const layer of [els.boxes, els.labels, els.links, els.linksFx, els.fx]) layer.innerHTML = '';
    els.title.value = p.title || '';
    els.help.hidden = true;
    setTool('select');

    intro = Util.motion();
    renderBoxes();
    if (!p.view) {
      if (p.boxes.length) fit(false);
      else {
        const r = els.viewport.getBoundingClientRect();
        p.view = { x: Math.round(r.width / 2 - BOX_W / 2), y: Math.round(r.height / 2 - BOX_H), zoom: 1 };
      }
    }
    applyView();
    renderLinks();
    intro = false;
    renderSelection();
    updateToolbar();
    startLife();
  }

  function close() {
    finishEdit();
    commitLabel();
    endDrag();
    stopTween();
    cancelView();
    stopLife();
    page = null;
    boxEls.clear();
    for (const layer of [els.boxes, els.labels, els.links, els.linksFx, els.fx]) layer.innerHTML = '';
    els.help.hidden = true;
    els.frame.hidden = true;
    els.linkDel.hidden = true;
    els.selBar.hidden = true;
  }

  function focusTitle() { els.title.focus(); els.title.select(); }

  /** Settings changed: re-read the values the board uses and redraw. */
  function applySettings() {
    GRID = Number(Settings.get('gridSize')) || 20;
    BOX_W = Number(Settings.get('boxWidth')) || 220;
    if (!page) return;
    applyView();
    renderLinks(); // box sizes / line shape may have changed
    renderSelection();
    updateToolbar();
    startLife();
  }

  /** Tell the user the board is locked (not too often) and shake the Locked pill. */
  function lockedHint(what = 'This board is locked') {
    if (Date.now() - lockHintAt > 1500) {
      lockHintAt = Date.now();
      Util.toast(what, { label: 'Unlock', run: () => { if (page && page.locked) toggleLock(); } });
    }
    for (const el of [els.lockPill, els.lockBtn]) {
      el.classList.remove('shake');
      void el.offsetWidth; // restart the animation
      el.classList.add('shake');
    }
  }

  /** Locked boards refuse changes; say so. */
  function canEdit() {
    if (!page) return false;
    if (!page.locked) return true;
    lockedHint();
    return false;
  }

  /** Locked boards also keep the view still (no panning or zooming). */
  function canMoveView() {
    if (!page) return false;
    if (!page.locked) return true;
    lockedHint('Locked — the view stays put until you unlock it');
    return false;
  }

  function toggleLock() {
    if (!page) return;
    finishEdit();
    commitLabel();
    endDrag();
    cancelView();
    page.locked = !page.locked;
    Store.touchMeta();
    hoverLink = null;
    if (page.locked) { setSpace(false); setTool('select'); }
    updateToolbar();
    renderSelection();
    lockStamp(page.locked);
    Util.toast(page.locked ? 'Board locked — no moving, zooming or editing. Press L to unlock.' : 'Board unlocked');
  }

  /** A padlock that pops up in the middle of the board when it's locked / unlocked. */
  function lockStamp(locked) {
    if (!Util.motion()) return;
    const el = document.createElement('div');
    el.className = `lock-stamp${locked ? '' : ' open'}`;
    el.innerHTML = Icons.svg(locked ? 'lock' : 'unlock', 44);
    els.viewport.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 1500);
  }

  function setTool(t) {
    if (t === 'text' && !canEdit()) t = 'select';
    if (t === 'text' && tool === 'text') t = 'select'; // the Text button again turns it off
    const was = tool;
    tool = t;
    els.viewport.classList.toggle('tool-snip', t === 'snip');
    els.viewport.classList.toggle('tool-text', t === 'text');
    els.dock.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    if (t === 'text' && was !== 'text') Util.toast('Click anywhere on the grid to write there');
  }

  function toggleSnap() {
    Settings.set('snap', !Settings.get('snap'));
    Util.toast(Settings.get('snap') ? 'Snap to grid on' : 'Snap to grid off');
  }

  function toggleHelp() { els.help.hidden = !els.help.hidden; }

  /* =====================================================================
     History (undo / redo) — snapshots of boxes + links
     ===================================================================== */

  function history() {
    let h = histories.get(page.id);
    if (!h) histories.set(page.id, (h = { undo: [], redo: [] }));
    return h;
  }

  const snapshot = () => JSON.stringify({ boxes: page.boxes, links: page.links });

  /** Call BEFORE changing boxes/links. */
  function pushHistory(snap = snapshot()) {
    const h = history();
    h.undo.push({ s: snap, t: Date.now() });
    if (h.undo.length > 200) h.undo.shift();
    h.redo.length = 0;
    updateToolbar();
  }

  function restore(snap) {
    const prev = new Map(page.boxes.map((b) => [b.id, displayPos.get(b.id) || { x: b.x, y: b.y }]));
    stopTween();
    const s = JSON.parse(snap);
    page.boxes = s.boxes;
    page.links = s.links;
    selected = new Set([...selected].filter((id) => getBox(id)));
    if (selectedLink && !getLink(selectedLink)) selectedLink = null;
    persist();
    render();
    glide(prev);
  }

  /** Returns true if there was something to undo. */
  function undo() {
    if (!page) return false;
    finishEdit(); commitLabel();
    const h = history();
    if (!h.undo.length) return false;
    if (!canEdit()) return true;
    const step = h.undo.pop();
    h.redo.push({ s: snapshot(), t: step.t });
    restore(step.s);
    return true;
  }

  function redo() {
    if (!page) return false;
    finishEdit(); commitLabel();
    const h = history();
    if (!h.redo.length) return false;
    if (!canEdit()) return true;
    const step = h.redo.pop();
    h.undo.push({ s: snapshot(), t: step.t });
    restore(step.s);
    return true;
  }

  /** When the newest undo step was made (0 = nothing to undo). */
  function undoTime() {
    if (!page) return 0;
    const h = history();
    return h.undo.length ? h.undo[h.undo.length - 1].t : 0;
  }

  /** Board content changed: save + refresh the sidebar. */
  function persist() {
    Store.touch(page);
    updateToolbar();
  }

  let viewTimer = null;
  function saveView() {
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => Store.persist(), 200);
  }

  /* =====================================================================
     Animation helpers
     ===================================================================== */

  /** Slide boxes from where they were shown (prev: id -> {x, y}) to their real position. */
  function glide(prev, dur = 240) {
    if (!Util.motion()) {
      for (const id of prev.keys()) { const b = getBox(id); const el = boxEls.get(id); if (b && el) updateBoxEl(el, b); }
      renderLinks();
      return;
    }
    const now = performance.now();
    // Boxes already mid-glide continue from where they are now.
    for (const [id] of tweenFrom) tweenFrom.set(id, { ...(displayPos.get(id) || tweenFrom.get(id)) });
    for (const [id, p] of prev) {
      const b = getBox(id);
      if (!b) continue;
      const from = displayPos.get(id) || p;
      if (Math.abs(from.x - b.x) < 0.5 && Math.abs(from.y - b.y) < 0.5) continue;
      tweenFrom.set(id, { x: from.x, y: from.y });
      displayPos.set(id, { x: from.x, y: from.y });
    }
    if (!tweenFrom.size) return;
    tween.start = now;
    tween.dur = dur;
    stepTween(now);
  }

  function stepTween(now) {
    tween.raf = 0;
    if (!page) return;
    const k = Math.min(1, (now - tween.start) / tween.dur);
    const ease = 1 - Math.pow(1 - k, 3);
    for (const [id, from] of tweenFrom) {
      const b = getBox(id);
      const el = boxEls.get(id);
      if (!b || !el) { tweenFrom.delete(id); displayPos.delete(id); continue; }
      const p = { x: from.x + (b.x - from.x) * ease, y: from.y + (b.y - from.y) * ease };
      displayPos.set(id, p);
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
    }
    if (k >= 1) stopTween();
    else tween.raf = requestAnimationFrame(stepTween);
    renderLinks();
  }

  /** Jump every gliding box to its real position. */
  function stopTween() {
    if (tween.raf) cancelAnimationFrame(tween.raf);
    tween.raf = 0;
    const ids = [...displayPos.keys()];
    tweenFrom.clear();
    displayPos.clear();
    if (!page) return;
    for (const id of ids) { const b = getBox(id); const el = boxEls.get(id); if (b && el) updateBoxEl(el, b); }
  }

  /** Smoothly move the camera to `to` ({x, y, zoom}). */
  function animateView(to, dur = 260) {
    if (!Util.motion()) { cancelView(); Object.assign(page.view, to); applyView(); saveView(); return; }
    if (viewAnim.raf) cancelAnimationFrame(viewAnim.raf);
    const from = { ...page.view };
    const t0 = performance.now();
    const p = page;
    viewAnim.target = to;
    const step = (now) => {
      if (page !== p) return;
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      page.view.x = from.x + (to.x - from.x) * e;
      page.view.y = from.y + (to.y - from.y) * e;
      page.view.zoom = from.zoom + (to.zoom - from.zoom) * e;
      applyView();
      wakeGrid();
      if (k < 1) viewAnim.raf = requestAnimationFrame(step);
      else { viewAnim.raf = 0; viewAnim.target = null; saveView(); }
    };
    viewAnim.raf = requestAnimationFrame(step);
  }

  function cancelView() {
    if (viewAnim.raf) cancelAnimationFrame(viewAnim.raf);
    viewAnim = { raf: 0, target: null };
  }

  /** Where the camera is heading (the target while animating). */
  const currentView = () => viewAnim.target || page.view;

  /* ---------- Floating: boxes drift in a slow wave, lines follow ----------
   * The browser itself animates each box (an animation of `translate`, run off the
   * main thread, so it costs almost nothing). The same wave is computed here every
   * frame to keep the lines attached. All boxes share one clock (startTime 0) and
   * each has its own phase, picked from where it sits, so a wave rolls across. */

  const FLOAT_STEPS = 32;
  const lifeCfg = () => (Util.motion() ? FLOAT[Settings.get('boxFloat')] || null : null);
  const phaseFor = (b) => (b.x + b.y * 0.6) / 170;
  const waveAt = (theta, amp) => ({ x: 0.3 * amp * Math.sin(2 * theta), y: amp * Math.sin(theta) });

  function floatFrames(amp, ph) {
    const kf = [];
    for (let i = 0; i <= FLOAT_STEPS; i++) {
      const o = waveAt((i / FLOAT_STEPS) * Math.PI * 2 - ph, amp);
      kf.push({ translate: `${o.x.toFixed(2)}px ${o.y.toFixed(2)}px` });
    }
    return kf;
  }

  function startLife() {
    if (!page || life.raf || document.hidden) return;
    if (!lifeCfg() && !floatState.size) return;
    life.raf = requestAnimationFrame(lifeTick);
  }

  function stopLife() {
    if (life.raf) cancelAnimationFrame(life.raf);
    life.raf = 0;
    for (const st of floatState.values()) st.anim.cancel();
    floatState.clear();
    floatOff.clear();
    els.viewport.classList.remove('many-lines');
  }

  function lifeTick() {
    life.raf = 0;
    if (!page || document.hidden) return;
    const cfg = lifeCfg();
    if (cfg) life.cfg = cfg;
    const { amp, period } = life.cfg || FLOAT.calm;
    const dur = period * 1000;
    const now = Number(document.timeline.currentTime) || performance.now();
    const turn = ((now % dur) / dur) * Math.PI * 2;

    const seen = new Set();
    for (const b of page.boxes) {
      seen.add(b.id);
      const el = boxEls.get(b.id);
      let st = floatState.get(b.id);
      if (st && st.el !== el) { st.anim.cancel(); floatState.delete(b.id); st = null; }
      if (!el) { floatOff.delete(b.id); continue; }
      // Hold still while being dragged, resized or typed in.
      const target = !cfg || el.classList.contains('lifted') || (editing && editing.id === b.id) || (drag && drag.still === b.id) ? 0 : 1;
      if (!st) {
        if (!target) { floatOff.delete(b.id); continue; }
        // Boxes that are just appearing float straight away; others ease in.
        const k = el.classList.contains('appear') ? 1 : 0;
        st = { el, k, shown: k, amp, dur, ph: phaseFor(b) };
        st.anim = el.animate(floatFrames(amp * k, st.ph), { duration: dur, iterations: Infinity });
        st.anim.startTime = 0;
        floatState.set(b.id, st);
      }
      if (st.k !== target) {
        st.k += (target - st.k) * (target ? 0.045 : 0.22);
        if (Math.abs(target - st.k) < 0.02) st.k = target;
      }
      if (!st.k && !target) { // fully still: stop (it picks a new phase when it starts again)
        st.anim.cancel();
        floatState.delete(b.id);
        floatOff.delete(b.id);
        continue;
      }
      if (st.dur !== dur) { st.anim.effect.updateTiming({ duration: dur }); st.dur = dur; st.shown = -1; }
      if (st.amp !== amp || (st.k !== st.shown && (Math.abs(st.k - st.shown) >= 0.08 || st.k === target))) {
        st.amp = amp;
        st.shown = st.k;
        st.anim.effect.setKeyframes(floatFrames(amp * st.k, st.ph));
      }
      floatOff.set(b.id, waveAt(turn - st.ph, amp * st.shown));
    }
    for (const [id, st] of floatState) { // deleted boxes
      if (seen.has(id)) continue;
      st.anim.cancel();
      floatState.delete(id);
      floatOff.delete(id);
    }

    // Move the lines along. With lots of them on screen, every 2nd / 3rd frame is plenty
    // (the boxes move less than half a pixel in between).
    const shown = linksOnScreen();
    els.viewport.classList.toggle('many-lines', shown.size > 90); // too many to follow: no pulses
    life.frame = (life.frame + 1) % 6;
    const every = shown.size > 100 ? 3 : shown.size > 40 ? 2 : 1;
    // Light pulses have to re-measure their line whenever it moves: do that less often.
    if (life.frame % every === 0) updateLinkPaths(shown, life.frame % 3 === 0);
    if (!els.frame.hidden) updateFrame();
    if (cfg || floatState.size) life.raf = requestAnimationFrame(lifeTick);
    else els.viewport.classList.remove('many-lines');
  }

  /** Ids of the lines with at least one end on (or near) the screen. */
  function linksOnScreen() {
    const v = page.view;
    const m = 120 / v.zoom;
    const x0 = -v.x / v.zoom - m, y0 = -v.y / v.zoom - m;
    const x1 = x0 + els.viewport.clientWidth / v.zoom + m * 2, y1 = y0 + els.viewport.clientHeight / v.zoom + m * 2;
    const vis = new Set();
    for (const b of page.boxes) {
      const r = restRect(b);
      if (r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0) vis.add(b.id);
    }
    const ids = new Set();
    for (const l of page.links) if (vis.has(l.from) || vis.has(l.to)) ids.add(l.id);
    return ids;
  }

  /** Move the existing lines and labels to follow the boxes (cheaper than renderLinks).
   *  only: ids of the lines to update. The wide invisible hit area isn't moved. */
  function updateLinkPaths(only, pulses = true) {
    if (!els.links.children.length) return;
    const rects = new Map();
    const rest = new Map();
    for (const b of page.boxes) { const r = restRect(b); rest.set(b.id, r); const o = floatOff.get(b.id); rects.set(b.id, o ? { ...r, x: r.x + o.x, y: r.y + o.y } : r); }
    const links = new Map(page.links.map((l) => [l.id, l]));
    const labels = new Map([...els.labels.children].map((lb) => [lb.dataset.id, lb]));
    for (const g of els.links.children) {
      const id = g.dataset.id;
      if (only && !only.has(id)) continue;
      const l = links.get(id);
      const a = l && rects.get(l.from);
      const b = l && rects.get(l.to);
      if (!a || !b) continue;
      const geo = linkGeometry(a, b, pickSides(rest.get(l.from), rest.get(l.to)));
      for (const p of g.children) {
        if (p.classList.contains('link-hit') || (!pulses && p.classList.contains('link-pulse'))) continue;
        p.setAttribute('d', p.classList.contains('link-arrow') ? geo.arrow.d : geo.d);
      }
      const lb = labels.get(id);
      if (lb) { lb.style.left = `${geo.mid.x}px`; lb.style.top = `${geo.mid.y}px`; }
    }
  }

  /* =====================================================================
     Rendering
     ===================================================================== */

  function render() {
    renderBoxes();
    renderLinks();
    renderSelection();
    updateToolbar();
  }

  function applyView() {
    const { x, y, zoom } = page.view;
    els.world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    els.world.style.setProperty('--iz', String(1 / zoom));
    let g = GRID * zoom;
    while (g < 8) g *= 2; // keep the grid from getting too dense when zoomed out
    els.viewport.style.backgroundSize = `${g}px ${g}px`;
    els.viewport.style.backgroundPosition = `${x}px ${y}px`;
    els.grid.style.backgroundSize = `${g}px ${g}px`; // the space background's own grid layer
    els.grid.style.backgroundPosition = `${x}px ${y}px`;
    els.zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    Space.move(x, y);
  }

  /* ---------- Space background (js/space.js): the stars follow the pan a little, and the
     see-through grid lights up while something moves ---------- */

  const spaceOn = () => Space.on();
  let gridTimer = 0;

  /** Something is moving (panning, zooming, dragging): show the grid, fade it out again after. */
  function wakeGrid() {
    if (!els.viewport.classList.contains('grid-awake')) els.viewport.classList.add('grid-awake');
    clearTimeout(gridTimer);
    gridTimer = setTimeout(() => els.viewport.classList.remove('grid-awake'), 650);
  }

  function createBoxEl(b) {
    const el = document.createElement('div');
    el.className = 'box';
    el.dataset.id = b.id;
    el.innerHTML =
      '<div class="box-media" hidden><img alt="" draggable="false"></div><div class="box-title"></div><div class="box-desc"></div>' +
      `<div class="box-note"></div><span class="box-badge">${Icons.svg('notebox', 14)}</span>` +
      ['top', 'right', 'bottom', 'left'].map((s) => `<span class="handle" data-side="${s}"></span>`).join('') +
      '<span class="resize"></span>';
    el.addEventListener('animationend', (e) => {
      if (e.target === el && (e.animationName === 'box-pop' || e.animationName === 'box-bump')) el.classList.remove('pop', 'bump');
    });
    return el;
  }

  const partsOf = (el) => ({ media: el.children[0], t: el.children[1], d: el.children[2], n: el.children[3] });
  /** Rich text inside: a note box or free text. */
  const isNote = (b) => !!b && (b.kind === 'note' || b.kind === 'text');
  /** Free text: written straight on the grid, no box around it; sizes itself to its text. */
  const isText = (b) => !!b && b.kind === 'text';
  const cleanNote = (html) => Notes.sanitize(html || '', true);

  function updateBoxEl(el, b) {
    const pos = displayPos.get(b.id) || b;
    const note = isNote(b), text = isText(b);
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
    el.style.width = text ? '' : `${b.w}px`; // free text: as wide as its text, wrapping at b.w
    el.style.maxWidth = text ? `${b.w}px` : '';
    el.style.minHeight = note ? '' : `${b.h}px`;
    el.style.height = note && !text ? `${b.h}px` : '';
    el.style.setProperty('--c', b.color || 'var(--box-default)');
    el.classList.toggle('kind-note', note && !text);
    el.classList.toggle('kind-text', text);
    el.classList.toggle('has-color', !!b.color);
    if (note && b.ts) el.style.setProperty('--nb-scale', String(b.ts)); else el.style.removeProperty('--nb-scale');
    const { media, t, d, n } = partsOf(el);
    if (note && (!editing || editing.id !== b.id) && noteSrc.get(n) !== b.note) {
      n.innerHTML = cleanNote(b.note);
      noteSrc.set(n, b.note);
    } else if (!note && n.firstChild) {
      n.textContent = '';
      noteSrc.delete(n);
    }
    el.classList.toggle('has-img', !!b.img);
    media.hidden = !b.img;
    if (b.img) {
      media.style.aspectRatio = `1 / ${b.ratio || 0.75}`;
      const img = media.firstElementChild;
      if (img.dataset.id !== b.img) {
        img.dataset.id = b.img;
        img.removeAttribute('src');
        media.classList.remove('missing');
        Images.url(b.img).then((u) => {
          if (img.dataset.id !== b.img) return;
          if (u) img.src = u; else media.classList.add('missing');
        });
      }
    }
    if (!editing || editing.id !== b.id) {
      if (t.textContent !== b.title) t.textContent = b.title;
      if (d.textContent !== b.desc) d.textContent = b.desc;
      el.classList.toggle('no-desc', !b.desc);
      el.classList.toggle('no-title', !!b.img && !b.title);
    }
  }

  function renderBoxes() {
    const seen = new Set();
    const motion = Util.motion();
    page.boxes.forEach((b, i) => {
      let el = boxEls.get(b.id);
      if (!el) {
        el = createBoxEl(b);
        boxEls.set(b.id, el);
        if (motion) {
          el.classList.add('appear');
          el.style.setProperty('--delay', `${intro ? Math.min(i, 16) * 26 : 0}ms`);
          el.addEventListener('animationend', (e) => { if (e.target === el) el.classList.remove('appear'); });
        }
      }
      updateBoxEl(el, b);
      if (els.boxes.children[i] !== el) els.boxes.insertBefore(el, els.boxes.children[i] || null); // keep z-order
      seen.add(b.id);
    });
    for (const [id, el] of boxEls) {
      if (seen.has(id)) continue;
      boxEls.delete(id);
      if (motion) { // fade out on a separate layer so it no longer counts as a box
        el.classList.remove('selected', 'editing', 'appear', 'lifted');
        el.classList.add('leaving');
        els.fx.appendChild(el);
        setTimeout(() => el.remove(), 260);
      } else {
        el.remove();
      }
    }
    els.empty.hidden = page.boxes.length > 0;
  }

  /** Box rectangle in world space, using its real rendered size. */
  function rectOf(b) {
    const el = boxEls.get(b.id);
    const p = displayPos.get(b.id) || b;
    const w = el ? el.offsetWidth : b.w, h = el ? el.offsetHeight : b.h;
    if (el) sizeCache.set(b.id, { w, h });
    return { x: p.x, y: p.y, w, h };
  }

  /** Like rectOf but uses the last measured size (no layout work; for every-frame updates). */
  function restRect(b) {
    const s = sizeCache.get(b.id);
    if (!s) return rectOf(b);
    const p = displayPos.get(b.id) || b;
    return { x: p.x, y: p.y, w: s.w, h: s.h };
  }

  /** Where the box is drawn right now (including its floating offset): lines attach here. */
  function liveRect(b) {
    const r = rectOf(b);
    const o = floatOff.get(b.id);
    if (o) { r.x += o.x; r.y += o.y; }
    return r;
  }

  function sidePoint(r, side) {
    switch (side) {
      case 'top': return { x: r.x + r.w / 2, y: r.y };
      case 'bottom': return { x: r.x + r.w / 2, y: r.y + r.h };
      case 'left': return { x: r.x, y: r.y + r.h / 2 };
      default: return { x: r.x + r.w, y: r.y + r.h / 2 };
    }
  }

  /** Pick which sides of two boxes a line should leave from / arrive at:
   *  horizontal when the boxes are separated more side-by-side than vertically. */
  function pickSides(a, b) {
    const hGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
    const vGap = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
    if (hGap >= vGap) {
      return b.x + b.w / 2 >= a.x + a.w / 2 ? ['right', 'left'] : ['left', 'right'];
    }
    return b.y + b.h / 2 >= a.y + a.h / 2 ? ['bottom', 'top'] : ['top', 'bottom'];
  }

  function bend(p1, p2) {
    return clamp(Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.45, 24, 160);
  }

  /** Arrow head at `tip`; (ux, uy) points from the tip back along the line. */
  function arrowHead(tip, ux, uy) {
    const w = Number(Settings.get('lineWidth')) || 2.5;
    const len = 7 + w * 1.8;
    const half = len * 0.48;
    const bx = tip.x + ux * len, by = tip.y + uy * len;
    const px = -uy, py = ux;
    switch (Settings.get('arrowShape')) {
      case 'chevron':
        return { open: true, d: `M${bx + px * half},${by + py * half} L${tip.x},${tip.y} L${bx - px * half},${by - py * half}` };
      case 'circle': {
        const r = 2.5 + w * 0.9;
        const cx = tip.x + ux * r, cy = tip.y + uy * r;
        return { d: `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0` };
      }
      default:
        return { d: `M${tip.x},${tip.y} L${bx + px * half},${by + py * half} L${bx - px * half},${by - py * half} Z` };
    }
  }

  /** Polyline with rounded corners. */
  function roundedPath(pts, radius) {
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1], p = pts[i], next = pts[i + 1];
      const d1 = Math.hypot(p.x - prev.x, p.y - prev.y);
      const d2 = Math.hypot(next.x - p.x, next.y - p.y);
      const r = Math.min(radius, d1 / 2, d2 / 2);
      if (r < 0.5) { d += ` L${p.x},${p.y}`; continue; }
      const ax = p.x + ((prev.x - p.x) * r) / d1, ay = p.y + ((prev.y - p.y) * r) / d1;
      const bx = p.x + ((next.x - p.x) * r) / d2, by = p.y + ((next.y - p.y) * r) / d2;
      d += ` L${ax},${ay} Q${p.x},${p.y} ${bx},${by}`;
    }
    const last = pts[pts.length - 1];
    return `${d} L${last.x},${last.y}`;
  }

  /** sides: which sides to use (picked from the boxes' resting places, so floating never flips them). */
  function linkGeometry(a, b, sides = pickSides(a, b)) {
    const [s1, s2] = sides;
    const p1 = sidePoint(a, s1);
    const p2 = sidePoint(b, s2);
    let d, mid, out = DIRS[s2];

    switch (Settings.get('lineStyle')) {
      case 'straight': {
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
        out = [(p1.x - p2.x) / len, (p1.y - p2.y) / len];
        d = `M${p1.x},${p1.y} L${p2.x},${p2.y}`;
        mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        break;
      }
      case 'elbow': {
        const horizontal = s1 === 'left' || s1 === 'right';
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        const pts = horizontal
          ? [p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2]
          : [p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2];
        d = roundedPath(pts, 12);
        mid = { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 };
        break;
      }
      default: {
        const k = bend(p1, p2);
        const c1 = { x: p1.x + DIRS[s1][0] * k, y: p1.y + DIRS[s1][1] * k };
        const c2 = { x: p2.x + DIRS[s2][0] * k, y: p2.y + DIRS[s2][1] * k };
        d = `M${p1.x},${p1.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${p2.x},${p2.y}`;
        mid = { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 };
      }
    }
    return { d, mid, arrow: arrowHead(p2, out[0], out[1]) };
  }

  /** Draw one link (line + optional arrow) as an SVG group.
   *  drawDelay (ms, may be negative): the line is still drawing itself in. */
  function linkEl(l, geo, selectedFlag, flowDelay, drawDelay = null) {
    const drawing = drawDelay != null;
    const g = svgEl('g', { class: `link${selectedFlag ? ' selected' : ''}${l.dashed ? ' dashed' : ''}${drawing ? ' draw' : ''}`, 'data-id': l.id });
    if (l.color) g.style.setProperty('--lc', l.color);
    if (drawing) g.style.setProperty('--dd', `${Math.round(drawDelay)}ms`);
    g.appendChild(svgEl('path', { class: 'link-hit', d: geo.d }));
    const line = svgEl('path', { class: 'link-line', d: geo.d });
    if (drawing) {
      line.setAttribute('pathLength', '1');
      // Back to the normal style (dashes, flow) once drawn in.
      line.addEventListener('animationend', () => { g.classList.remove('draw'); line.removeAttribute('pathLength'); }, { once: true });
    } else if (flowDelay) line.style.animationDelay = flowDelay; // keep the flow animation continuous across redraws
    g.appendChild(line);
    // A light pulse that travels along the line (keeps its rhythm across redraws).
    const pulse = svgEl('path', { class: 'link-pulse', d: geo.d, pathLength: '1' });
    pulse.style.animationDelay = `${-((performance.now() / 1000 + hashUnit(l.id) * PULSE_S) % PULSE_S).toFixed(3)}s`;
    g.appendChild(pulse);
    if (l.arrow !== false) g.appendChild(svgEl('path', { class: `link-arrow${geo.arrow.open ? ' open' : ''}`, d: geo.arrow.d }));
    return g;
  }

  /** A stable number in [0, 1) for an id (spreads the pulses out). */
  function hashUnit(id) {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    return ((h >>> 0) % 1000) / 1000;
  }

  const animDelay = () => (Settings.get('lineAnimated') ? `-${Math.round(performance.now() % 900)}ms` : '');

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }

  function renderLinks() {
    if (!page) return;
    const rects = new Map(page.boxes.map((b) => [b.id, liveRect(b)]));
    const rest = floatOff.size ? new Map(page.boxes.map((b) => [b.id, rectOf(b)])) : rects;
    const frag = document.createDocumentFragment();
    for (const child of [...els.labels.children]) {
      if (child.dataset.id !== editingLabel) child.remove();
    }
    const flow = animDelay();
    const motion = Util.motion();
    const now = performance.now();
    const present = new Set();
    let n = 0;

    for (const l of page.links) {
      const a = rects.get(l.from);
      const b = rects.get(l.to);
      if (!a || !b) continue;
      present.add(l.id);
      if (!linkSeen.has(l.id)) linkSeen.set(l.id, intro ? now + 160 + Math.min(n++, 20) * 30 : now);
      const start = linkSeen.get(l.id);
      const drawDelay = motion && now < start + DRAW_MS ? start - now : null;
      const geo = linkGeometry(a, b, pickSides(rest.get(l.from), rest.get(l.to)));
      frag.appendChild(linkEl(l, geo, l.id === selectedLink, flow, drawDelay));

      let label = null;
      if (l.id === editingLabel) {
        label = els.labels.querySelector('.link-label.editing');
      } else if (l.label) {
        label = document.createElement('div');
        label.className = `link-label${l.id === selectedLink ? ' selected' : ''}${drawDelay != null ? ' draw' : ''}`;
        label.dataset.id = l.id;
        label.textContent = l.label;
        if (drawDelay != null) label.style.setProperty('--dd', `${Math.round(drawDelay)}ms`);
        els.labels.appendChild(label);
      }
      if (label) {
        label.style.left = `${geo.mid.x}px`;
        label.style.top = `${geo.mid.y}px`;
        if (l.color) label.style.setProperty('--lc', l.color); else label.style.removeProperty('--lc');
      }
    }

    // Lines that were just removed fade out.
    if (motion) {
      for (const g of [...els.links.children]) {
        if (present.has(g.dataset.id)) continue;
        g.classList.remove('draw', 'selected');
        g.classList.add('leaving');
        els.linksFx.appendChild(g);
        setTimeout(() => g.remove(), 240);
      }
    }
    for (const id of [...linkSeen.keys()]) if (!present.has(id)) linkSeen.delete(id);
    els.links.replaceChildren(frag);
    updateFrame();
    updateLinkDel();
  }

  /** Lines a "Disconnect" would remove: between the selected boxes, or else all of theirs. */
  function selectionLinks() {
    if (!page || !selected.size) return [];
    const inner = page.links.filter((l) => selected.has(l.from) && selected.has(l.to));
    if (selected.size >= 2 && inner.length) return inner;
    return page.links.filter((l) => selected.has(l.from) || selected.has(l.to));
  }

  function sharedColor() {
    if (selectedLink) { const l = getLink(selectedLink); return l ? l.color || '' : undefined; }
    const colors = new Set([...selected].map((id) => (getBox(id) || {}).color || ''));
    return colors.size === 1 ? [...colors][0] : undefined;
  }

  function renderSelection() {
    if (!page) return;
    // Boxes that just got selected give a little pop.
    const fresh = Util.motion() && !drag ? [...selected].filter((id) => !prevSelected.has(id)) : [];
    prevSelected = new Set(selected);
    fresh.slice(0, 24).forEach((id, i) => {
      const el = boxEls.get(id);
      if (!el || el.classList.contains('appear')) return;
      el.classList.remove('pop');
      void el.offsetWidth;
      el.style.setProperty('--pop-delay', `${Math.min(i, 12) * 18}ms`);
      el.classList.add('pop');
    });
    for (const [id, el] of boxEls) el.classList.toggle('selected', selected.has(id));
    for (const g of els.links.children) g.classList.toggle('selected', g.dataset.id === selectedLink);
    for (const lb of els.labels.children) lb.classList.toggle('selected', lb.dataset.id === selectedLink);

    const link = selectedLink ? getLink(selectedLink) : null;
    const hasBoxes = selected.size > 0;
    els.selBar.hidden = (!hasBoxes && !link) || !!page.locked;
    els.boxTools.hidden = !hasBoxes;
    els.connectBtn.hidden = selected.size < 2;
    els.disconnectBtn.hidden = !selectionLinks().length;
    els.boxImageBtn.hidden = selected.size !== 1 || isText(getBox([...selected][0]));
    els.noteTools.hidden = !(selected.size === 1 && isNote(getBox([...selected][0])));
    els.linkTools.hidden = !link;

    const current = sharedColor(); // colour shared by the whole selection, if any
    for (const sw of els.swatches.querySelectorAll('.swatch[data-color]')) sw.classList.toggle('active', sw.dataset.color === current);
    const isCustom = !!current && !COLORS.includes(current);
    els.customSwatch.classList.toggle('active', isCustom);
    els.customSwatch.classList.toggle('has-color', isCustom);
    els.customSwatch.style.setProperty('--c', isCustom ? current : '');
    if (isCustom && !liveColor) els.customColor.value = current;
    if (link) {
      els.linkTools.querySelector('[data-act="arrow"]').classList.toggle('active', link.arrow !== false);
      els.linkTools.querySelector('[data-act="dashed"]').classList.toggle('active', !!link.dashed);
    }
    updateFrame();
    updateLinkDel();
  }

  /** Dashed frame around a multi-selection; drag it to move the whole group. */
  function updateFrame() {
    if (!page) return;
    const boxes = page.boxes.filter((b) => selected.has(b.id));
    if (boxes.length < 2) { els.frame.hidden = true; return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const b of boxes) {
      const r = liveRect(b);
      minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
    }
    const pad = 14;
    const s = els.frame.style;
    s.left = `${minX - pad}px`;
    s.top = `${minY - pad}px`;
    s.width = `${maxX - minX + pad * 2}px`;
    s.height = `${maxY - minY + pad * 2}px`;
    els.selCount.textContent = `${plural(boxes.length, 'box')}${page.locked ? '' : ' · drag to move'}`;
    els.frame.hidden = false;
  }

  /** The × that removes a line: shown on the hovered (or selected) line. */
  function updateLinkDel() {
    if (!page) return;
    const id = hoverLink || selectedLink;
    const l = id && getLink(id);
    const hit = l && els.links.querySelector(`.link[data-id="${CSS.escape(id)}"] .link-hit`);
    if (!hit || page.locked || drag || editingLabel) { els.linkDel.hidden = true; return; }
    // Sit just beside the middle of the line (not on it, so clicking the line still selects it).
    const len = hit.getTotalLength();
    const at = len * (l.label ? 0.25 : 0.5);
    const a = hit.getPointAtLength(Math.max(0, at - 2));
    const b = hit.getPointAtLength(Math.min(len, at + 2));
    const pt = hit.getPointAtLength(at);
    const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = -(b.y - a.y) / tl, ny = (b.x - a.x) / tl;
    if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; } // the side facing up
    const off = 20 / page.view.zoom;
    els.linkDel.style.left = `${pt.x + nx * off}px`;
    els.linkDel.style.top = `${pt.y + ny * off}px`;
    els.linkDel.dataset.id = id;
    els.linkDel.hidden = false;
  }

  function updateToolbar() {
    if (!page) return;
    const h = history();
    const locked = !!page.locked;
    els.undo.disabled = !h.undo.length || locked;
    els.redo.disabled = !h.redo.length || locked;
    els.snap.classList.toggle('active', !!Settings.get('snap'));
    els.viewport.classList.toggle('locked', locked);
    els.lockPill.hidden = !locked;
    els.addBox.disabled = locked;
    els.addImage.disabled = locked;
    els.addNote.disabled = locked;
    els.textTool.disabled = locked;
    if (locked && tool === 'text') setTool('select');
    els.zoomDock.classList.toggle('locked', locked);
    if (els.lockBtn.dataset.state !== String(locked)) {
      els.lockBtn.dataset.state = String(locked);
      els.lockBtn.classList.toggle('active', locked);
      els.lockBtn.innerHTML = Icons.svg(locked ? 'lock' : 'unlock');
      els.lockBtn.dataset.tip = locked ? 'Unlock board' : 'Lock board (read-only)';
    }
  }

  /* =====================================================================
     Model operations
     ===================================================================== */

  function makeBox(x, y, extra = {}) {
    const snap = snapEnabled();
    const b = {
      id: Util.uid(),
      x: snap ? snapValue(x) : Math.round(x),
      y: snap ? snapValue(y) : Math.round(y),
      w: BOX_W, h: BOX_H, title: '', desc: '', color: Settings.get('boxColor') || null, img: null, ratio: null,
      ...extra,
    };
    page.boxes.push(b);
    return b;
  }

  function makeLink(from, to) {
    const l = { id: Util.uid(), from, to, label: '', arrow: Settings.get('newLineArrow') !== false, dashed: false, color: null };
    page.links.push(l);
    return l;
  }

  function overlapsAny(x, y, w, h, gap = 16) {
    return page.boxes.some((o) => {
      const r = rectOf(o);
      return x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y;
    });
  }

  /** Find a free spot by stepping downwards from (x, y). */
  function freeSpot(x, y, w = BOX_W, h = BOX_H) {
    for (let i = 0; i < 60 && overlapsAny(x, y, w, h); i++) y += GRID * 2;
    return { x, y };
  }

  function select(ids, linkId = null) {
    selected = new Set(ids);
    selectedLink = linkId;
    renderSelection();
  }

  function clearSelection() { select([]); }

  function viewCenter() {
    const r = els.viewport.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }

  function pointerInside() {
    if (!pointer) return false;
    const r = els.viewport.getBoundingClientRect();
    return pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
  }

  /** Create a box centred on world point p and start editing it. */
  function addBoxAt(p) {
    if (!page || !canEdit()) return;
    finishEdit(); commitLabel();
    pushHistory();
    ripple(p);
    const b = makeBox(p.x - BOX_W / 2, p.y - BOX_H / 2);
    select([b.id]);
    persist();
    render();
    ensureVisible(b);
    startEdit(b.id, 'title', true);
  }

  /** A note box: rich text (lists, checklists, headings…) that scrolls inside the box.
   *  at: world point for its centre (default: a free spot in the middle of the view). */
  function addNoteBox(at) {
    if (!page || !canEdit()) return;
    finishEdit(); commitLabel();
    let x, y;
    if (at) { x = at.x - NOTE_W / 2; y = at.y - NOTE_H / 2; ripple(at); }
    else {
      const c = viewCenter();
      ({ x, y } = freeSpot(snapValue(c.x - NOTE_W / 2), snapValue(c.y - NOTE_H / 2), NOTE_W, NOTE_H));
    }
    pushHistory();
    const b = makeBox(x, y, { kind: 'note', note: '', w: NOTE_W, h: NOTE_H });
    select([b.id]);
    persist();
    render();
    ensureVisible(b);
    startEdit(b.id, 'note', true);
  }

  /** Free text written straight on the grid at world point p (where the click was).
   *  Same writing tools as a note box; if nothing gets written it disappears again. */
  function addTextAt(p, extra = {}) {
    if (!page || !canEdit()) return;
    finishEdit(); commitLabel();
    if (!p) p = viewCenter();
    pushHistory();
    const mark = history().undo[history().undo.length - 1];
    const b = makeBox(p.x, p.y, { kind: 'text', note: '', w: TEXT_W, h: 40, color: null, ...extra });
    render();
    // Put the start of the first line where the click was (the item has a little padding).
    const el = boxEls.get(b.id);
    if (el) {
      const n = partsOf(el).n;
      b.x = Math.round(p.x - (n.offsetLeft || 0));
      b.y = Math.round(p.y - (n.offsetTop || 0) - (el.offsetHeight - (n.offsetTop || 0) * 2) / 2);
      if (snapEnabled()) { b.x = snapValue(b.x); b.y = snapValue(b.y); }
      updateBoxEl(el, b);
    }
    select([b.id]);
    persist();
    renderLinks();
    ensureVisible(b);
    startEdit(b.id, 'note', true);
    if (editing && editing.id === b.id) editing.mark = mark; // removing it unused also drops this undo step
  }

  /** Turn a plain box into a note box or back. Note boxes have no title: the title
   *  becomes a heading at the top of the note (and a heading there becomes the title again). */
  function convertBox(id, to) {
    if (!getBox(id) || !canEdit()) return;
    finishEdit(); // (an empty free text goes away here)
    const b = getBox(id);
    if (!b) return;
    if (!to) to = isNote(b) ? 'plain' : 'note';
    if ((b.kind || 'plain') === to || (to === 'text' && b.img)) return;
    pushHistory();
    const el = boxEls.get(id);
    if (isNote(b) && to !== 'plain') { // note box <-> free text: the same rich text
      if (to === 'text') {
        b.kind = 'text';
        b.w = Math.max(160, Math.min(b.w, TEXT_W * 1.5));
      } else {
        b.kind = 'note';
        b.w = Math.max(240, el ? el.offsetWidth + 24 : b.w);
        b.h = Math.max(160, el ? el.offsetHeight + 36 : NOTE_H);
      }
    } else if (isNote(b)) {
      const doc = new DOMParser().parseFromString(cleanNote(b.note), 'text/html').body;
      const first = doc.firstElementChild;
      if (first && /^H[1-3]$/.test(first.nodeName)) { b.title = first.textContent.trim(); first.remove(); }
      b.desc = Util.htmlText(doc.innerHTML);
      if (isText(b) && el) b.w = Math.max(120, Math.min(b.w, el.offsetWidth + 28));
      delete b.kind;
      delete b.note;
      delete b.ts;
      b.h = b.img ? IMG_BOX_H : BOX_H;
    } else {
      const h = el ? el.offsetHeight : b.h;
      b.note = (b.title ? `<h3>${Util.esc(b.title)}</h3>` : '')
        + (b.desc ? b.desc.split('\n').map((line) => `<p>${Util.esc(line) || '<br>'}</p>`).join('') : '');
      b.title = '';
      b.desc = '';
      b.kind = to;
      if (to === 'text') b.w = Math.max(b.w, 200);
      else { b.w = Math.max(b.w, 240); b.h = Math.max(h, b.img ? 260 : 160); }
    }
    persist();
    render();
    Util.toast(isText(b) ? 'Now free text — double-click to write' : isNote(b) ? 'Now a note box — double-click to write in it' : 'Now a plain box');
  }

  /** A ring that spreads out from where something was created. */
  function ripple(p) {
    if (!Util.motion()) return;
    const el = document.createElement('div');
    el.className = 'ripple';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    els.fx.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }

  /** Give boxes a little bump (e.g. when they get connected). */
  function bump(ids) {
    if (!Util.motion()) return;
    for (const id of ids) {
      const el = boxEls.get(id);
      if (!el || el.classList.contains('appear')) continue;
      el.classList.remove('bump', 'pop');
      void el.offsetWidth;
      el.classList.add('bump');
    }
  }

  function addBoxAtCenter() {
    if (!page || !canEdit()) return;
    finishEdit(); commitLabel();
    const c = viewCenter();
    const spot = freeSpot(snapValue(c.x - BOX_W / 2), snapValue(c.y - BOX_H / 2));
    pushHistory();
    const b = makeBox(spot.x, spot.y);
    select([b.id]);
    persist();
    render();
    ensureVisible(b);
    startEdit(b.id, 'title', true);
  }

  /** Tab: create a box to the right of the selected one and connect them. */
  function addChild() {
    const parent = getBox([...selected][0]);
    if (!parent || !canEdit()) return;
    const r = rectOf(parent);
    if (isText(parent)) { // free text: carry on writing beside it, joined by a line
      addTextAt({ x: r.x + r.w + 100, y: r.y + r.h / 2 }, { color: parent.color, w: parent.w });
      const b = editing && getBox(editing.id);
      if (b && b.id !== parent.id) { makeLink(parent.id, b.id); persist(); renderLinks(); }
      return;
    }
    const spot = freeSpot(snapValue(r.x + r.w + 80), parent.y);
    pushHistory();
    const b = makeBox(spot.x, spot.y, { color: parent.color });
    makeLink(parent.id, b.id);
    select([b.id]);
    persist();
    render();
    ensureVisible(b);
    startEdit(b.id, 'title', true);
  }

  const isConnected = (a, b) =>
    page.links.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));

  function connect(from, to) {
    if (!canEdit()) return;
    if (isConnected(from, to)) {
      Util.toast('Those boxes are already connected');
      return;
    }
    pushHistory();
    makeLink(from, to);
    persist();
    renderLinks();
    bump([from, to]);
  }

  /** Space / Connect button: link the selected boxes in the order they were picked (A→B→C…). */
  function connectSelected() {
    const ids = [...selected].filter((id) => getBox(id));
    if (ids.length < 2) {
      Util.toast('Shift+click two boxes, then press Space to connect them');
      return;
    }
    if (!canEdit()) return;
    const pairs = [];
    for (let i = 0; i < ids.length - 1; i++) {
      if (!isConnected(ids[i], ids[i + 1])) pairs.push([ids[i], ids[i + 1]]);
    }
    if (!pairs.length) {
      Util.toast(ids.length === 2 ? 'Those boxes are already connected' : 'Those boxes are already connected in that order');
      return;
    }
    pushHistory();
    for (const [a, b] of pairs) makeLink(a, b);
    persist();
    renderLinks();
    renderSelection();
    bump(ids);
    if (ids.length > 2) Util.toast(`Connected ${ids.length} boxes in a chain`, { label: 'Undo', run: undoOn(page) });
  }

  /** An "Undo" toast action that only applies to the board it was made on. */
  const undoOn = (p) => () => { if (page === p) undo(); };

  function deleteSelection() {
    if (!selected.size && !selectedLink) return;
    if (!canEdit()) return;
    finishEdit();
    commitLabel();
    const n = page.boxes.filter((b) => selected.has(b.id)).length;
    pushHistory();
    if (selected.size) {
      page.boxes = page.boxes.filter((b) => !selected.has(b.id));
      page.links = page.links.filter((l) => !selected.has(l.from) && !selected.has(l.to));
    }
    if (selectedLink) page.links = page.links.filter((l) => l.id !== selectedLink);
    selected = new Set();
    selectedLink = null;
    hoverLink = null;
    persist();
    render();
    if (n) Util.toast(`Deleted ${plural(n, 'box')}`, { label: 'Undo', run: undoOn(page) });
  }

  function deleteLink(id) {
    if (!page || !getLink(id) || !canEdit()) return;
    pushHistory();
    page.links = page.links.filter((l) => l.id !== id);
    if (selectedLink === id) selectedLink = null;
    if (hoverLink === id) hoverLink = null;
    persist();
    renderLinks();
    renderSelection();
  }

  /** Remove the lines between the selected boxes (or all of a single box's lines). */
  function disconnectSelection() {
    const lines = selectionLinks();
    if (!lines.length || !canEdit()) return;
    pushHistory();
    const ids = new Set(lines.map((l) => l.id));
    page.links = page.links.filter((l) => !ids.has(l.id));
    persist();
    renderLinks();
    renderSelection();
    Util.toast(`Removed ${plural(lines.length, 'line')}`, { label: 'Undo', run: undoOn(page) });
  }

  function duplicate() {
    if (!selected.size || !canEdit()) return;
    pushHistory();
    const idMap = new Map();
    for (const b of page.boxes.filter((x) => selected.has(x.id))) {
      const copy = { ...b, id: Util.uid(), x: b.x + GRID * 2, y: b.y + GRID * 2 };
      idMap.set(b.id, copy.id);
      page.boxes.push(copy);
    }
    for (const l of page.links.filter((x) => idMap.has(x.from) && idMap.has(x.to))) {
      page.links.push({ ...l, id: Util.uid(), from: idMap.get(l.from), to: idMap.get(l.to) });
    }
    selected = new Set(idMap.values());
    selectedLink = null;
    persist();
    render();
  }

  /** skipHistory: continuing a colour-picker drag that already made an undo step. */
  function setColor(color, skipHistory = false) {
    if (!selected.size && !selectedLink) return;
    if (!canEdit()) return;
    if (!skipHistory) pushHistory();
    if (selectedLink) { const l = getLink(selectedLink); if (l) l.color = color; }
    else for (const id of selected) { const b = getBox(id); if (b) b.color = color; }
    persist();
    render();
  }

  function updateLink(fn, id = selectedLink) {
    const l = id && getLink(id);
    if (!l || !canEdit()) return;
    pushHistory();
    fn(l);
    persist();
    renderLinks();
    renderSelection();
  }

  function reverseLink(id) { updateLink((l) => { [l.from, l.to] = [l.to, l.from]; }, id); }

  function nudge(dx, dy) {
    if (!selected.size || !canEdit()) return;
    if (Date.now() - lastNudge > 700) pushHistory(); // group rapid key presses into one undo step
    lastNudge = Date.now();
    wakeGrid();
    const prev = new Map();
    for (const id of selected) {
      const b = getBox(id);
      if (!b) continue;
      prev.set(id, displayPos.get(id) || { x: b.x, y: b.y });
      b.x += dx;
      b.y += dy;
    }
    glide(prev, 130);
    persist();
  }

  function bringToFront(ids) {
    const front = page.boxes.filter((b) => ids.has(b.id));
    page.boxes = page.boxes.filter((b) => !ids.has(b.id)).concat(front);
    for (const b of front) { const el = boxEls.get(b.id); if (el) els.boxes.appendChild(el); }
  }

  /* =====================================================================
     Pictures
     ===================================================================== */

  /** Store picture files and add each as a box at `at` (client point) or the middle of the view. */
  async function addImages(files, at) {
    if (!page || !files || !files.length || !canEdit()) return;
    const p = page;
    const added = [];
    for (const f of files) {
      try { added.push(await Images.add(f)); }
      catch (err) { Util.toast(err.message || 'Could not add that picture'); }
    }
    if (!added.length || page !== p) return;
    finishEdit(); commitLabel();
    const c = at ? toWorld(at.x, at.y) : viewCenter();
    pushHistory();
    const ids = added.map((im, i) => {
      const w = Math.round(clamp(im.width, 120, 320));
      const h = w * (im.height / im.width);
      return makeBox(c.x - w / 2 + i * GRID * 2, c.y - h / 2 + i * GRID * 2, { w, h: IMG_BOX_H, img: im.id, ratio: im.height / im.width }).id;
    });
    select(ids);
    persist();
    render();
    Util.toast(added.length === 1 ? 'Picture added — double-click it to add a caption' : `${added.length} pictures added`);
  }

  async function pickImages(at) {
    if (!page || !canEdit()) return;
    const files = await Images.pick(true);
    addImages(files, at);
  }

  /** Put a picture on an existing box (replacing any it had). */
  async function setBoxImage(id, file) {
    if (!page || !canEdit()) return;
    const p = page;
    let im;
    try { im = await Images.add(file); } catch (err) { Util.toast(err.message || 'Could not add that picture'); return; }
    const b = page === p && getBox(id);
    if (!b) return;
    pushHistory();
    b.img = im.id;
    b.ratio = im.height / im.width;
    b.h = IMG_BOX_H;
    persist();
    render();
  }

  async function pickBoxImage(id) {
    if (!canEdit()) return;
    const [file] = await Images.pick(false);
    if (file) setBoxImage(id, file);
  }

  function removeBoxImage(id) {
    const b = getBox(id);
    if (!b || !b.img || !canEdit()) return;
    pushHistory();
    b.img = null;
    b.ratio = null;
    b.h = BOX_H;
    persist();
    render();
  }

  function onDragOver(e) {
    if (!page || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = page.locked ? 'none' : 'copy';
    els.dropHint.hidden = !!page.locked;
  }

  function onDrop(e) {
    els.dropHint.hidden = true;
    if (!page) return;
    const files = Images.filesFrom(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const boxEl = hit && hit.closest ? hit.closest('#boxes-layer .box') : null;
    if (boxEl && files.length === 1 && !isText(getBox(boxEl.dataset.id))) setBoxImage(boxEl.dataset.id, files[0]);
    else addImages(files, { x: e.clientX, y: e.clientY });
  }

  /* =====================================================================
     Clipboard (copy / cut / paste boxes, paste pictures and text)
     ===================================================================== */

  function copySelection() {
    const boxes = page.boxes.filter((b) => selected.has(b.id));
    if (!boxes.length) return null;
    const ids = new Set(boxes.map((b) => b.id));
    const links = page.links.filter((l) => ids.has(l.from) && ids.has(l.to));
    const text = boxes.map((b) => [b.title, b.desc, isNote(b) ? Util.htmlText(cleanNote(b.note)) : ''].filter(Boolean).join('\n')).filter(Boolean).join('\n\n')
      || `${plural(boxes.length, 'box')} from Note Web`;
    clipboard = { text, boxes: JSON.parse(JSON.stringify(boxes)), links: JSON.parse(JSON.stringify(links)), at: Date.now(), pastes: 0 };
    try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {}); } catch (e) { /* not allowed */ }
    return clipboard;
  }

  function copyBoxes() {
    const c = copySelection();
    if (c) Util.toast(`Copied ${plural(c.boxes.length, 'box')}`);
  }

  function cutBoxes() {
    if (!selected.size || !canEdit()) return;
    const c = copySelection();
    if (!c) return;
    pushHistory();
    page.boxes = page.boxes.filter((b) => !selected.has(b.id));
    page.links = page.links.filter((l) => !selected.has(l.from) && !selected.has(l.to));
    selected = new Set();
    selectedLink = null;
    persist();
    render();
    Util.toast(`Cut ${plural(c.boxes.length, 'box')} — Ctrl+V to paste`);
  }

  /** Native copy/cut events: put the copied boxes' text on the system clipboard. */
  function onClipboardEvent(e) {
    if (!isActive() || Util.isTyping(document.activeElement)) return;
    let c = clipboard && Date.now() - clipboard.at < 1500 ? clipboard : null; // just copied with the keyboard
    if (!c && selected.size) {
      if (e.type === 'cut') cutBoxes(); else copyBoxes();
      c = clipboard;
    }
    if (!c) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', c.text);
  }

  function onPaste(e) {
    if (!isActive() || Util.isTyping(document.activeElement)) return;
    clearTimeout(pasteFallback);
    pasteFallback = null;
    const dt = e.clipboardData;
    const files = Images.filesFrom(dt);
    const text = dt ? dt.getData('text/plain') : '';
    e.preventDefault();
    const at = pointerInside() ? pointer : null;
    if (files.length) addImages(files, at);
    else if (clipboard && (text === clipboard.text || !text.trim())) pasteBoxes(at);
    else if (text.trim()) addTextBox(text, at);
  }

  /** Ctrl+V: if the browser doesn't send a paste event, paste our own boxes anyway. */
  function schedulePasteFallback() {
    clearTimeout(pasteFallback);
    pasteFallback = setTimeout(() => {
      pasteFallback = null;
      if (clipboard && isActive()) pasteBoxes(pointerInside() ? pointer : null);
    }, 120);
  }

  function pasteBoxes(at) {
    if (!page || !clipboard || !canEdit()) return;
    finishEdit(); commitLabel();
    clipboard.pastes++;
    const src = clipboard.boxes;
    let dx, dy;
    if (at) { // centre the pasted group on the pointer
      const p = toWorld(at.x, at.y);
      const minX = Math.min(...src.map((b) => b.x)), maxX = Math.max(...src.map((b) => b.x + b.w));
      const minY = Math.min(...src.map((b) => b.y)), maxY = Math.max(...src.map((b) => b.y + b.h));
      dx = p.x - (minX + maxX) / 2;
      dy = p.y - (minY + maxY) / 2;
    } else {
      dx = dy = GRID * 2 * clipboard.pastes;
    }
    if (snapEnabled()) { dx = snapValue(dx); dy = snapValue(dy); }
    pushHistory();
    const idMap = new Map();
    for (const b of src) {
      const copy = { ...b, id: Util.uid(), x: b.x + dx, y: b.y + dy };
      idMap.set(b.id, copy.id);
      page.boxes.push(copy);
    }
    for (const l of clipboard.links) page.links.push({ ...l, id: Util.uid(), from: idMap.get(l.from), to: idMap.get(l.to) });
    selected = new Set(idMap.values());
    selectedLink = null;
    persist();
    render();
  }

  /** Pasted plain text becomes a box: first line = title, the rest = description. */
  function addTextBox(text, at) {
    if (!canEdit()) return;
    finishEdit(); commitLabel();
    const lines = text.replace(/\r/g, '').trim().split('\n');
    const title = lines[0].trim().slice(0, 300);
    const desc = lines.slice(1).join('\n').trim();
    const p = at ? toWorld(at.x, at.y) : viewCenter();
    pushHistory();
    const b = makeBox(p.x - BOX_W / 2, p.y - BOX_H / 2, { title, desc });
    select([b.id]);
    persist();
    render();
  }

  /* =====================================================================
     Editing box text and link labels
     ===================================================================== */

  function placeCaretAtEnd(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /** fresh = the box was just created (its creation is already one undo step).
   *  at = client point that was double-clicked: put the caret there. */
  function startEdit(id, field = 'title', fresh = false, at = null) {
    if (editing && editing.id === id) return;
    finishEdit();
    commitLabel();
    const el = boxEls.get(id);
    const b = getBox(id);
    if (!el || !b) return;
    if (!canEdit()) { select([id]); return; }
    editing = { id, before: fresh ? null : snapshot() };
    select([id]);
    el.classList.add('editing');
    const { t, d, n } = partsOf(el);
    let target = t;
    if (isNote(b)) { // no title: always write in the note itself
      n.contentEditable = 'true';
      n.spellcheck = !!Settings.get('spellcheck');
      target = n;
      updateNoteEmpty(n);
    } else {
      t.contentEditable = EDITABLE;
      d.contentEditable = EDITABLE;
      if (field === 'desc') target = d;
    }
    target.focus({ preventScroll: true });
    const r = at && document.caretRangeFromPoint ? document.caretRangeFromPoint(at.x, at.y) : null;
    if (r && target.contains(r.startContainer)) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    else placeCaretAtEnd(target);
  }

  function finishEdit() {
    if (!editing) return;
    const { id, before, mark } = editing;
    editing = null;
    const el = boxEls.get(id);
    const b = page && getBox(id);
    if (el) {
      const { t, d, n } = partsOf(el);
      if (b) {
        if (isNote(b)) {
          const html = cleanNote(n.innerHTML);
          b.note = Util.htmlText(html) || /<(li|hr)\b/i.test(html) ? html : '';
        } else {
          b.title = t.innerText.replace(/\s*\n\s*/g, ' ').trim();
          b.desc = d.innerText.replace(/\s+$/, '');
        }
      }
      el.classList.remove('editing');
      t.contentEditable = 'false';
      d.contentEditable = 'false';
      n.contentEditable = 'false';
      noteSrc.delete(n); // re-render from the cleaned HTML
      if (el.contains(document.activeElement)) document.activeElement.blur();
    }
    if (b && isText(b) && !b.note) { // free text with nothing written in it goes away
      const h = history();
      if (before === null && mark && h.undo[h.undo.length - 1] === mark) h.undo.pop(); // as if it was never added
      else pushHistory(before !== null ? before : snapshot());
      page.boxes = page.boxes.filter((x) => x !== b);
      page.links = page.links.filter((l) => l.from !== id && l.to !== id);
      selected.delete(id);
      persist();
      render();
      return;
    }
    if (b) {
      if (before !== null && before !== snapshot()) pushHistory(before);
      persist();
      renderBoxes();
      renderLinks();
    }
  }

  function onBoxInput(e) {
    if (!editing) return;
    const b = getBox(editing.id);
    if (!b) return;
    const f = e.target;
    if (f.classList.contains('box-title')) b.title = f.innerText;
    else if (f.classList.contains('box-desc')) b.desc = f.innerText;
    else if (f.classList.contains('box-note')) {
      // A new checklist item starts unticked.
      if (e.inputType === 'insertParagraph') { const li = caretBlock(f); if (li && li.nodeName === 'LI') li.classList.remove('checked'); }
      b.note = f.innerHTML;
      updateNoteEmpty(f);
      if (isText(b)) { renderLinks(); updateFrame(); } // free text grows with its text
      return; // note boxes have a fixed size
    }
    renderLinks(); // the box may have grown
  }

  /** Is the box being edited completely empty (no text, no picture)? */
  function editingIsEmpty() {
    const el = editing && boxEls.get(editing.id);
    const b = editing && getBox(editing.id);
    if (!el || !b || b.img) return false;
    const { t, d, n } = partsOf(el);
    return !t.textContent.trim() && !d.textContent.trim() && !n.textContent.trim() && !n.querySelector('li, hr');
  }

  function onBoxKeyDown(e) {
    if (!editing) return;
    const field = e.target;
    // Backspace / Delete in a box with nothing in it removes the box.
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey && editingIsEmpty()) {
      e.preventDefault();
      e.stopPropagation();
      if (isText(getBox(editing.id))) finishEdit(); // empty free text removes itself
      else deleteSelection();
      return;
    }
    if (field.classList.contains('box-note')) { onNoteKeyDown(e, field); return; }
    // Keys that end editing must not also reach the board shortcuts (after finishEdit
    // the field is no longer editable, so Escape would deselect, Enter would re-edit…).
    if (['Escape', 'Enter', 'Tab'].includes(e.key)) e.stopPropagation();
    const isTitle = field.classList.contains('box-title');
    const { t, d } = partsOf(boxEls.get(editing.id));
    const next = d;
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      finishEdit();
    } else if (isTitle && (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey))) {
      e.preventDefault();
      next.focus({ preventScroll: true });
      placeCaretAtEnd(next);
    } else if (!isTitle && e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      t.focus({ preventScroll: true });
      placeCaretAtEnd(t);
    } else if (!isTitle && e.key === 'Tab') {
      e.preventDefault();
      finishEdit();
    }
  }

  /* ---------- Note boxes: rich text with Markdown-style shortcuts ---------- */

  function updateNoteEmpty(n) {
    n.classList.toggle('is-empty', !n.textContent.trim() && !n.querySelector('li, hr, h3'));
  }

  /** The block (p, li, h3, …) the caret is in, inside note body n. */
  function caretBlock(n) {
    const sel = getSelection();
    if (!sel.rangeCount) return null;
    let node = sel.getRangeAt(0).startContainer;
    if (!n.contains(node)) return null;
    while (node && node !== n) {
      if (node.nodeType === 1 && /^(P|DIV|LI|H1|H2|H3|BLOCKQUOTE|PRE)$/.test(node.nodeName)) return node;
      node = node.parentNode;
    }
    return null;
  }

  const exec = (cmd, arg = null) => { try { document.execCommand(cmd, false, arg); } catch (err) { /* unsupported */ } };

  const listKind = (el) => (el && /^(UL|OL)$/.test(el.nodeName) ? el.nodeName + (el.classList.contains('checklist') ? '-check' : '') : null);

  /** Bullets / numbers / checklist for the current line(s); the same kind again turns it off. */
  function noteList(n, kind) {
    const block = caretBlock(n);
    const list = block && block.closest('ul, ol');
    const tag = kind === 'ol' ? 'OL' : 'UL';
    const want = tag + (kind === 'check' ? '-check' : '');
    if (list && listKind(list) === want) {
      exec(tag === 'OL' ? 'insertOrderedList' : 'insertUnorderedList'); // toggle off
    } else if (list && list.nodeName === tag) {
      const li = block.closest('li');
      if (li) separate(li, want); else list.classList.toggle('checklist', kind === 'check');
    } else {
      // The browser joins a new list onto a list right before / after it, even a different kind.
      let top = block;
      while (top && top.parentNode !== n) top = top.parentNode;
      const near = [top && listKind(top.previousElementSibling), top && listKind(top.nextElementSibling)];
      exec(tag === 'OL' ? 'insertOrderedList' : 'insertUnorderedList');
      const now = caretBlock(n);
      const li = now && now.closest('li');
      if (li) {
        hoistList(n, li.parentElement);
        if (near.some((k) => k && k !== want)) separate(li, want);
        else li.parentElement.classList.toggle('checklist', kind === 'check');
      }
    }
    noteChanged(n);
  }

  /** Chrome puts a new list inside the paragraph it came from (<p><ul>…</ul></p>), so the next
   *  list joins onto it. Move the list out so it sits directly in the note. */
  function hoistList(n, list) {
    const host = list.parentElement;
    if (!host || host === n || !/^(P|DIV|H[1-6]|BLOCKQUOTE)$/.test(host.nodeName) || host.parentNode !== n) return;
    const sel = getSelection();
    const r = sel.rangeCount ? sel.getRangeAt(0) : null;
    const caret = r && list.contains(r.startContainer) ? [r.startContainer, r.startOffset] : null;
    const rest = host.cloneNode(false);
    while (list.nextSibling) rest.appendChild(list.nextSibling);
    host.after(list);
    if (rest.textContent.trim() || rest.querySelector('img, hr, li')) list.after(rest);
    if (!host.textContent.trim() && !host.querySelector('img, hr, li')) host.remove();
    if (caret) {
      const range = document.createRange();
      range.setStart(caret[0], caret[1]);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  /** Give list item li a list of its own of kind `want` (e.g. "UL-check"), splitting its list. */
  function separate(li, want) {
    const list = li.parentElement;
    const sel = getSelection();
    const r = sel.rangeCount ? sel.getRangeAt(0) : null;
    const caret = r && li.contains(r.startContainer) ? [r.startContainer, r.startOffset] : null;
    const after = [];
    for (let s = li.nextElementSibling; s; s = s.nextElementSibling) after.push(s);
    const [tag, check] = want.split('-');
    const mine = document.createElement(tag);
    if (check) mine.className = 'checklist';
    list.after(mine);
    mine.appendChild(li);
    if (after.length) {
      const rest = document.createElement(list.nodeName);
      if (list.className) rest.className = list.className;
      rest.append(...after);
      mine.after(rest);
    }
    if (!list.children.length) list.remove();
    const range = document.createRange();
    if (caret) range.setStart(caret[0], caret[1]); else { range.selectNodeContents(li); range.collapse(false); }
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function noteBlock(n, tag) {
    const block = caretBlock(n);
    exec('formatBlock', block && block.nodeName === tag.toUpperCase() ? 'p' : tag);
    noteChanged(n);
  }

  /** Highlight the selected text in a note box (or remove the highlight around the caret). */
  function noteHighlight(n) {
    const sel = getSelection();
    if (!sel.rangeCount || !n.contains(sel.anchorNode)) return;
    if (sel.isCollapsed) {
      let m = sel.anchorNode;
      while (m && m !== n && m.nodeName !== 'MARK') m = m.parentNode;
      if (m && m !== n) { m.replaceWith(...m.childNodes); noteChanged(n); return; }
      Util.toast('Select some text to highlight it');
      return;
    }
    exec('styleWithCSS', true);
    exec('hiliteColor', 'rgb(1, 2, 3)');
    exec('styleWithCSS', false);
    for (const span of [...n.querySelectorAll('[style]')]) {
      if (!/background-color:\s*rgb\(1,\s*2,\s*3\)/i.test(span.getAttribute('style') || '')) continue;
      const m = document.createElement('mark');
      m.className = 'hl hl-yellow';
      m.append(...span.childNodes);
      span.replaceWith(m);
    }
    noteChanged(n);
  }

  function noteChanged(n) {
    const b = editing && getBox(editing.id);
    if (b && isNote(b)) b.note = n.innerHTML;
    updateNoteEmpty(n);
    if (isText(b)) renderLinks();
  }

  /** Typing one of these at the start of a line, then a space, converts the line. */
  const NOTE_MARKS = {
    '-': (n) => noteList(n, 'ul'), '*': (n) => noteList(n, 'ul'),
    '[]': (n) => noteList(n, 'check'), '[ ]': (n) => noteList(n, 'check'),
    '#': (n) => noteBlock(n, 'h3'), '##': (n) => noteBlock(n, 'h3'), '###': (n) => noteBlock(n, 'h3'),
    '>': (n) => noteBlock(n, 'blockquote'),
  };

  function onNoteKeyDown(e, n) {
    // Keys handled here must not also reach the board shortcuts.
    if (['Escape', 'Enter', 'Tab'].includes(e.key)) e.stopPropagation();
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.key === 'Escape' || (e.key === 'Enter' && mod)) { e.preventDefault(); finishEdit(); return; }
    if (mod && e.shiftKey && (e.code === 'Period' || e.code === 'Comma')) { e.preventDefault(); e.stopPropagation(); noteTextSize(e.code === 'Period' ? 1 : -1); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const block = caretBlock(n);
      if (block && block.nodeName === 'LI') { exec(e.shiftKey ? 'outdent' : 'indent'); noteChanged(n); return; }
      finishEdit();
      return;
    }
    if (mod && e.shiftKey) {
      const map = { '7': 'ol', '&': 'ol', '8': 'ul', '*': 'ul', '9': 'check', '(': 'check' };
      const list = map[e.key] || (e.code === 'Digit7' ? 'ol' : e.code === 'Digit8' ? 'ul' : e.code === 'Digit9' ? 'check' : null);
      if (list) { e.preventDefault(); e.stopPropagation(); noteList(n, list); return; }
      if (key === 'h') { e.preventDefault(); e.stopPropagation(); noteHighlight(n); return; }
      if (key === 'x') { e.preventDefault(); e.stopPropagation(); exec('strikeThrough'); noteChanged(n); return; }
    }
    if (mod && !e.shiftKey && e.key === 'Enter') return;
    if (e.key === ' ' && !mod) {
      const block = caretBlock(n);
      const sel = getSelection();
      const r = sel.rangeCount && sel.getRangeAt(0);
      if (!r || !r.collapsed) return;
      const pre = document.createRange();
      pre.setStart(block || n, 0);
      pre.setEnd(r.startContainer, r.startOffset);
      const text = pre.toString();
      const rule = NOTE_MARKS[text] || (/^\d+\.$/.test(text) ? (x) => noteList(x, 'ol') : null);
      if (!rule || (block && block.nodeName === 'LI' && text !== '[]' && text !== '[ ]')) return;
      e.preventDefault();
      sel.removeAllRanges();
      sel.addRange(pre);
      exec('delete');
      rule(n);
    }
  }

  function onBoxFocusOut(e) {
    if (!editing) return;
    const el = boxEls.get(editing.id);
    if (el && e.relatedTarget && el.contains(e.relatedTarget)) return; // moving between title/description
    if (!document.hasFocus()) return; // switching windows: keep editing
    finishEdit();
  }

  function onPlainPaste(e) {
    if (!e.target.isContentEditable) return;
    e.preventDefault();
    e.stopPropagation();
    const dt = e.clipboardData;
    const text = (dt && dt.getData('text/plain')) || '';
    const html = dt && dt.getData('text/html');
    const n = e.target.closest && e.target.closest('.box-note');
    if (n && html) { exec('insertHTML', cleanNote(html)); noteChanged(n); return; }
    exec('insertText', text);
  }

  function editLabel(id) {
    const l = getLink(id);
    if (!l) return;
    finishEdit();
    commitLabel();
    if (!canEdit()) { select([], id); return; }
    editingLabel = id;
    selected = new Set();
    selectedLink = id;
    const existing = els.labels.querySelector(`.link-label[data-id="${CSS.escape(id)}"]`);
    if (existing) existing.remove();

    const le = document.createElement('div');
    le.className = 'link-label editing selected';
    le.dataset.id = id;
    le.textContent = l.label || '';
    le.contentEditable = EDITABLE;
    els.labels.appendChild(le);
    le.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); commitLabel(); }
    });
    le.addEventListener('blur', () => commitLabel());

    renderLinks();
    renderSelection();
    le.focus({ preventScroll: true });
    placeCaretAtEnd(le);
  }

  function commitLabel() {
    if (!editingLabel) return;
    const id = editingLabel;
    editingLabel = null;
    const le = els.labels.querySelector('.link-label.editing');
    const l = page && getLink(id);
    if (l && le) {
      const text = le.innerText.replace(/\s+/g, ' ').trim();
      if (text !== (l.label || '')) {
        pushHistory();
        l.label = text;
        persist();
      }
    }
    if (le) le.remove();
    if (page) { renderLinks(); renderSelection(); }
  }

  /* =====================================================================
     Pointer interaction
     ===================================================================== */

  function toWorld(clientX, clientY) {
    const r = els.viewport.getBoundingClientRect();
    return { x: (clientX - r.left - page.view.x) / page.view.zoom, y: (clientY - r.top - page.view.y) / page.view.zoom };
  }

  /** Start a drag gesture. handlers: { onStart, onMove(e, dx, dy), onEnd(e, moved) } */
  function beginDrag(e, handlers) {
    endDrag();
    drag = { ...handlers, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  function endDrag() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    drag = null;
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      els.linkDel.hidden = true;
      if (drag.onStart) drag.onStart(e);
    }
    wakeGrid();
    if (drag.onMove) drag.onMove(e, dx, dy);
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    endDrag();
    if (d.onEnd && page) d.onEnd(e, d.moved);
    if (page) updateLinkDel();
  }

  /** Hovering a line shows a × button on it for removing it. */
  function onPointerOver(e) {
    if (e.pointerType === 'touch' || !page || drag) return;
    const t = e.target;
    if (!t.closest) return;
    if (t.closest('.link-del')) { clearTimeout(hoverTimer); return; }
    const lk = t.closest('.link, .link-label');
    clearTimeout(hoverTimer);
    if (lk) {
      if (hoverLink !== lk.dataset.id) { hoverLink = lk.dataset.id; updateLinkDel(); }
    } else if (hoverLink) {
      hoverTimer = setTimeout(() => { hoverLink = null; updateLinkDel(); }, 280);
    }
  }

  function onPointerDown(e) {
    if (!page) return;
    const t = e.target;
    if (t.closest('.selection-bar, .help-card, .tool-dock, .zoom-dock, .link-del')) return;
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      if (spaceDown) spacePanned = true;
      startPan(e, false);
      return;
    }
    if (e.button === 0 && toggleNoteCheck(e)) return;
    if (e.button !== 0 || t.isContentEditable) return;

    if (tool === 'snip') { startFrameSelect(e, true); return; }
    if (tool === 'text') {
      const onBox = t.closest('.box');
      const b = onBox && getBox(onBox.dataset.id);
      if (isNote(b)) { // clicked writing that's already there: write in it
        e.preventDefault();
        setTool('select');
        const at = { x: e.clientX, y: e.clientY };
        beginDrag(e, { onEnd: (ev, moved) => { if (!moved) startEdit(b.id, 'note', false, at); } });
        return;
      }
      if (!onBox && !t.closest('.handle, .resize, .link, .link-label, .sel-frame')) {
        const at = toWorld(e.clientX, e.clientY);
        const v0 = { ...page.view };
        // Write on release (a drag pans instead), so the click doesn't take the caret away again.
        beginDrag(e, {
          onMove: (ev, dx, dy) => { if (!page.locked) { page.view.x = v0.x + dx; page.view.y = v0.y + dy; applyView(); } },
          onEnd: (ev, moved) => { if (moved) { saveView(); return; } setTool('select'); Util.hideToast(); addTextAt(at); },
        });
        return;
      }
      setTool('select');
    }

    const handle = t.closest('.handle');
    if (handle) { startConnect(e, handle.closest('.box').dataset.id, handle.dataset.side); return; }
    const resize = t.closest('.resize');
    if (resize) { startResize(e, resize.closest('.box').dataset.id); return; }
    const boxEl = t.closest('.box');
    if (boxEl) { startMove(e, boxEl.dataset.id); return; }
    const linkEl = t.closest('.link, .link-label');
    if (linkEl) {
      if (e.altKey) deleteLink(linkEl.dataset.id); // Alt+click removes a line
      else { finishEdit(); select([], linkEl.dataset.id); }
      return;
    }
    if (t.closest('.sel-frame') && selected.size > 1) { startGroupMove(e); return; }

    if (!els.help.hidden) els.help.hidden = true;
    if (e.shiftKey) startFrameSelect(e, false);
    else startPan(e, true);
  }

  function startPan(e, clearOnClick) {
    if (page.locked) { // the view is frozen: a click still clears the selection
      beginDrag(e, {
        onStart: () => canMoveView(),
        onEnd: (ev, moved) => { if (!moved && clearOnClick) clearSelection(); },
      });
      return;
    }
    cancelView();
    const v0 = { ...page.view };
    els.viewport.classList.add('panning');
    beginDrag(e, {
      onMove: (ev, dx, dy) => {
        page.view.x = v0.x + dx;
        page.view.y = v0.y + dy;
        applyView();
      },
      onEnd: (ev, moved) => {
        els.viewport.classList.remove('panning');
        if (moved) saveView();
        else if (clearOnClick) clearSelection();
      },
    });
  }

  function startMove(e, id) {
    if (e.shiftKey) {
      if (selected.has(id)) { selected.delete(id); selectedLink = null; renderSelection(); return; }
      selected.add(id);
    } else if (!selected.has(id)) {
      selected = new Set([id]);
    }
    selectedLink = null;
    renderSelection();
    if (page.locked) { // selecting is fine, moving isn't
      beginDrag(e, { onStart: () => canEdit(), onEnd: (ev, moved) => { if (!moved && !e.shiftKey && selected.size > 1) select([id]); } });
      return;
    }
    dragSelection(e, id, () => { if (!e.shiftKey && selected.size > 1) select([id]); });
  }

  /** Drag the selection frame: moves the whole group. A plain click clears the selection. */
  function startGroupMove(e) {
    if (page.locked) { beginDrag(e, { onStart: () => canEdit(), onEnd: (ev, moved) => { if (!moved) clearSelection(); } }); return; }
    dragSelection(e, [...selected][0], clearSelection);
  }

  /** Clicking the tick box of a checklist item in a note box ticks it (even when not editing). */
  function toggleNoteCheck(e) {
    const li = e.target.closest && e.target.closest('.box-note ul.checklist > li');
    if (!li) return false;
    const r = li.getBoundingClientRect();
    const em = parseFloat(getComputedStyle(li).fontSize) || 13;
    const reach = em * 1.6 * page.view.zoom;
    const fromEdge = Settings.get('checkSide') === 'right' ? r.right - e.clientX : e.clientX - r.left;
    if (fromEdge > reach) return false; // not on the tick box
    e.preventDefault();
    const boxEl = li.closest('.box');
    const b = boxEl && getBox(boxEl.dataset.id);
    if (!b || !canEdit()) return true;
    const live = editing && editing.id === b.id;
    if (!live) pushHistory();
    li.classList.toggle('checked');
    const n = partsOf(boxEl).n;
    if (live) noteChanged(n);
    else { b.note = cleanNote(n.innerHTML); noteSrc.set(n, b.note); persist(); }
    return true;
  }

  function dragSelection(e, anchorId, onClick) {
    stopTween();
    const start = new Map();
    for (const sid of selected) { const b = getBox(sid); if (b) start.set(sid, { x: b.x, y: b.y }); }
    const anchor = start.get(anchorId) || start.values().next().value;
    if (!anchor) return;
    const zoom = page.view.zoom;

    beginDrag(e, {
      onStart: () => {
        pushHistory();
        bringToFront(selected);
        els.viewport.classList.add('dragging');
        for (const sid of start.keys()) { const el = boxEls.get(sid); if (el) el.classList.add('lifted'); }
        hoverLink = null;
      },
      onMove: (ev, dx, dy) => {
        let mx = dx / zoom;
        let my = dy / zoom;
        if (snapEnabled(ev)) {
          mx = snapValue(anchor.x + mx) - anchor.x;
          my = snapValue(anchor.y + my) - anchor.y;
        }
        for (const [sid, p] of start) {
          const b = getBox(sid);
          if (!b) continue;
          b.x = p.x + mx;
          b.y = p.y + my;
          updateBoxEl(boxEls.get(sid), b);
        }
        renderLinks();
      },
      onEnd: (ev, moved) => {
        els.viewport.classList.remove('dragging');
        for (const sid of start.keys()) { const el = boxEls.get(sid); if (el) el.classList.remove('lifted'); }
        if (moved) persist();
        else if (onClick) onClick();
      },
    });
  }

  function startResize(e, id) {
    if (!canEdit()) return;
    const b = getBox(id);
    const el = boxEls.get(id);
    const w0 = el.offsetWidth;
    const h0 = el.offsetHeight;
    const zoom = page.view.zoom;
    const note = isNote(b);
    select([id]);
    beginDrag(e, {
      still: id, // don't float while being resized
      onStart: () => pushHistory(),
      onMove: (ev, dx, dy) => {
        let w = w0 + dx / zoom;
        let h = h0 + dy / zoom;
        if (snapEnabled(ev)) {
          w = snapValue(b.x + w) - b.x;
          h = snapValue(b.y + h) - b.y;
        }
        if (isText(b)) { // free text: the width it wraps at (shown while dragging)
          b.w = Math.max(60, Math.round(w));
          updateBoxEl(el, b);
          el.style.width = `${b.w}px`;
          renderLinks();
          return;
        }
        b.w = Math.max(note ? 180 : b.img ? 80 : 120, Math.round(w));
        b.h = note ? Math.max(NOTE_MIN_H, Math.round(h)) : b.img ? IMG_BOX_H : Math.max(60, Math.round(h)); // pictures keep their shape
        updateBoxEl(el, b);
        renderLinks();
      },
      onEnd: (ev, moved) => {
        if (isText(b)) { updateBoxEl(el, b); renderLinks(); } // back to fitting its text
        if (moved) persist();
      },
    });
  }

  function startConnect(e, fromId, side) {
    if (!canEdit()) return;
    select([fromId]);
    let target = null;
    const setTarget = (id) => {
      if (target === id) return;
      if (target && boxEls.get(target)) boxEls.get(target).classList.remove('connect-target');
      target = id;
      if (target && boxEls.get(target)) boxEls.get(target).classList.add('connect-target');
    };

    beginDrag(e, {
      onStart: () => els.viewport.classList.add('connecting'),
      onMove: (ev) => {
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        const boxEl = hit && hit.closest ? hit.closest('#boxes-layer .box') : null;
        setTarget(boxEl && boxEl.dataset.id !== fromId ? boxEl.dataset.id : null);
        drawTempLink(fromId, side, toWorld(ev.clientX, ev.clientY), target);
      },
      onEnd: (ev, moved) => {
        els.viewport.classList.remove('connecting');
        els.temp.setAttribute('d', '');
        const to = target;
        setTarget(null);
        if (!moved) return;
        if (to) { connect(fromId, to); return; }
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 30) return;

        // Dropped on empty canvas: create a new box there, already connected.
        const p = toWorld(ev.clientX, ev.clientY);
        const offset = {
          right: [0, -BOX_H / 2], left: [-BOX_W, -BOX_H / 2],
          bottom: [-BOX_W / 2, 0], top: [-BOX_W / 2, -BOX_H],
        }[side];
        pushHistory();
        const parent = getBox(fromId);
        const b = makeBox(p.x + offset[0], p.y + offset[1], parent ? { color: parent.color } : {});
        makeLink(fromId, b.id);
        select([b.id]);
        persist();
        render();
        startEdit(b.id, 'title', true);
      },
    });
  }

  function drawTempLink(fromId, side, pt, targetId) {
    const from = getBox(fromId);
    if (!from) return;
    const a = liveRect(from);
    if (targetId) {
      const t = getBox(targetId);
      els.temp.setAttribute('d', linkGeometry(a, liveRect(t), pickSides(rectOf(from), rectOf(t))).d);
      return;
    }
    const p1 = sidePoint(a, side);
    const k = bend(p1, pt);
    const c1 = { x: p1.x + DIRS[side][0] * k, y: p1.y + DIRS[side][1] * k };
    els.temp.setAttribute('d', `M${p1.x},${p1.y} C${c1.x},${c1.y} ${pt.x},${pt.y} ${pt.x},${pt.y}`);
  }

  /** Shift+drag (adds to the selection) or the Snip tool (grabs a fresh group). */
  function startFrameSelect(e, snip) {
    const base = snip ? new Set() : new Set(selected);
    const vr = els.viewport.getBoundingClientRect();
    finishEdit();
    selectedLink = null;
    beginDrag(e, {
      onStart: () => {
        els.marquee.hidden = false;
        els.marquee.classList.toggle('snip', snip);
        els.marquee.dataset.label = '';
      },
      onMove: (ev) => {
        const x1 = Math.min(e.clientX, ev.clientX), y1 = Math.min(e.clientY, ev.clientY);
        const x2 = Math.max(e.clientX, ev.clientX), y2 = Math.max(e.clientY, ev.clientY);
        Object.assign(els.marquee.style, {
          left: `${x1 - vr.left}px`, top: `${y1 - vr.top}px`, width: `${x2 - x1}px`, height: `${y2 - y1}px`,
        });
        const a = toWorld(x1, y1);
        const b = toWorld(x2, y2);
        // Add boxes left-to-right so "Connect" chains them in reading order.
        const hits = page.boxes
          .filter((box) => {
            const r = rectOf(box);
            return r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y;
          })
          .sort((p, q) => p.x - q.x || p.y - q.y);
        selected = new Set(base);
        for (const box of hits) selected.add(box.id);
        if (snip) els.marquee.dataset.label = hits.length ? plural(hits.length, 'box') : 'Drag around boxes';
        renderSelection();
      },
      onEnd: (ev, moved) => {
        els.marquee.hidden = true;
        if (!snip) return;
        if (!moved) { clearSelection(); return; }
        if (selected.size) {
          setTool('select'); // ready to drag the snipped group around
          els.frame.classList.remove('flash');
          void els.frame.offsetWidth;
          els.frame.classList.add('flash');
        }
      },
    });
  }

  function onDblClick(e) {
    if (!page || tool !== 'select') return;
    const t = e.target;
    if (t.isContentEditable || t.closest('.selection-bar, .help-card, .tool-dock, .zoom-dock, .link-del')) return;
    const boxEl = t.closest('#boxes-layer .box');
    if (boxEl) {
      const field = t.closest('.box-desc') ? 'desc' : t.closest('.box-note') ? 'note' : t.closest('.box-title') ? 'title' : null;
      const b = getBox(boxEl.dataset.id);
      startEdit(boxEl.dataset.id, field || (isNote(b) ? 'note' : 'title'), false, field ? { x: e.clientX, y: e.clientY } : null);
      return;
    }
    const linkEl = t.closest('.link, .link-label');
    if (linkEl) { editLabel(linkEl.dataset.id); return; }
    addBoxAt(toWorld(e.clientX, e.clientY));
  }

  /* =====================================================================
     Right-click menus
     ===================================================================== */

  function onContextMenu(e) {
    if (!page) return;
    const t = e.target;
    if (t.isContentEditable || t.closest('.selection-bar, .help-card, .tool-dock, .zoom-dock')) return;
    e.preventDefault();
    finishEdit();
    commitLabel();
    const boxEl = t.closest('#boxes-layer .box');
    const lk = t.closest('.link, .link-label');
    let items;
    if (boxEl) items = boxMenu(boxEl.dataset.id);
    else if (lk) items = linkMenu(lk.dataset.id);
    else if (t.closest('.sel-frame') && selected.size > 1) items = boxMenu(null);
    else items = canvasMenu(e);
    Menu.show(e.clientX, e.clientY, items);
  }

  function boxMenu(id) {
    if (id && !selected.has(id)) select([id]);
    const ids = [...selected];
    const one = ids.length === 1 ? getBox(ids[0]) : null;
    if (page.locked) {
      return [
        { header: ids.length > 1 ? plural(ids.length, 'box') : 'Locked board' },
        { label: 'Copy', icon: 'copy', keys: 'Ctrl+C', run: copyBoxes },
        '-',
        { label: 'Unlock board', icon: 'unlock', keys: 'L', run: toggleLock },
      ];
    }
    const lines = selectionLinks();
    return [
      ids.length > 1 && { header: plural(ids.length, 'box') },
      one && { label: isNote(one) && !isText(one) ? 'Write in note' : 'Edit text', icon: 'edit', keys: 'Enter', run: () => startEdit(one.id, isNote(one) ? 'note' : 'title') },
      one && !isText(one) && { label: isNote(one) ? 'Turn into plain box' : 'Turn into note box', icon: isNote(one) ? 'square' : 'notebox', run: () => convertBox(one.id) },
      one && isText(one) && { label: 'Put in a note box', icon: 'notebox', run: () => convertBox(one.id, 'note') },
      one && !isText(one) && !one.img && { label: 'Turn into free text', icon: 'type', run: () => convertBox(one.id, 'text') },
      ids.map(getBox).some(isNote) && { label: 'Bigger text', icon: 'zoomIn', keys: 'Ctrl+Shift+.', disabled: !canEdit(), run: () => noteTextSize(1) },
      ids.map(getBox).some(isNote) && { label: 'Smaller text', icon: 'zoomOut', keys: 'Ctrl+Shift+,', disabled: !canEdit(), run: () => noteTextSize(-1) },
      one && !isText(one) && { label: one.img ? 'Replace picture…' : 'Add picture…', icon: 'image', run: () => pickBoxImage(one.id) },
      one && one.img && { label: 'Remove picture', icon: 'x', run: () => removeBoxImage(one.id) },
      one && one.img && { label: 'Open picture in a new tab', icon: 'open', run: () => Images.url(one.img).then((u) => u && window.open(u, '_blank')) },
      { swatches: COLORS, current: sharedColor() || '', run: (c) => setColor(c) },
      '-',
      { label: 'Copy', icon: 'copy', keys: 'Ctrl+C', run: copyBoxes },
      { label: 'Cut', icon: 'scissors', keys: 'Ctrl+X', run: cutBoxes },
      { label: 'Duplicate', icon: 'copy', keys: 'Ctrl+D', run: duplicate },
      '-',
      ids.length >= 2 && { label: 'Connect in order', icon: 'connect', keys: 'Space', run: connectSelected },
      lines.length && {
        label: ids.length >= 2 && lines.every((l) => selected.has(l.from) && selected.has(l.to)) ? `Disconnect (${plural(lines.length, 'line')})` : `Remove lines (${lines.length})`,
        icon: 'unlink', run: disconnectSelection,
      },
      one && { label: 'Add connected box', icon: 'plus', keys: 'Tab', run: addChild },
      '-',
      { label: ids.length > 1 ? `Delete ${plural(ids.length, 'box')}` : 'Delete', icon: 'trash', keys: 'Del', danger: true, run: deleteSelection },
    ];
  }

  function linkMenu(id) {
    const l = getLink(id);
    if (!l) return [];
    finishEdit();
    select([], id);
    if (page.locked) return [{ header: 'Locked board' }, { label: 'Unlock board', icon: 'unlock', keys: 'L', run: toggleLock }];
    return [
      { label: l.label ? 'Edit label' : 'Add label', icon: 'type', keys: 'Enter', run: () => editLabel(id) },
      { label: 'Arrow head', checked: l.arrow !== false, run: () => updateLink((x) => { x.arrow = x.arrow === false; }, id) },
      { label: 'Dashed', checked: !!l.dashed, run: () => updateLink((x) => { x.dashed = !x.dashed; }, id) },
      { label: 'Reverse direction', icon: 'swap', run: () => reverseLink(id) },
      { swatches: COLORS, current: l.color || '', run: (c) => updateLink((x) => { x.color = c; }, id) },
      '-',
      { label: 'Remove line', icon: 'trash', keys: 'Del / Alt+click', danger: true, run: () => deleteLink(id) },
    ];
  }

  function canvasMenu(e) {
    const at = { x: e.clientX, y: e.clientY };
    const locked = !!page.locked;
    return [
      { label: 'New box here', icon: 'square', keys: 'B', disabled: locked, run: () => addBoxAt(toWorld(at.x, at.y)) },
      { label: 'New note box here', icon: 'notebox', keys: 'N', disabled: locked, run: () => addNoteBox(toWorld(at.x, at.y)) },
      { label: 'Write text here', icon: 'type', keys: 'T', disabled: locked, run: () => addTextAt(toWorld(at.x, at.y)) },
      { label: 'Picture here…', icon: 'image', keys: 'I', disabled: locked, run: () => pickImages(at) },
      clipboard && { label: `Paste ${plural(clipboard.boxes.length, 'box')}`, icon: 'clipboard', keys: 'Ctrl+V', disabled: locked, run: () => pasteBoxes(at) },
      '-',
      { label: 'Select all', keys: 'Ctrl+A', run: () => select(page.boxes.map((b) => b.id)) },
      { label: 'Snip tool', icon: 'snip', keys: 'S', run: () => setTool('snip') },
      { label: 'Fit everything', icon: 'fit', keys: 'Shift+1', disabled: locked, run: fitView },
      '-',
      { label: 'Snap to grid', checked: !!Settings.get('snap'), keys: 'G', run: toggleSnap },
      { label: 'Space background', checked: spaceOn(), run: () => { Settings.set('boardBg', spaceOn() ? 'plain' : 'space'); Util.toast(spaceOn() ? 'Space background on, on every page (Settings → Appearance)' : 'Space background off'); } },
      { label: locked ? 'Unlock board' : 'Lock board', icon: locked ? 'unlock' : 'lock', keys: 'L', run: toggleLock },
    ];
  }

  /* =====================================================================
     Zoom & pan
     ===================================================================== */

  function zoomAt(sx, sy, factor, animate = false) {
    const v = animate ? currentView() : page.view;
    const z = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const k = z / v.zoom;
    const to = { x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k, zoom: z };
    if (animate) { animateView(to, 200); return; }
    cancelView();
    Object.assign(page.view, to);
    applyView();
    saveView();
  }

  function zoomBy(factor) {
    if (!page || !canMoveView()) return;
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, factor, true);
  }

  function onWheel(e) {
    if (!page) return;
    if (e.target.closest('.help-card')) return; // let the help card scroll
    // A note box with more text than fits scrolls by itself.
    const nb = !e.ctrlKey && !e.metaKey && e.target.closest('.box-note');
    if (nb && nb.scrollHeight > nb.clientHeight + 1 && !e.shiftKey) {
      const down = e.deltaY > 0;
      if (down ? nb.scrollTop + nb.clientHeight < nb.scrollHeight - 1 : nb.scrollTop > 0) return;
    }
    e.preventDefault();
    if (!canMoveView()) return;
    wakeGrid();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+wheel and trackpad pinch both arrive here.
      const r = els.viewport.getBoundingClientRect();
      const d = clamp(e.deltaY * unit, -50, 50);
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-d * 0.006));
    } else {
      cancelView();
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      page.view.x -= dx;
      page.view.y -= dy;
      applyView();
      saveView();
    }
  }

  /** Fit button / Shift+1 (not while locked). */
  function fitView() { if (page && canMoveView()) fit(); }

  function fit(animate = true) {
    if (!page) return;
    const r = els.viewport.getBoundingClientRect();
    let to;
    if (!page.boxes.length) {
      to = { x: Math.round(r.width / 2 - BOX_W / 2), y: Math.round(r.height / 2 - BOX_H), zoom: 1 };
    } else {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const b of page.boxes) {
        const q = rectOf(b);
        minX = Math.min(minX, q.x); minY = Math.min(minY, q.y);
        maxX = Math.max(maxX, q.x + q.w); maxY = Math.max(maxY, q.y + q.h);
      }
      const pad = 80;
      const bw = maxX - minX, bh = maxY - minY;
      const zoom = clamp(Math.min((r.width - pad * 2) / bw, (r.height - pad * 2) / bh), MIN_ZOOM, 1);
      to = { zoom, x: (r.width - bw * zoom) / 2 - minX * zoom, y: (r.height - bh * zoom) / 2 - minY * zoom };
    }
    if (animate && page.view) { animateView(to); return; }
    cancelView();
    page.view = to;
    applyView();
    saveView();
  }

  /** Pan just enough to bring a box on screen. */
  function ensureVisible(b) {
    cancelView();
    const r = els.viewport.getBoundingClientRect();
    const q = rectOf(b);
    const v = page.view;
    const m = 40;
    const sx = q.x * v.zoom + v.x, sy = q.y * v.zoom + v.y;
    const sw = q.w * v.zoom, sh = q.h * v.zoom;
    if (sx < m) v.x += m - sx;
    else if (sx + sw > r.width - m) v.x -= sx + sw - (r.width - m);
    if (sy < m) v.y += m - sy;
    else if (sy + sh > r.height - m) v.y -= sy + sh - (r.height - m);
    applyView();
    saveView();
  }

  /* =====================================================================
     Keyboard
     ===================================================================== */

  function setSpace(on) {
    if (on && !spaceDown) spacePanned = false;
    spaceDown = on;
    els.viewport.classList.toggle('space', on);
  }

  function onSelectionBarClick(e) {
    const sw = e.target.closest('.swatch');
    if (sw && !sw.classList.contains('custom')) { setColor(sw.dataset.color || null); return; }
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    switch (btn.dataset.act) {
      case 'delete': deleteSelection(); break;
      case 'duplicate': duplicate(); break;
      case 'connect': connectSelected(); break;
      case 'disconnect': disconnectSelection(); break;
      case 'image': if (selected.size === 1) pickBoxImage([...selected][0]); break;
      case 'arrow': updateLink((l) => { l.arrow = l.arrow === false; }); break;
      case 'dashed': updateLink((l) => { l.dashed = !l.dashed; }); break;
      case 'reverse': if (selectedLink) reverseLink(selectedLink); break;
      case 'label': if (selectedLink) editLabel(selectedLink); break;
      case 'nb-bold': case 'nb-italic': case 'nb-ul': case 'nb-check': case 'nb-hl': noteTool(btn.dataset.act); break;
      case 'nb-bigger': noteTextSize(1); break;
      case 'nb-smaller': noteTextSize(-1); break;
    }
  }

  /** Formatting buttons for a selected note box (starts writing in it if needed). */
  /** Bigger / smaller writing in the selected note boxes (or the one being written in). */
  const TEXT_STEPS = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5];
  function noteTextSize(dir) {
    if (!page || !canEdit()) return;
    const ids = editing ? [editing.id] : [...selected];
    const boxes = ids.map(getBox).filter(isNote);
    if (!boxes.length) return;
    if (!editing) pushHistory(); // while writing, it's part of that edit's undo step
    for (const b of boxes) {
      const cur = b.ts || 1;
      const next = dir > 0
        ? TEXT_STEPS.find((s) => s > cur + 0.001) ?? TEXT_STEPS[TEXT_STEPS.length - 1]
        : [...TEXT_STEPS].reverse().find((s) => s < cur - 0.001) ?? TEXT_STEPS[0];
      if (next === 1) delete b.ts; else b.ts = next;
    }
    persist();
    renderBoxes();
    const ts = boxes[0].ts || 1;
    const end = ts >= TEXT_STEPS[TEXT_STEPS.length - 1] ? ' (biggest)' : ts <= TEXT_STEPS[0] ? ' (smallest)' : '';
    Util.toast(`Text size ${Math.round(ts * 100)}%${end}`);
  }

  function noteTool(act) {
    const id = [...selected][0];
    const b = getBox(id);
    if (!isNote(b) || !canEdit()) return;
    if (!editing || editing.id !== id) startEdit(id, 'note');
    const { n } = partsOf(boxEls.get(id));
    if (!n.contains(getSelection().anchorNode)) { n.focus({ preventScroll: true }); placeCaretAtEnd(n); }
    switch (act) {
      case 'nb-bold': exec('bold'); noteChanged(n); break;
      case 'nb-italic': exec('italic'); noteChanged(n); break;
      case 'nb-ul': noteList(n, 'ul'); break;
      case 'nb-check': noteList(n, 'check'); break;
      case 'nb-hl': noteHighlight(n); break;
    }
  }

  function onKeyDown(e) {
    if (!isActive() || e.defaultPrevented || Menu.isOpen()) return;
    const t = e.target;
    if (Util.isTyping(t)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // Just clicked a page in the sidebar: letter shortcuts (B, N, L…) still work on the board;
    // the sidebar keeps Enter, Space, arrows, F2 and Backspace / Delete for its pages.
    if (t.closest && t.closest('.sidebar') && (mod || e.altKey || e.key.length !== 1 || e.key === ' ')) return;

    if (key === ' ' && !mod) { e.preventDefault(); if (!spaceDown && !page.locked) setSpace(true); return; }
    if (mod) {
      if (e.altKey) return;
      if (key === 'c') { if (selected.size) copyBoxes(); }         // the native copy event fills the clipboard
      else if (key === 'x') { if (selected.size) cutBoxes(); }
      else if (key === 'v') schedulePasteFallback();
      else if (key === 'd') { e.preventDefault(); duplicate(); }
      else if (key === 'a') { e.preventDefault(); select(page.boxes.map((b) => b.id)); }
      else if (e.shiftKey && (e.code === 'Period' || e.code === 'Comma')) { e.preventDefault(); noteTextSize(e.code === 'Period' ? 1 : -1); }
      return;
    }
    if (e.altKey) return;

    const step = e.shiftKey ? GRID * 5 : GRID;
    switch (key) {
      case 'Delete': case 'Backspace': e.preventDefault(); deleteSelection(); break;
      case 'Escape':
        if (tool !== 'select') setTool('select');
        clearSelection();
        els.help.hidden = true;
        hoverLink = null;
        updateLinkDel();
        break;
      case 'Enter': case 'F2':
        if (selected.size === 1) { e.preventDefault(); startEdit([...selected][0], 'title'); }
        else if (selectedLink) { e.preventDefault(); editLabel(selectedLink); }
        else if (key === 'F2') { e.preventDefault(); focusTitle(); }
        break;
      case 'Tab': if (selected.size === 1) { e.preventDefault(); addChild(); } break;
      case 'ArrowUp': if (selected.size) { e.preventDefault(); nudge(0, -step); } break;
      case 'ArrowDown': if (selected.size) { e.preventDefault(); nudge(0, step); } break;
      case 'ArrowLeft': if (selected.size) { e.preventDefault(); nudge(-step, 0); } break;
      case 'ArrowRight': if (selected.size) { e.preventDefault(); nudge(step, 0); } break;
      case '+': case '=': zoomBy(1.2); break;
      case '-': case '_': zoomBy(1 / 1.2); break;
      case '0': zoomBy(1 / currentView().zoom); break;
      case '!': fitView(); break; // Shift+1
      case '?': toggleHelp(); break;
      case 'v': if (!e.repeat) setTool('select'); break;
      case 's': if (!e.repeat) setTool(tool === 'snip' ? 'select' : 'snip'); break;
      case 'b':
        if (e.repeat) break;
        e.preventDefault();
        if (pointerInside()) addBoxAt(toWorld(pointer.x, pointer.y)); else addBoxAtCenter();
        break;
      case 'n':
        if (e.repeat) break;
        e.preventDefault();
        addNoteBox(pointerInside() ? toWorld(pointer.x, pointer.y) : null);
        break;
      case 't':
        if (e.repeat) break;
        e.preventDefault();
        if (pointerInside()) addTextAt(toWorld(pointer.x, pointer.y)); else setTool('text');
        break;
      case 'i': if (!e.repeat) { e.preventDefault(); pickImages(pointerInside() ? pointer : null); } break;
      case 'l': if (!e.repeat) toggleLock(); break;
      case 'g': if (!e.repeat) toggleSnap(); break;
      default: // some keyboard layouts report the unshifted key
        if (e.code === 'Digit1' && e.shiftKey) fitView();
        else if (e.code === 'Slash' && e.shiftKey) toggleHelp();
    }
  }

  /* =====================================================================
     Settings preview: a tiny static board drawn with the real styles
     ===================================================================== */

  function renderPreview(container) {
    const boxes = [
      { id: 'pv-a', x: 0, y: 44, w: 170, h: 60, title: '💡 Big idea', desc: 'A short description', color: '#facc15' },
      { id: 'pv-b', x: 270, y: 0, w: 160, h: 46, title: 'Research', desc: '', color: Settings.get('boxColor') || null },
      { id: 'pv-c', x: 270, y: 112, w: 160, h: 46, title: 'Build', desc: '', color: '#2dd4bf' },
    ];
    const arrow = Settings.get('newLineArrow') !== false;
    const links = [
      { id: 'pv-1', from: 'pv-a', to: 'pv-b', label: '', arrow },
      { id: 'pv-2', from: 'pv-a', to: 'pv-c', label: 'next', arrow },
    ];

    container.innerHTML = '<div class="preview-world"><svg class="board-links"><g></g></svg><div class="labels-layer"></div><div class="boxes-layer"></div></div>';
    const world = container.firstElementChild;
    const [svg, labels, layer] = world.children;
    const rects = new Map();
    for (const b of boxes) {
      const el = createBoxEl(b);
      updateBoxEl(el, b);
      layer.appendChild(el);
      rects.set(b.id, { x: b.x, y: b.y, w: el.offsetWidth, h: el.offsetHeight });
    }
    const delay = animDelay();
    for (const l of links) {
      const geo = linkGeometry(rects.get(l.from), rects.get(l.to));
      svg.firstElementChild.appendChild(linkEl(l, geo, false, delay));
      if (l.label) {
        const lb = document.createElement('div');
        lb.className = 'link-label';
        lb.textContent = l.label;
        lb.style.left = `${geo.mid.x}px`;
        lb.style.top = `${geo.mid.y}px`;
        labels.appendChild(lb);
      }
    }
    // Centre the drawing and match the grid.
    const maxX = Math.max(...[...rects.values()].map((r) => r.x + r.w));
    const maxY = Math.max(...[...rects.values()].map((r) => r.y + r.h));
    const ox = Math.round((container.clientWidth - maxX) / 2);
    const oy = Math.round((container.clientHeight - maxY) / 2);
    world.style.transform = `translate(${ox}px, ${oy}px)`;
    container.style.backgroundSize = `${GRID}px ${GRID}px`;
    container.style.backgroundPosition = `${ox}px ${oy}px`;
  }

  return {
    init, open, close, focusTitle, renderPreview,
    undo, redo, undoTime, toggleLock, addImages, addNoteBox: () => addNoteBox(),
    isLocked: () => !!(page && page.locked),
  };
})();
