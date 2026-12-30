// Putaran-di-luar (eksekusi biasa 2 Des; RANCANGAN 165 C.1): persiapan hosting web Meowdiscens di bawah `/v1/web/*`.
// Tanpa domain baru, tanpa ubah Caddy (hanya /v1/* yang diteruskan), tanpa CORS (origin sama dengan API).
// Hanya MENYAJIKAN berkas statis hasil build klien web (apa pun kerangkanya) dari folder `web/` di samping `users/` dan `rilis/`.
// Tanpa data pribadi, tanpa token, tanpa skrip pihak ketiga (CSP ketat). Murni baca; tidak menulis apa pun.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const WEB = Object.freeze({ prefix: '/v1/web', maxBytes: 8 * 1024 * 1024, perMenit: 600 });
export const webDir = () => path.resolve(process.env.APP_WEB_DIR || path.join(path.resolve(process.env.USERS_DIR || 'data/users'), '..', 'web'));

const TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
});
/** CSP ketat: semuanya dari origin sendiri; sambungan hanya ke API yang sama. `wasm-unsafe-eval` hanya bila klien memakai .wasm. */
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/**
 * Cari berkas untuk path `/v1/web/...`. Menolak traversal, berkas tersembunyi, ekstensi di luar daftar, symlink keluar folder.
 * Path tanpa ekstensi jatuh ke index.html (aplikasi satu halaman).
 * @returns {{file:string, size:number, type:string, mtimeMs:number, spa:boolean}|null}
 */
export function resolveWeb(pathname, dir = webDir()) {
  let rel;
  try { rel = decodeURIComponent(pathname.slice(WEB.prefix.length)); } catch { return null; }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  const parts = rel.split('/').filter(Boolean);
  if (parts.some((s) => s === '..' || s === '.' || s.startsWith('.'))) return null;
  const root = fs.existsSync(dir) ? fs.realpathSync(dir) : null; if (!root) return null;
  const tryFile = (segs) => {
    const f = path.join(root, ...segs); let st;
    try { st = fs.lstatSync(f); } catch { return null; }
    if (!st.isFile() || st.size > WEB.maxBytes) return null;
    let real; try { real = fs.realpathSync(f); } catch { return null; }
    if (real !== root && !real.startsWith(root + path.sep)) return null;
    const type = TYPES[path.extname(f).toLowerCase()]; if (!type) return null;
    return { file: real, size: st.size, type, mtimeMs: st.mtimeMs };
  };
  const last = parts.at(-1) || '';
  if (!parts.length) { const i = tryFile(['index.html']); return i && { ...i, spa: true }; }
  if (path.extname(last)) { const r = tryFile(parts); return r && { ...r, spa: false }; }
  const i = tryFile(['index.html']); return i && { ...i, spa: true };   // rute klien (tanpa ekstensi) → index.html
}

/**
 * Berkas berhash di nama boleh di-cache lama; yang lain harus divalidasi ulang. Dikenali: heksadesimal (main.3fa9c1d2.js) dan hash
 * Vite/Rollup berhuruf campuran (main.Nbhh9B6o.js, style.x6fMtP4L.css): ruas terakhir 8–16 karakter [A-Za-z0-9_-] yang memuat huruf DAN angka,
 * supaya nama biasa ("style-guidelines.css") tidak ikut tertebak.
 */
export const hashedName = (f) => {
  const m = /^(?:.+)[.\-]([A-Za-z0-9_-]{8,16})\.[A-Za-z0-9]+$/.exec(path.basename(f)); if (!m) return false;
  const h = m[1];
  if (/^[0-9a-f]{8,}$/i.test(h) || (/\d/.test(h) && /[A-Za-z]/.test(h))) return true;
  // bug -86 (putaran 19): hash Vite 8 karakter bisa tanpa angka (main.DGJNnugl.js, main.wrsZaN-T.js). Dikenali bila tepat 8 karakter,
  // memuat huruf kecil DAN huruf besar, dan huruf besarnya ≥ 2 atau ada '-'/'_' (nama biasa seperti "Settings" tidak ikut).
  return h.length === 8 && /[a-z]/.test(h) && /[A-Z]/.test(h) && ((h.match(/[A-Z]/g) || []).length >= 2 || /[-_]/.test(h));
};

/** Tulis respons untuk GET/HEAD. @returns {number} status */
export function serveWeb(req, res, hit) {
  const base = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP, 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
  if (!hit) { res.writeHead(404, { ...base, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('Tidak ditemukan.'); return 404; }
  const etag = '"' + crypto.createHash('sha1').update(`${hit.size}-${Math.floor(hit.mtimeMs)}`).digest('hex').slice(0, 20) + '"';
  const cache = hit.spa || !hashedName(hit.file) ? 'no-cache' : 'public, max-age=31536000, immutable';
  const headers = { ...base, 'Content-Type': hit.type, 'Cache-Control': cache, ETag: etag };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return 304; }
  let file = hit.file, size = hit.size; const ae = String(req.headers['accept-encoding'] || '');
  const side = (ext, enc) => { if (!ae.includes(enc)) return false; try { const st = fs.statSync(hit.file + ext); if (st.isFile() && st.size <= WEB.maxBytes && st.mtimeMs >= hit.mtimeMs - 1000) { file = hit.file + ext; size = st.size; headers['Content-Encoding'] = enc; return true; } } catch { /* tanpa berkas terkompres */ } return false; };
  if (!side('.br', 'br')) side('.gz', 'gzip');
  headers.Vary = 'Accept-Encoding'; headers['Content-Length'] = size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return 200; }
  const st = fs.createReadStream(file); st.on('error', () => res.destroy()); res.on('close', () => st.destroy()); st.pipe(res);
  return 200;
}
