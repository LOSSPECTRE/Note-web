/* Settings window: built from the SECTIONS description below, kept in sync with Settings. */
const SettingsPanel = (() => {
  const BOX_COLORS = [null, '#facc15', '#fb923c', '#f87171', '#f472b6', '#a78bfa', '#60a5fa', '#2dd4bf', '#4ade80'];
  const LINE_COLORS = [null, '#111827', '#374151', '#6b7280', '#cbd5e1', '#f87171', '#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6'];
  const ACCENTS = [null, '#3b82f6', '#0ea5e9', '#14b8a6', '#22c55e', '#f59e0b', '#f97316', '#f43f5e', '#ec4899', '#a855f7'];

  const SECTIONS = [
    {
      id: 'appearance', label: 'Appearance', icon: 'palette',
      fields: [
        { key: 'theme', label: 'Theme', type: 'seg', options: [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match system']] },
        { key: 'accent', label: 'Accent colour', hint: 'Buttons, selections and highlights', type: 'color', palette: ACCENTS },
        { key: 'boardBg', label: 'Background', hint: 'Space: stars and a black hole behind every page. On boards the grid goes see-through and lights up while you move, zoom or drag', type: 'seg', options: [['plain', 'Plain'], ['space', 'Space']] },
        { key: 'spaceBlackHole', label: 'Black hole', hint: 'Slowly spins and drifts in the Space background', type: 'toggle' },
        { key: 'motion', label: 'Animations', hint: 'Boxes pop in, glide and float; lines draw themselves in', type: 'toggle' },
        { key: 'uiFont', label: 'App font', hint: 'Used everywhere, unless boxes or notes pick their own below', type: 'fonts' },
      ],
    },
    {
      id: 'boxes', label: 'Boxes', icon: 'square', preview: true,
      fields: [
        { key: 'boxStyle', label: 'Box design', type: 'tiles', options: [['card', 'Card'], ['solid', 'Solid'], ['outline', 'Outline'], ['sticky', 'Sticky note'], ['minimal', 'Minimal']] },
        { key: 'boxFloat', label: 'Floating', hint: 'Boxes drift up and down in a slow wave, and their lines move with them', type: 'seg', options: [['off', 'Off'], ['calm', 'Calm'], ['lively', 'Lively']] },
        { key: 'boxFont', label: 'Font', type: 'fonts', app: true },
        { key: 'boxRadius', label: 'Corner roundness', type: 'range', min: 0, max: 24, step: 1, unit: 'px' },
        { key: 'boxShadow', label: 'Shadows', hint: 'Soft drop shadow under each box', type: 'toggle' },
        { key: 'boxText', label: 'Text size', type: 'seg', options: [[0.9, 'Small'], [1, 'Medium'], [1.15, 'Large']] },
        { key: 'noteBoxText', label: 'Note box text', hint: 'Writing in note boxes. One box can be bigger or smaller too: select it and press A+ / A−', type: 'range', min: 12, max: 26, step: 1, unit: 'px' },
        { key: 'boxWidth', label: 'Width of new boxes', type: 'range', min: 140, max: 400, step: 20, unit: 'px' },
        { key: 'boxColor', label: 'Colour of new boxes', hint: 'Boxes added with Tab or by dragging a line take their parent\'s colour', type: 'color', palette: BOX_COLORS },
      ],
    },
    {
      id: 'lines', label: 'Lines', icon: 'spline', preview: true,
      fields: [
        { key: 'lineStyle', label: 'Line shape', type: 'seg', options: [['curved', 'Curved'], ['straight', 'Straight'], ['elbow', 'Elbow']] },
        { key: 'lineWidth', label: 'Thickness', type: 'range', min: 1, max: 6, step: 0.5, unit: 'px' },
        { key: 'lineColor', label: 'Default line colour', hint: 'Used by every line you haven\'t coloured yourself. Click a line to colour just that one.', type: 'color', palette: LINE_COLORS },
        { key: 'arrowShape', label: 'Arrow head', type: 'seg', options: [['triangle', 'Triangle'], ['chevron', 'Chevron'], ['circle', 'Dot']] },
        { key: 'newLineArrow', label: 'New lines have arrows', type: 'toggle' },
        { key: 'linePulse', label: 'Light pulses', hint: 'A glow travels along each line towards its arrow', type: 'toggle' },
        { key: 'lineAnimated', label: 'Animated flow', hint: 'Dashes travel along each line in its direction', type: 'toggle' },
      ],
    },
    {
      id: 'canvas', label: 'Canvas', icon: 'grid', preview: true,
      fields: [
        { key: 'gridStyle', label: 'Grid', type: 'seg', options: [['dots', 'Dots'], ['lines', 'Lines'], ['none', 'None']] },
        { key: 'gridSize', label: 'Grid size', hint: 'Also the step boxes snap to', type: 'seg', options: [[10, 'Small'], [20, 'Medium'], [40, 'Large']] },
        { key: 'snap', label: 'Snap to grid', hint: 'Hold Alt while dragging to place freely', type: 'toggle' },
      ],
    },
    {
      id: 'notes', label: 'Notes', icon: 'note',
      fields: [
        { key: 'noteFont', label: 'Font', type: 'fonts', app: true },
        { key: 'noteSize', label: 'Text size', type: 'range', min: 13, max: 22, step: 1, unit: 'px' },
        { key: 'noteWidth', label: 'Page width', type: 'seg', options: [[640, 'Narrow'], [760, 'Normal'], [960, 'Wide'], [0, 'Full']] },
        { key: 'noteLayout', label: 'Layout', hint: 'Side: notes start at the left edge, under the toolbar\'s H1. Middle: a column in the middle. Centred: every line centred. Single lines can differ: Ctrl+Shift+L / E / R', type: 'seg', options: [['side', 'Side'], ['middle', 'Middle'], ['center', 'Centred']] },
        { key: 'checkSide', label: 'Tick boxes', hint: 'Which side of a checklist item the box sits on (notes and note boxes)', type: 'seg', options: [['left', 'Left'], ['right', 'Right']] },
        { key: 'spellcheck', label: 'Spell check', type: 'toggle' },
      ],
    },
    { id: 'shortcuts', label: 'Shortcuts', icon: 'keyboard', custom: shortcutsHTML },
    { id: 'data', label: 'Data', icon: 'database', custom: dataHTML },
  ];

  let dialog = null;
  let preview = null;
  let current = 'appearance';
  let actions = {};

  /* ---------- markup ---------- */

  function swatchRowHTML(f) {
    const auto = `<button type="button" class="swatch-auto" data-value="">Default</button>`;
    const swatches = f.palette.filter(Boolean).map((c) =>
      `<button type="button" class="swatch" data-value="${c}" style="--c:${c}" title="${c}"></button>`).join('');
    const custom = `<label class="swatch custom" title="Pick any colour"><input type="color" data-key="${f.key}" value="#7c83ff"></label>`;
    return `<div class="swatch-row" data-key="${f.key}">${auto}${swatches}${custom}</div>`;
  }

  function tilesHTML(f) {
    return `<div class="style-tiles" data-key="${f.key}">${f.options.map(([v, label]) => `
      <button type="button" class="style-tile" data-value="${v}">
        <div class="box" data-variant="${v}" style="--c:#a78bfa">
          <div class="box-title">Title</div><div class="box-desc">Description</div>
        </div>
        <span>${label}</span>
      </button>`).join('')}</div>`;
  }

  /** Font picker: each tile shows "Aa" in its own font. */
  function fontsHTML(f) {
    const opts = Object.entries(Settings.FONTS).map(([k, v]) => [k, v.label, v.stack]);
    if (f.app) opts.unshift(['app', 'Same as app', 'var(--font)']);
    return `<div class="font-tiles" data-key="${f.key}">${opts.map(([v, label, stack]) => `
      <button type="button" class="font-tile" data-value="${v}" style="font-family:${Util.esc(stack)}">
        <span class="font-aa">Aa</span><span class="font-name">${label}</span>
      </button>`).join('')}</div>`;
  }

  function fieldHTML(f) {
    let control = '';
    switch (f.type) {
      case 'seg':
        control = `<div class="seg" data-key="${f.key}">${f.options.map(([v, l]) => `<button type="button" data-value="${v}">${l}</button>`).join('')}</div>`;
        break;
      case 'toggle':
        control = `<button type="button" class="switch" role="switch" data-key="${f.key}" aria-label="${f.label}"><span></span></button>`;
        break;
      case 'range':
        control = `<div class="range"><input type="range" data-key="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" aria-label="${f.label}"><output data-out="${f.key}" data-unit="${f.unit || ''}"></output></div>`;
        break;
      case 'color': control = swatchRowHTML(f); break;
      case 'tiles': control = tilesHTML(f); break;
      case 'fonts': control = fontsHTML(f); break;
    }
    const stacked = f.type === 'color' || f.type === 'tiles' || f.type === 'fonts';
    return `
      <div class="setting${stacked ? ' stacked' : ''}">
        <div class="setting-text">
          <div class="setting-label">${f.label}</div>
          ${f.hint ? `<div class="setting-hint">${f.hint}</div>` : ''}
        </div>
        <div class="setting-control">${control}</div>
      </div>`;
  }

  function shortcutsHTML() {
    const groups = [
      ['Everywhere', [
        ['Ctrl + K  or  Ctrl + P', 'Quick switcher: search and jump to any page (Enter right away = previous page)'],
        ['Alt + ↑ / Alt + ↓', 'Previous / next page in the sidebar'],
        ['Alt + Shift + ↑ / ↓', 'Previous / next page of the same kind (note → note, board → board)'],
        ['Alt + 1 … 9', 'Jump to page 1–9 in the sidebar (hold Alt to see the numbers)'],
        ['Alt + A', 'All pages'], ['Alt + N', 'New note'], ['Alt + B', 'New board'],
        ['Alt + P', 'Pin / unpin this page'], ['F2', 'Rename this page'],
        ['Ctrl + Z / Ctrl + Y', 'Undo / redo (also brings back deleted pages)'],
        ['Backspace', 'Delete what you clicked: boxes, lines, pictures, pages in the sidebar, cards (while typing in a box: Esc first, or empty the box)'],
        ['Ctrl + \\', 'Show / hide the sidebar'], ['Ctrl + ,', 'Settings'], ['Ctrl + /', 'This list'],
        ['Ctrl + S', 'Save now (it also saves automatically)'],
      ]],
      ['Boards', [
        ['V / S', 'Select tool / Snip tool (drag a frame to grab boxes, then move, copy or delete them)'],
        ['B  or double-click', 'New box'], ['N', 'New note box (lists, checklists, headings — connect it like any box)'], ['T', 'Write text right where the mouse is: no box, bullets and checklists work (or the Text tool in the dock: click anywhere)'],
        ['Ctrl + Shift + .  /  ,', 'Note box: bigger / smaller text'],
        ['I, paste or drop', 'Add a picture'],
        ['L', 'Lock / unlock the board (locked: no moving, zooming or editing)'], ['G', 'Snap to grid on / off'],
        ['Shift + click 2 boxes, Space', 'Connect them (more boxes = a chain)'],
        ['Drag a dot on a box', 'Connect, or drop on empty space for a new box'],
        ['Hover a line → ×,  Alt + click', 'Remove a line'],
        ['Tab', 'Add a connected box'], ['Enter / F2', 'Edit the selected box / line label'],
        ['Ctrl + C / X / V', 'Copy, cut, paste boxes (pasting text makes a new box)'],
        ['Ctrl + D / Ctrl + A', 'Duplicate / select all'], ['Arrow keys', 'Nudge (Shift = bigger steps)'],
        ['Scroll / Space + drag', 'Pan'], ['Ctrl + scroll,  + − 0', 'Zoom'], ['Shift + 1', 'Fit everything'],
        ['Right-click', 'Menu for boxes, lines and the canvas'],
      ]],
      ['Notes', [
        ['Ctrl + B / I / U', 'Bold, italic, underline'], ['Ctrl + Shift + X', 'Strikethrough'],
        ['Ctrl + E', 'Inline code'], ['Ctrl + Shift + H', 'Highlight'],
        ['Ctrl + K (text selected)', 'Add a link'],
        ['Ctrl + Alt + 1 / 2 / 3 / 0', 'Heading 1–3 / normal text'],
        ['Ctrl + Shift + 7 / 8 / 9', 'Numbered list / bullet list / checklist'],
        ['Ctrl + Enter', 'Tick a checklist item'], ['Ctrl + Shift + I, paste or drop', 'Add a picture'],
        ['Ctrl + Shift + L / E / R', 'This line: to the left side / centred / to the right side (again: back to normal)'],
        ['Click a picture → Connect', 'Draw a line from the picture to a paragraph or list'],
        ['# ## ###  + space', 'Headings'], ['-  1.  []  + space', 'Lists and checklists'],
        ['>  ```  ---  + space', 'Quote, code block, divider'], ['`code` + space', 'Inline code'],
      ]],
      ['All pages', [
        ['Click / Enter or double-click', 'Select / open'], ['Arrow keys', 'Move between cards'],
        ['Backspace', 'Delete'], ['P', 'Pin'],
      ]],
    ];
    return groups.map(([title, rows]) => `<h4 class="shortcut-group">${title}</h4><dl class="shortcut-list">${rows.map(([k, v]) => `<dt>${Util.esc(k)}</dt><dd>${Util.esc(v)}</dd>`).join('')}</dl>`).join('');
  }

  function dataHTML() {
    return `
      <div class="setting">
        <div class="setting-text"><div class="setting-label">Storage</div><div class="setting-hint" id="storage-info"></div></div>
      </div>
      <div class="setting">
        <div class="setting-text"><div class="setting-label">Backup</div><div class="setting-hint">Download everything as a file, or merge a backup back in</div></div>
        <div class="setting-control"><button type="button" class="btn" data-action="export">${Icons.svg('download')}Export</button><button type="button" class="btn" data-action="import">${Icons.svg('upload')}Import</button></div>
      </div>
      <div class="setting">
        <div class="setting-text"><div class="setting-label">Reset settings</div><div class="setting-hint">Put every option back to its default. Your pages are not touched.</div></div>
        <div class="setting-control"><button type="button" class="btn" data-action="reset-settings">Reset</button></div>
      </div>
      <div class="setting">
        <div class="setting-text"><div class="setting-label">Delete everything</div><div class="setting-hint">Removes all notes and boards from this browser. Export a backup first!</div></div>
        <div class="setting-control"><button type="button" class="btn danger" data-action="delete-all">Delete all pages</button></div>
      </div>`;
  }

  function build() {
    dialog = document.getElementById('settings');
    dialog.innerHTML = `
      <nav class="settings-nav">
        <h2>Settings</h2>
        ${SECTIONS.map((s) => `<button type="button" data-tab="${s.id}">${Icons.svg(s.icon)}${s.label}</button>`).join('')}
      </nav>
      <div class="settings-main">
        <header class="settings-head">
          <h3 id="settings-title"></h3>
          <button type="button" class="icon-btn" data-action="close" data-tip="Close" data-keys="Esc">${Icons.svg('x')}</button>
        </header>
        <div class="settings-scroll">
          <div class="settings-preview" id="settings-preview" aria-hidden="true"></div>
          ${SECTIONS.map((s) => `<section class="settings-section" data-panel="${s.id}">${s.custom ? s.custom() : s.fields.map(fieldHTML).join('')}</section>`).join('')}
        </div>
      </div>`;
    preview = dialog.querySelector('#settings-preview');

    dialog.addEventListener('click', onClick);
    dialog.addEventListener('input', onInput);
    // Click on the dimmed backdrop closes the window.
    dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) dialog.close(); });
  }

  /* ---------- events ---------- */

  function onClick(e) {
    const tab = e.target.closest('[data-tab]');
    if (tab) { show(tab.dataset.tab); return; }

    const action = e.target.closest('[data-action]');
    if (action) { runAction(action.dataset.action); return; }

    const sw = e.target.closest('.swatch-row [data-value]');
    if (sw) { Settings.set(sw.closest('[data-key]').dataset.key, sw.dataset.value || null); return; }

    const choice = e.target.closest('.seg [data-value], .style-tiles [data-value], .font-tiles [data-value]');
    if (choice) { Settings.set(choice.closest('[data-key]').dataset.key, choice.dataset.value); return; }

    const toggle = e.target.closest('.switch[data-key]');
    if (toggle) Settings.set(toggle.dataset.key, !Settings.get(toggle.dataset.key));
  }

  function onInput(e) {
    const key = e.target.dataset.key;
    if (!key) return;
    if (e.target.type === 'range') Settings.set(key, Number(e.target.value));
    else if (e.target.type === 'color') Settings.set(key, e.target.value);
  }

  function runAction(name) {
    switch (name) {
      case 'close': dialog.close(); break;
      case 'export': actions.exportData(); break;
      case 'import': actions.importData(); break;
      case 'reset-settings':
        if (confirm('Reset all settings to their defaults?')) { Settings.reset(); Util.toast('Settings reset'); }
        break;
      case 'delete-all':
        if (confirm('Delete ALL notes and boards from this browser?\n\nThis cannot be undone. Export a backup first if you might want them later.')) {
          Promise.resolve(actions.deleteAll()).then(updateStorageInfo);
        }
        break;
    }
  }

  /* ---------- state ---------- */

  function sync() {
    if (!dialog) return;
    const v = Settings.all();
    dialog.querySelectorAll('.seg, .style-tiles, .font-tiles').forEach((group) => {
      const cur = String(v[group.dataset.key]);
      group.querySelectorAll('[data-value]').forEach((b) => b.classList.toggle('active', b.dataset.value === cur));
    });
    dialog.querySelectorAll('.switch[data-key]').forEach((s) => {
      const on = !!v[s.dataset.key];
      s.classList.toggle('on', on);
      s.setAttribute('aria-checked', String(on));
    });
    dialog.querySelectorAll('input[type="range"][data-key]').forEach((r) => {
      r.value = v[r.dataset.key];
      const out = dialog.querySelector(`output[data-out="${r.dataset.key}"]`);
      if (out) out.textContent = `${v[r.dataset.key]}${out.dataset.unit}`;
    });
    dialog.querySelectorAll('.swatch-row').forEach((row) => {
      const cur = v[row.dataset.key] || '';
      let matched = false;
      row.querySelectorAll('[data-value]').forEach((b) => {
        const on = b.dataset.value.toLowerCase() === cur.toLowerCase();
        b.classList.toggle('active', on);
        matched = matched || on;
      });
      const custom = row.querySelector('.custom');
      const isCustom = !!cur && !matched;
      custom.classList.toggle('active', isCustom);
      custom.classList.toggle('has-color', isCustom);
      custom.style.setProperty('--c', isCustom ? cur : '');
      if (cur) custom.querySelector('input').value = cur;
    });
    if (!preview.hidden) Board.renderPreview(preview);
  }

  function show(id) {
    const section = SECTIONS.find((s) => s.id === id) || SECTIONS[0];
    current = section.id;
    dialog.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === current));
    dialog.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== current; });
    dialog.querySelector('#settings-title').textContent = section.label;
    preview.hidden = !section.preview;
    dialog.querySelector('.settings-scroll').scrollTop = 0;
    if (current === 'data') updateStorageInfo();
    sync();
  }

  async function updateStorageInfo() {
    const el = dialog.querySelector('#storage-info');
    if (!el) return;
    const fmt = (bytes) => { const kb = bytes / 1024; return kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`; };
    const pages = Store.state.pages;
    const notes = pages.filter((p) => p.type === 'note').length;
    const base = `${fmt(Store.usage())} of pages · ${notes} note${notes === 1 ? '' : 's'}, ${pages.length - notes} board${pages.length - notes === 1 ? '' : 's'}`;
    el.textContent = base;
    const pics = await Images.usage().catch(() => null);
    if (pics && pics.count) el.textContent = `${base} · ${pics.count} picture${pics.count === 1 ? '' : 's'} (${fmt(pics.bytes)})`;
  }

  /* ---------- public ---------- */

  function init(handlers) {
    actions = handlers;
    build();
    Settings.on(sync);
  }

  function open(tab) {
    if (!dialog.open) dialog.showModal();
    show(tab || current);
  }

  const isOpen = () => !!(dialog && dialog.open);

  return { init, open, isOpen };
})();
