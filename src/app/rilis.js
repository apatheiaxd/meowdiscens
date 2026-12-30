// Pembaruan aplikasi dari dalam aplikasi (butir 107, RANCANGAN 110 C / 123 D): versi terbaru dan unduh APK.
// Rute publik (tanpa token). Berkas rilis di <data meowdiscens>/rilis/ dengan versi.json; unggah hanya lewat skrip
// scripts/meow-rilis.mjs dijalankan dari /eksekusi (tidak ada rute unggah). Pemasangan APK dilakukan aplikasi di HP.
// #46 (23 Des): unduhan bisa dilanjutkan (Range, If-Range, ETag dari sidik berkas), dan pengunduh yang diam diputus (audit O17).
import fs from 'node:fs';
import path from 'node:path';

export const RULES = Object.freeze({ perMenit: 60, unduhSerentak: 3, simpan: 2, diamMs: 60_000 });
export const VERSI_RE = /^\d+\.\d+\.\d+$/;

export const rilisDir = () => path.resolve(process.env.APP_RILIS_DIR || path.join(path.resolve(process.env.USERS_DIR || 'data/users'), '..', 'rilis'));
const indexFile = () => path.join(rilisDir(), 'versi.json');

/** Daftar rilis (terbaru dulu menurut versi_kode). */
export function daftarRilis() {
  try { const r = JSON.parse(fs.readFileSync(indexFile(), 'utf8')); return (Array.isArray(r?.rilis) ? r.rilis : []).sort((a, b) => b.versi_kode - a.versi_kode); }
  catch { return []; }
}

/** GET /v1/versi: versi aktif terbaru, atau versi null bila belum ada rilis. */
export function versiTerbaru() {
  const r = daftarRilis()[0];
  if (!r) return { versi: null, versi_kode: null, apk_url: null, sha256: null, wajib: false, catatan: null };
  return { versi: r.versi, versi_kode: r.versi_kode, apk_url: `/v1/unduh/${r.versi}`, sha256: r.sha256, wajib: !!r.wajib, catatan: r.catatan ?? null, ukuran: r.ukuran ?? null };
}

/** Berkas APK untuk satu versi, atau null. */
export function berkasRilis(versi) {
  if (!VERSI_RE.test(String(versi))) return null;
  const r = daftarRilis().find((x) => x.versi === versi); if (!r) return null;
  const f = path.join(rilisDir(), path.basename(r.berkas));
  try { const st = fs.statSync(f); return st.isFile() ? { file: f, size: st.size, versi: r.versi, sidik: String(r.sha256 || `${st.size}-${Math.floor(st.mtimeMs)}`) } : null; } catch { return null; }
}

/** Satu rentang `bytes=a-b` | `bytes=a-` | `bytes=-n`. null = abaikan (kirim utuh); 'luar' = 416. Banyak rentang = kirim utuh. */
export function rentang(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h ?? '').trim()); if (!m || (m[1] === '' && m[2] === '')) return null;
  let a, b;
  if (m[1] === '') { const n = Number(m[2]); if (n === 0) return 'luar'; a = Math.max(0, size - n); b = size - 1; }
  else { a = Number(m[1]); b = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); if (m[2] !== '' && Number(m[2]) < a) return null; }
  return a >= size ? 'luar' : { a, b };
}
/**
 * Kirim satu APK (GET atau HEAD). Potongan hanya disambung bila berkasnya masih sama (If-Range = ETag).
 * Pengunduh yang tidak mengambil data `diamMs` diputus supaya tidak memegang jatah unduhan selamanya. @returns {number} status
 */
export function layaniUnduh(req, res, b, limiter, { diamMs = RULES.diamMs, log = () => {} } = {}) {
  const etag = `"${b.sidik}"`; const ir = req.headers['if-range'];
  const r = req.headers.range && (!ir || ir === etag) ? rentang(req.headers.range, b.size) : null;
  const dasar = { 'Content-Type': 'application/vnd.android.package-archive', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', ETag: etag,
    'Content-Disposition': `attachment; filename="meowdiscens-${b.versi}.apk"`, 'X-Content-Type-Options': 'nosniff' };
  if (r === 'luar') { res.writeHead(416, { ...dasar, 'Content-Range': `bytes */${b.size}`, 'Content-Length': 0 }); res.end(); return 416; }
  const status = r ? 206 : 200; const panjang = r ? r.b - r.a + 1 : b.size;
  const kepala = { ...dasar, 'Content-Length': panjang, ...(r ? { 'Content-Range': `bytes ${r.a}-${r.b}/${b.size}` } : {}) };
  if (req.method === 'HEAD') { res.writeHead(status, kepala); res.end(); return status; }
  if (!limiter.mulai()) return 503;
  res.writeHead(status, kepala);
  const st = fs.createReadStream(b.file, r ? { start: r.a, end: r.b } : {});
  let selesai = false; const akhir = () => { if (!selesai) { selesai = true; limiter.selesai(); } };
  st.on('error', () => { akhir(); res.destroy(); }); res.on('close', () => { akhir(); st.destroy(); });
  res.setTimeout(diamMs, () => { log('app.unduh_diam', { versi: b.versi }); res.destroy(); });
  st.pipe(res); log('app.unduh', { versi: b.versi, ...(r ? { lanjut: true } : {}) });
  return status;
}

/** Batas laju per kunci (IP atau akun; jendela tetap sejak permintaan pertama) dan jumlah unduhan serentak. Yang ditolak tidak menambah beban. */
export function createLimiter({ perMenit = RULES.perMenit, serentak = RULES.unduhSerentak, jendelaMs = 60_000 } = {}) {
  const hits = new Map(); let aktif = 0, sapu = 0;
  return {
    boleh(k, now = Date.now()) {
      if (hits.size > 5000 && now - sapu > jendelaMs / 6) { sapu = now; for (const [i, v] of hits) if (now - v.awal >= jendelaMs) hits.delete(i); }
      const v = hits.get(k);
      if (!v || now - v.awal >= jendelaMs) { hits.set(k, { awal: now, n: 1 }); return perMenit >= 1; }
      if (v.n >= perMenit) return false;
      v.n++; return true;
    },
    mulai() { if (aktif >= serentak) return false; aktif++; return true; },
    selesai() { aktif = Math.max(0, aktif - 1); },
    get aktif() { return aktif; },
  };
}

/** IP klien: X-Forwarded-For (entri terakhir, ditulis Caddy) hanya dipercaya bila koneksi dari loopback. */
export function clientIp(req) {
  const ra = String(req.socket?.remoteAddress || '');
  const lokal = ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return lokal && xff.length ? xff[xff.length - 1] : ra;
}
