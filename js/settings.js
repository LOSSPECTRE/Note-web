/* User settings: stored separately from the pages, applied as CSS variables / data attributes. */
const Settings = (() => {
  const KEY = 'noteweb:settings:v1';
  const HEX = /^#[0-9a-f]{6}$/i;

  const DEFAULTS = Object.freeze({
    // Appearance
    theme: 'dark',          // dark | light | system
    accent: null,           // null = theme default, or #rrggbb
    motion: true,           // animations
    uiFont: 'sans',         // font of the whole app (see FONTS)
    // Boxes
    boxStyle: 'card',       // card | solid | outline | sticky | minimal
    boxRadius: 12,
    boxShadow: true,
    boxText: 1,             // text scale
    boxWidth: 220,          // width of new boxes
    boxColor: null,         // colour of new boxes
    boxFont: 'app',         // 'app' = same as the app font, or a key of FONTS
    boxFloat: 'lively',     // off | calm | lively — boxes drift in a slow wave
    noteBoxText: 15,        // px, writing in note boxes (each box can be bigger / smaller too)
    // Lines
    lineStyle: 'curved',    // curved | straight | elbow
    lineWidth: 2.5,
    lineColor: null,        // null = theme default, or #rrggbb
    arrowShape: 'triangle', // triangle | chevron | circle
    newLineArrow: true,
    lineAnimated: false,
    linePulse: true,        // light pulses travel along the lines
    // Canvas
    boardBg: 'plain',       // plain | space (stars + black hole; the grid shows while you move)
    spaceBlackHole: true,   // the black hole in the space background
    gridStyle: 'dots',      // dots | lines | none
    gridSize: 20,
    snap: true,
    // Notes
    noteFont: 'app',        // 'app' or a key of FONTS
    noteSize: 16,
    noteWidth: 760,         // 0 = full width
    noteLayout: 'middle',   // side (starts at the left, under the toolbar's H1) | middle (a column) | center (every line centred)
    checkSide: 'right',     // right | left — where checklist tick boxes sit
    spellcheck: true,
  });

  const COLOR_KEYS = new Set(['accent', 'lineColor', 'boxColor']);
  const CHOICES = {
    theme: ['dark', 'light', 'system'],
    boxStyle: ['card', 'solid', 'outline', 'sticky', 'minimal'],
    lineStyle: ['curved', 'straight', 'elbow'],
    arrowShape: ['triangle', 'chevron', 'circle'],
    gridStyle: ['dots', 'lines', 'none'],
    boardBg: ['plain', 'space'],
    boxFloat: ['off', 'calm', 'lively'],
    noteLayout: ['side', 'middle', 'center'],
    checkSide: ['left', 'right'],
  };
  /* Fonts: each is a list of look-alikes so it works on Windows, Mac and Linux. */
  const FONTS = Object.freeze({
    sans: { label: 'Default', stack: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
    rounded: { label: 'Rounded', stack: 'Quicksand, Nunito, "Varela Round", ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", sans-serif' },
    geometric: { label: 'Geometric', stack: '"URW Gothic", "Century Gothic", "Avenir Next", Avenir, Futura, Montserrat, "Trebuchet MS", sans-serif' },
    classic: { label: 'Classic', stack: '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif' },
    serif: { label: 'Book', stack: '"Iowan Old Style", "Palatino Linotype", Palatino, P052, "Book Antiqua", Georgia, serif' },
    storybook: { label: 'Storybook', stack: '"URW Bookman", "Bookman Old Style", Bookman, "Century Schoolbook", C059, Georgia, serif' },
    mono: { label: 'Code', stack: 'ui-monospace, "JetBrains Mono", "Fira Code", Hack, "SFMono-Regular", Menlo, Consolas, "DejaVu Sans Mono", monospace' },
    typewriter: { label: 'Typewriter', stack: '"Special Elite", "American Typewriter", "Courier Prime", "Courier New", "Courier 10 Pitch", Courier, monospace' },
    hand: { label: 'Handwritten', stack: '"Segoe Print", "Ink Free", "Bradley Hand", Noteworthy, "Chalkboard SE", "Comic Neue", "Comic Sans MS", Z003, cursive' },
  });
  const FONT_KEYS = new Set(['uiFont', 'boxFont', 'noteFont']);
  const fontStack = (key) => (key === 'app' || !FONTS[key] ? 'var(--font)' : FONTS[key].stack);

  const listeners = new Set();
  const lightQuery = window.matchMedia('(prefers-color-scheme: light)');
  let values = load();

  function valid(key, v) {
    if (COLOR_KEYS.has(key)) return v === null || (typeof v === 'string' && HEX.test(v));
    if (FONT_KEYS.has(key)) return Object.hasOwn(FONTS, v) || (v === 'app' && key !== 'uiFont');
    if (CHOICES[key]) return CHOICES[key].includes(v);
    if (typeof DEFAULTS[key] === 'number') return typeof v === 'number' && Number.isFinite(v);
    return typeof v === typeof DEFAULTS[key];
  }

  function load() {
    const out = { ...DEFAULTS };
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* ignore */ }
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(DEFAULTS)) if (k in saved && valid(k, saved[k])) out[k] = saved[k];
      // Before the app font existed, the notes' "Sans" simply meant the app font.
      if (!('uiFont' in saved) && out.noteFont === 'sans') out.noteFont = 'app';
      // The earlier "Text alignment" setting: centred notes stay centred.
      if (!('noteLayout' in saved) && saved.noteAlign === 'center') out.noteLayout = 'center';
    } else {
      // Carry over the theme from before settings existed.
      try {
        const t = localStorage.getItem('noteweb:theme');
        if (t === 'light' || t === 'dark') out.theme = t;
      } catch (e) { /* ignore */ }
    }
    return out;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { /* ignore */ }
  }

  function resolvedTheme() {
    if (values.theme === 'system') return lightQuery.matches ? 'light' : 'dark';
    return values.theme;
  }

  /** Push the current values onto the page (CSS variables + data attributes). */
  function apply() {
    const root = document.documentElement;
    const css = (name, value) => (value == null ? root.style.removeProperty(name) : root.style.setProperty(name, value));
    root.dataset.theme = resolvedTheme();
    css('--accent', values.accent);
    css('--link', values.lineColor);
    css('--line-width', `${values.lineWidth}px`);
    css('--box-radius', `${values.boxRadius}px`);
    css('--box-scale', String(values.boxText));
    css('--nb-size', `${values.noteBoxText}px`);
    css('--font', FONTS[values.uiFont].stack);
    css('--box-font', fontStack(values.boxFont));
    css('--note-font', fontStack(values.noteFont));
    css('--note-size', `${values.noteSize}px`);
    css('--note-width', values.noteWidth ? `${values.noteWidth}px` : 'none');
    root.dataset.boxStyle = values.boxStyle;
    root.dataset.boxShadow = values.boxShadow ? 'on' : 'off';
    root.dataset.lineAnim = values.lineAnimated ? 'on' : 'off';
    root.dataset.linePulse = values.linePulse ? 'on' : 'off';
    root.dataset.noteLayout = values.noteLayout;
    root.dataset.checkSide = values.checkSide;
    root.dataset.grid = values.gridStyle;
    root.dataset.boardBg = values.boardBg;
    root.dataset.blackHole = values.spaceBlackHole ? 'on' : 'off';
    root.dataset.lineColor = values.lineColor ? 'custom' : 'auto';
    root.dataset.motion = values.motion ? 'on' : 'off';
  }

  function emit(key) { listeners.forEach((fn) => fn(key)); }

  const get = (key) => values[key];
  const all = () => ({ ...values });

  function set(key, value) {
    if (!(key in DEFAULTS)) return;
    if (typeof DEFAULTS[key] === 'number') value = Number(value);
    if (!valid(key, value) || values[key] === value) return;
    values[key] = value;
    save();
    apply();
    emit(key);
  }

  function reset() {
    values = { ...DEFAULTS };
    save();
    apply();
    emit('*');
  }

  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  lightQuery.addEventListener('change', () => {
    if (values.theme === 'system') { apply(); emit('theme'); }
  });

  apply();
  return { DEFAULTS, FONTS, get, set, all, reset, on, resolvedTheme };
})();
