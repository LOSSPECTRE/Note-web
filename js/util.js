/* Small shared helpers used across the app. */
const Util = (() => {
  const uid = () =>
    Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 9);

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

  /** "just now", "5m ago", "3h ago", "yesterday", "Dec 3" */
  function timeAgo(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    if (s < 172800) return 'yesterday';
    const d = new Date(ts);
    const opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(undefined, opts);
  }

  let toastTimer = null;
  /** Show a short message. Optional action: { label, run }. */
  function toast(message, action) {
    const el = document.getElementById('toast');
    if (!el) return;
    // A modal dialog sits above everything else, so show the toast inside it when one is open.
    const host = document.querySelector('dialog[open]') || document.body;
    if (el.parentElement !== host) host.appendChild(el);
    el.innerHTML = `<span>${esc(message)}</span>`;
    if (action) {
      const btn = document.createElement('button');
      btn.textContent = action.label;
      btn.onclick = () => { el.hidden = true; action.run(); };
      el.appendChild(btn);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, action ? 6000 : 2400);
  }

  /** Take the message away now (a hint that's done its job). */
  function hideToast() {
    const el = document.getElementById('toast');
    if (el) el.hidden = true;
    clearTimeout(toastTimer);
  }

  /** Is the user typing in this element (so single-key shortcuts must not fire)? */
  const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

  /** Are animations enabled (Settings → Appearance → Animations, and the OS setting)? */
  const motion = () => document.documentElement.dataset.motion !== 'off'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Plain text of a page (for search, excerpts and the switcher). */
  function pageText(p) {
    if (p.type === 'board') {
      return [...p.boxes.map((b) => `${b.title} ${b.desc} ${b.note ? htmlText(b.note) : ''}`), ...p.links.map((l) => l.label)]
        .join(' · ').replace(/\s+/g, ' ').replace(/^[\s·]+|[\s·]+$/g, '');
    }
    return htmlText(p.content || '').replace(/\s+/g, ' ').trim();
  }

  /** Text of some rich-text HTML, one line per paragraph / list item. */
  function htmlText(html) {
    const marked = String(html).replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>|<br\s*\/?>/gi, '$&\n');
    return new DOMParser().parseFromString(marked, 'text/html').body.textContent.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  }

  return { uid, esc, timeAgo, toast, hideToast, isTyping, motion, pageText, htmlText };
})();
