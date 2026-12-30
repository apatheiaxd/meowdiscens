// Catatan AI Meowdiscens (#123): letak berkas keadaan, label akun anonim, jam, dan log. Log hanya nama, angka, dan alasan; tidak pernah isi bahan,
// jawaban model, uid, atau kunci.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const stateDir = () => path.resolve(process.env.APP_STATE_DIR || path.join(path.dirname(path.resolve(process.env.USERS_DIR || 'data/users')), 'state'));
/** Jam bersama gerbang dan klien; tes menggantinya supaya jeda berjam-jam bisa diuji tanpa menunggu. */
export const waktu = { kini: () => Date.now() };

const garam = new Map();
/** Garam lokal label akun (state/log-garam, dibuat sekali; dipakai juga log layanan di main.js). */
function ambilGaram() {
  const f = path.join(stateDir(), 'log-garam'); if (garam.has(f)) return garam.get(f);
  let g = ''; try { g = fs.readFileSync(f, 'utf8').trim(); } catch { /* belum ada */ }
  if (!g) { g = crypto.randomBytes(16).toString('hex'); try { fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f, g, { mode: 0o600 }); } catch { /* sementara saja */ } }
  garam.set(f, g); return g;
}
/** Label akun untuk log dan hitungan: HMAC uid dengan garam lokal, bukan uid. */
export const akun = (uid) => crypto.createHmac('sha256', ambilGaram()).update(String(uid)).digest('hex').slice(0, 6);

let tulis = () => {};
export const pasangLog = (fn) => { tulis = typeof fn === 'function' ? fn : () => {}; };
/** Galat program untuk log: jenis, kode, dan letaknya, TANPA pesannya. Pesan JSON.parse, RegExp, dan FTS menyalin potongan teks yang sedang diolah, jadi bisa memuat catatan. */
export function ringkasGalat(e) { const m = String(e?.stack || '').split('\n').map((l) => (/^\s+at /.test(l) ? l.match(/([\w.-]+\.m?js):(\d+)/) : null)).find(Boolean); return [e?.name || 'Galat', e?.code, m ? `${m[1]}:${m[2]}` : null].filter(Boolean).join(' '); }
/** Pekerjaan yang hanya menunggu (belum sempat memanggil model) dicoba lagi tiap menit; di log cukup sekali sejam per sebab dan tempat. Selain itu selalu dicatat. */
const MENUNGGU = new Set(['tanpa-kunci', 'pemutus', 'rem']); const tercatat = new Map();
export function perluCatat(kelas, tempat, now = Date.now()) { if (!MENUNGGU.has(kelas)) return true; const k = `${kelas}:${tempat}`; if (now - (tercatat.get(k) ?? -Infinity) < 3600_000) return false; tercatat.set(k, now); return true; }
export const catat = (ev, f = {}) => { try { tulis(ev, f); } catch { /* log tidak boleh menjatuhkan pekerjaan */ } };
