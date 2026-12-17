/* Picture storage.
 * Pictures are shrunk (max 1600px) and kept in IndexedDB, which holds far more than
 * localStorage. Pages only store an id like "img_ab12cd". If IndexedDB is unavailable,
 * pictures fall back to localStorage as data URLs. */
const Images = (() => {
  const MAX_SIDE = 1600;
  const FALLBACK_KEY = 'noteweb:images:v1';
  const ID_RE = /^img_[a-z0-9]+$/i;
  const urls = new Map(); // id -> Promise<objectURL | null>
  let dbPromise = null;
  let fallback = null;    // { id: dataURL } when IndexedDB isn't available

  /* ---------- storage backends ---------- */

  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open('noteweb', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('images');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
          req.onblocked = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    }
    return dbPromise;
  }

  function tx(d, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = d.transaction('images', mode);
      const req = fn(t.objectStore('images'));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  function fallbackMap() {
    if (!fallback) {
      try { fallback = JSON.parse(localStorage.getItem(FALLBACK_KEY) || '{}') || {}; } catch (e) { fallback = {}; }
    }
    return fallback;
  }
  function saveFallback() {
    try { localStorage.setItem(FALLBACK_KEY, JSON.stringify(fallback)); }
    catch (e) { Util.toast('Not enough browser storage for that picture'); throw e; }
  }

  async function put(id, blob) {
    const d = await db();
    if (d) return tx(d, 'readwrite', (s) => s.put(blob, id));
    fallbackMap()[id] = await blobToDataURL(blob);
    saveFallback();
  }

  async function getBlob(id) {
    const d = await db();
    if (d) return (await tx(d, 'readonly', (s) => s.get(id))) || null;
    const data = fallbackMap()[id];
    return data ? dataURLToBlob(data) : null;
  }

  async function has(id) {
    const d = await db();
    if (d) return (await tx(d, 'readonly', (s) => s.count(id))) > 0;
    return id in fallbackMap();
  }

  /* ---------- conversions ---------- */

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  function dataURLToBlob(dataURL) {
    const [head, body] = dataURL.split(',');
    const type = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  async function decode(blob) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob); } catch (e) { /* e.g. SVG: fall back to <img> */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture')); };
      img.src = url;
    });
  }

  const canvasToBlob = (canvas, type, q) => new Promise((r) => canvas.toBlob(r, type, q));

  /* ---------- public ---------- */

  /** Store a picture file. Resolves to { id, width, height } (original size). */
  async function add(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('That file is not a picture');
    const src = await decode(file);
    const width = src.width || 400;
    const height = src.height || 300;
    let blob = file;
    const keepOriginal = /gif|svg/.test(file.type) || (file.size < 250 * 1024 && Math.max(width, height) <= MAX_SIDE);
    if (!keepOriginal) {
      const k = Math.min(1, MAX_SIDE / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * k);
      canvas.height = Math.round(height * k);
      canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
      let out = await canvasToBlob(canvas, 'image/webp', 0.86);
      if (!out || out.type !== 'image/webp') out = await canvasToBlob(canvas, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.86);
      if (out && out.size < file.size) blob = out;
    }
    if (src.close) src.close();
    const id = `img_${Util.uid()}`;
    await put(id, blob);
    return { id, width, height };
  }

  /** Object URL for showing a picture (null if it's missing). */
  function url(id) {
    if (!ID_RE.test(id || '')) return Promise.resolve(null);
    if (!urls.has(id)) {
      urls.set(id, getBlob(id).then((b) => (b ? URL.createObjectURL(b) : null)).catch(() => null));
    }
    return urls.get(id);
  }

  /** { id: dataURL } for the given ids — used by Export. */
  async function exportAll(ids) {
    const out = {};
    for (const id of ids) {
      const blob = await getBlob(id).catch(() => null);
      if (blob) out[id] = await blobToDataURL(blob);
    }
    return out;
  }

  /** Restore pictures from an export. Existing ones are kept. */
  async function importAll(map) {
    let n = 0;
    for (const [id, data] of Object.entries(map || {})) {
      if (!ID_RE.test(id) || typeof data !== 'string' || !data.startsWith('data:image/')) continue;
      if (await has(id)) continue;
      await put(id, dataURLToBlob(data));
      n++;
    }
    return n;
  }

  /** Total stored bytes and count (for Settings → Data). */
  async function usage() {
    const d = await db();
    if (!d) {
      const m = fallbackMap();
      return { count: Object.keys(m).length, bytes: Object.values(m).reduce((s, v) => s + v.length * 0.75, 0) };
    }
    const all = await tx(d, 'readonly', (s) => s.getAll());
    return { count: all.length, bytes: all.reduce((s, b) => s + (b.size || 0), 0) };
  }

  async function clear() {
    const d = await db();
    if (d) await tx(d, 'readwrite', (s) => s.clear());
    fallback = {};
    try { localStorage.removeItem(FALLBACK_KEY); } catch (e) { /* ignore */ }
    urls.clear();
  }

  /** Let the user pick picture files. Resolves to an array of File. */
  function pick(multiple = true) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = multiple;
      input.hidden = true;
      input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
      document.body.appendChild(input);
      input.click();
    });
  }

  /** Picture files from a clipboard / drag-and-drop DataTransfer. */
  function filesFrom(dt) {
    if (!dt) return [];
    return [...(dt.files || [])].filter((f) => /^image\//.test(f.type));
  }

  const isId = (id) => ID_RE.test(id || '');

  return { add, url, exportAll, importAll, usage, clear, pick, filesFrom, isId };
})();
