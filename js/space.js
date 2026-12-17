/* Space background (Settings → Appearance → Background): one sky behind every page.
 * The nebula, black hole and shooting stars are pure CSS; this paints the three star layers
 * once and moves them a little as you pan a board or scroll a page, far stars less than near
 * ones, so the sky feels deep. */
const Space = (() => {
  const LAYERS = [
    { id: 'stars-far', T: 520, n: 240, r: [0.3, 0.9], a: [0.25, 0.7], f: 0.03, glow: false },
    { id: 'stars-near-a', T: 760, n: 42, r: [0.7, 1.5], a: [0.55, 1], f: 0.07, glow: true },
    { id: 'stars-near-b', T: 860, n: 36, r: [0.6, 1.3], a: [0.5, 0.95], f: 0.11, glow: true },
  ];
  const TINTS = ['255,255,255', '255,255,255', '205,218,255', '255,238,214', '186,204,255', '255,222,236'];
  let sky = null; // painted layers: [{ el, f (how much it follows), T (tile size) }]
  let last = { x: 0, y: 0 };

  const on = () => Settings.get('boardBg') === 'space';

  /** Paint the star tiles once (the same sky every time). */
  function paint() {
    if (sky) return;
    sky = LAYERS.map((L) => {
      const el = document.getElementById(L.id);
      const c = document.createElement('canvas');
      const dpr = 2;
      c.width = c.height = L.T * dpr;
      const g = c.getContext('2d');
      g.scale(dpr, dpr);
      let seed = L.T * 7 + L.n;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < L.n; i++) {
        const x = rnd() * L.T, y = rnd() * L.T;
        const r = L.r[0] + rnd() * (L.r[1] - L.r[0]);
        const a = L.a[0] + rnd() * (L.a[1] - L.a[0]);
        const tint = TINTS[Math.floor(rnd() * TINTS.length)];
        for (const ox of [-L.T, 0, L.T]) for (const oy of [-L.T, 0, L.T]) { // wrap so the tiles join up
          const px = x + ox, py = y + oy;
          if (px < -8 || py < -8 || px > L.T + 8 || py > L.T + 8) continue;
          if (L.glow) {
            const gr = g.createRadialGradient(px, py, 0, px, py, r * 4.5);
            gr.addColorStop(0, `rgba(${tint},${a * 0.45})`);
            gr.addColorStop(1, `rgba(${tint},0)`);
            g.fillStyle = gr;
            g.beginPath(); g.arc(px, py, r * 4.5, 0, Math.PI * 2); g.fill();
          }
          g.fillStyle = `rgba(${tint},${a})`;
          g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
        }
      }
      el.style.backgroundImage = `url(${c.toDataURL()})`;
      el.style.backgroundSize = `${L.T}px ${L.T}px`;
      el.style.top = el.style.left = `${-L.T}px`;
      return { el, f: L.f, T: L.T };
    });
  }

  /** Where the page is (a board's pan, or minus a page's scroll): the stars follow a little. */
  function move(x, y) {
    last = { x, y };
    if (!on()) return;
    paint();
    const m = (v, T) => ((v % T) + T) % T;
    for (const s of sky) s.el.style.transform = `translate3d(${m(x * s.f, s.T).toFixed(1)}px, ${m(y * s.f, s.T).toFixed(1)}px, 0)`;
  }

  function init() {
    // Scrolling a note or the page list drifts the stars too.
    for (const id of ['note-scroll', 'home-scroll']) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('scroll', () => move(0, -el.scrollTop * 2), { passive: true });
    }
    Settings.on(() => move(last.x, last.y)); // switched on: paint now
    move(0, 0);
  }

  return { init, move, on };
})();
