// Daftar putih akun aplikasi: nomor -> {uid, akun_id}. Berkas data/state/app-akun.json (izin 600, di luar git).
// Hanya nomor di sini yang pernah dikirimi OTP. uid TIDAK pernah dikirim ke klien; klien hanya melihat akun_id acak.
// #51 (23 Des): akun dicabut = DITANDAI, bukan dihapus (akun_id dan data tetap, bisa dipulihkan); berkas yang rusak tidak lagi dibaca sebagai
// "tidak ada akun" (audit O7): dipakai salinan baik terakhir dan penulisan ditolak sampai berkasnya dibetulkan.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWrite } from '../bersama/fsx.js';
import { normNomor, uidSah, wibDay } from './rules.js';

export const AKUN = Object.freeze({ maks: 20, perHari: 5, namaMaks: 40 });
export const accountsFile = () => path.resolve(process.env.APP_ACCOUNTS_FILE || path.join(process.env.STATE_DIR || 'data/state', 'app-akun.json'));
const salinanBaik = (f) => f.replace(/\.json$/, '') + '.baik.json';
let cache = null, cacheKunci = null, cacheFile = null, rusak = false;

/** @returns {object[]|null} null = isi berkas tidak sah */
function urai(teks) { try { const j = JSON.parse(teks); return j && Array.isArray(j.akun) && j.akun.every((a) => a && typeof a === 'object' && typeof a.nomor === 'string' && typeof a.akun_id === 'string') ? j.akun : null; } catch { return null; } }
function load() {
  const f = accountsFile(); let k = '-';
  try { const s = fs.statSync(f); k = `${s.mtimeMs}|${s.size}|${s.ino}`; } catch { /* belum ada */ }
  if (cache && cacheFile === f && k === cacheKunci) return cache;
  let teks = null; try { teks = fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') teks = ''; }
  const akun = teks === null ? [] : urai(teks);
  if (akun) { rusak = false; cache = { v: 1, akun }; }
  else {
    rusak = true;                                                                  // jangan mengeluarkan semua orang karena satu berkas terpotong
    if (!cache || cacheFile !== f) { let baik = null; try { baik = urai(fs.readFileSync(salinanBaik(f), 'utf8')); } catch { /* tidak ada salinan */ } cache = { v: 1, akun: baik || [] }; }
  }
  cacheKunci = k; cacheFile = f; return cache;
}
function simpan(akun) {
  load(); if (rusak) throw new Error('Berkas daftar akun rusak; pulihkan dulu, tidak ditulis');
  const f = accountsFile(); const isi = JSON.stringify({ v: 1, akun }, null, 1);
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  for (const x of [f, salinanBaik(f)]) { atomicWrite(x, isi); try { fs.chmodSync(x, 0o600); } catch { /* opsional */ } }
  cache = null;
}
/** Berkas daftar sedang tidak terbaca (dipakai log dan jalur kelola). */
export const daftarRusak = () => { load(); return rusak; };

const punyaNomor = (a, n) => a.nomor === n || (Array.isArray(a.alias) && a.alias.includes(n));
const aktif = (a) => !a.dicabut;
export const byNomor = (nomor) => { const n = normNomor(nomor); return n ? load().akun.find((a) => aktif(a) && punyaNomor(a, n)) || null : null; };
export const byAkunId = (id) => load().akun.find((a) => aktif(a) && a.akun_id === id) || null;
/** Akun aktif saja: yang dicabut tidak dikerjakan AI dan tidak bisa masuk. */
export const listAccounts = () => load().akun.filter(aktif).map((a) => ({ ...a }));
export const semuaAkun = () => load().akun.map((a) => ({ ...a }));

/** Tambah atau perbarui satu akun (dipakai skrip pemilik, bukan API). */
export function upsertAccount({ nomor, uid }) {
  const n = normNomor(nomor); if (!n) throw new Error('Nomor tidak valid');
  if (!uidSah(uid)) throw new Error('uid tidak valid');
  const akun = load().akun.map((a) => ({ ...a }));
  const i = akun.findIndex((a) => a.nomor === n);
  if (akun.some((a, k) => a.uid === uid && k !== i)) throw new Error('uid sudah terdaftar dengan nomor lain');
  const row = i >= 0 ? { ...akun[i], uid } : { nomor: n, uid, akun_id: crypto.randomBytes(12).toString('hex'), ditambah: new Date().toISOString() };
  if (i >= 0) { delete row.dicabut; akun[i] = row; } else akun.push(row);
  simpan(akun); return { ...row };
}
export function removeAccount(nomor) {
  const n = normNomor(nomor); const lama = load().akun; const akun = lama.filter((a) => a.nomor !== n);
  if (akun.length === lama.length) return false;
  simpan(akun); return true;
}

// ---------- #51/#97: aturan pengelolaan (dijaga di sini, bukan di pemanggil) ----------
const TOLAK = (kode, pesan) => ({ ok: false, kode, pesan });
const cari = (akun, n) => akun.findIndex((a) => punyaNomor(a, n));
export const sisaHariIni = (now = Date.now()) => { const h = wibDay(now); return Math.max(0, AKUN.perHari - load().akun.filter((a) => a.ditambah && wibDay(Date.parse(a.ditambah)) === h).length); };
const penjaga = () => (daftarRusak() ? TOLAK('daftar_rusak', 'Berkas daftar akun rusak dan sedang memakai salinan terakhir. Betulkan dulu sebelum mengubah.') : null);

export function tambahAkun({ nomor, uid, nama = null }, now = Date.now()) {
  const n = normNomor(nomor); if (!n) return TOLAK('nomor_tidak_sah', 'Nomor tidak sah.');
  if (!uidSah(uid)) return TOLAK('orang_tidak_dikenal', 'Orangnya belum dikenal Cecilia.');
  const g = penjaga(); if (g) return g;
  const akun = semuaAkun(); const i = cari(akun, n);
  if (i >= 0) return akun[i].dicabut ? TOLAK('dicabut', 'Nomor ini pernah terdaftar dan sedang dicabut. Pulihkan saja; datanya masih ada.') : TOLAK('sudah_ada', 'Nomor ini sudah terdaftar.');
  if (akun.some((a) => a.uid === uid)) return TOLAK('orang_sudah_terdaftar', 'Orang ini sudah terdaftar dengan nomor lain. Tautkan nomor barunya.');
  if (akun.filter(aktif).length >= AKUN.maks) return TOLAK('penuh', `Sudah ${AKUN.maks} akun aktif.`);
  if (sisaHariIni(now) <= 0) return TOLAK('batas_harian', `Paling banyak ${AKUN.perHari} akun baru per hari.`);
  const nm = String(nama ?? '').replace(/\s+/g, ' ').trim().slice(0, AKUN.namaMaks) || null;
  const row = { nomor: n, uid, akun_id: crypto.randomBytes(12).toString('hex'), ditambah: new Date(now).toISOString(), ...(nm ? { nama: nm } : {}) };
  simpan([...akun, row]); return { ok: true, akun: row };
}
/** Isi nama akun yang masih kosong; nama yang sudah ada tidak ditimpa. */
export function namaiAkun(nomor, nama) { if (penjaga()) return false; const akun = semuaAkun(), i = cari(akun, normNomor(nomor)), nm = String(nama ?? '').replace(/\s+/g, ' ').trim().slice(0, AKUN.namaMaks); if (i < 0 || akun[i].nama || !nm) return false; akun[i].nama = nm; simpan(akun); return true; }
export function cabutAkun(nomor, now = Date.now()) {
  const g = penjaga(); if (g) return g; const akun = semuaAkun(); const i = cari(akun, normNomor(nomor));
  if (i < 0) return TOLAK('tidak_ditemukan', 'Nomor ini tidak terdaftar.');
  if (akun[i].dicabut) return TOLAK('sudah_dicabut', 'Akses nomor ini sudah dicabut.');
  akun[i].dicabut = new Date(now).toISOString(); simpan(akun); return { ok: true, akun: akun[i] };
}
export function pulihkanAkun(nomor) {
  const g = penjaga(); if (g) return g; const akun = semuaAkun(); const i = cari(akun, normNomor(nomor));
  if (i < 0) return TOLAK('tidak_ditemukan', 'Nomor ini tidak terdaftar.');
  if (!akun[i].dicabut) return TOLAK('masih_aktif', 'Akses nomor ini masih aktif.');
  if (akun.filter(aktif).length >= AKUN.maks) return TOLAK('penuh', `Sudah ${AKUN.maks} akun aktif.`);
  delete akun[i].dicabut; simpan(akun); return { ok: true, akun: akun[i] };
}
/** Ganti nomor: nomor baru menjadi nomor utama, nomor lama menjadi alias; akun_id dan data tetap. */
export function tautkanNomor(lama, baru) {
  const a = normNomor(lama), b = normNomor(baru); if (!a || !b || a === b) return TOLAK('nomor_tidak_sah', 'Dua nomor yang berbeda dan sah dibutuhkan.');
  const g = penjaga(); if (g) return g; const akun = semuaAkun(); const i = cari(akun, a);
  if (i < 0) return TOLAK('tidak_ditemukan', 'Nomor lama tidak terdaftar.');
  const j = cari(akun, b); if (j >= 0 && j !== i) return TOLAK('nomor_dipakai', 'Nomor baru sudah dipakai akun lain.');
  const alias = [...new Set([...(akun[i].alias || []), akun[i].nomor])].filter((x) => x !== b);
  akun[i] = { ...akun[i], nomor: b, alias }; simpan(akun); return { ok: true, akun: akun[i] };
}
