// #53: kalimat penyemangat harian = data (afirmasi.json), tanpa model dan tanpa pengiriman ke pihak luar. Pilihannya dihitung dari (akun, hari), jadi
// sama di semua perangkat, dan aplikasi HP bisa menjadwalkan 14 hari ke depan tanpa internet. Hanya kalimat `terbit: true` yang dipakai.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { userDb } from './sync.js';
import { awalHariWib, wibDay } from './rules.js';

const FILE = () => process.env.APP_AFIRMASI_FILE || fileURLToPath(new URL('./afirmasi.json', import.meta.url));
export const AFIRMASI = Object.freeze({ hariMaks: 14, sembunyiMaks: 200, angkaTiap: 5 });
export const semuaKalimat = () => { try { const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')); const sah = (a) => (Array.isArray(a) ? a : []).filter((x) => x && typeof x.id === 'string' && typeof x.teks === 'string' && x.teks.trim()); return { kalimat: sah(j.kalimat), angka: sah(j.angka) }; } catch { return { kalimat: [], angka: [] }; } };
const sidik = (...a) => crypto.createHash('sha256').update(a.join('|')).digest('hex');
/** Kalimat untuk satu hari. Urutan tetap per akun dan diputar, jadi tidak berulang sebelum semuanya terpakai. Murni. */
export function pilih(akunId, noHari, { kalimat, angka }, hitung = {}) {
  if (noHari % AFIRMASI.angkaTiap === 0) {
    const a = angka.filter((x) => Number(hitung[x.jenis]) > 0); if (a.length) { const x = a[parseInt(sidik(akunId, noHari).slice(0, 8), 16) % a.length]; return { id: x.id, teks: x.teks.replace('{n}', String(hitung[x.jenis])) }; }
  }
  if (!kalimat.length) return null;
  const urut = [...kalimat].sort((p, q) => (sidik(akunId, p.id) < sidik(akunId, q.id) ? -1 : 1)); return { id: urut[noHari % urut.length].id, teks: urut[noHari % urut.length].teks };
}
/** Kemajuan 7 hari terakhir (hanya hitungan). */
export function kemajuan(uid, now = Date.now()) {
  const db = userDb(uid); const dari = now - 7 * 86400_000;
  return { topik: db.prepare("SELECT COUNT(*) AS n FROM topik WHERE status = 'selesai' AND selesai >= ?").get(dari).n, catatan: db.prepare("SELECT COUNT(*) AS n FROM raw WHERE dihapus IS NULL AND jenis = 'hasil_belajar' AND diterima >= ?").get(dari).n };
}
/** GET /v1/afirmasi?hari=1..14&sembunyi=id,id → {harian:[{hari, id, teks}]}; kosong selama belum ada yang diterbitkan. */
export function afirmasi(uid, akunId, { hari = 1, sembunyi = '' } = {}, now = Date.now()) {
  const n = hari === undefined || hari === null || hari === '' ? 1 : Number(hari);
  if (!Number.isInteger(n) || n < 1 || n > AFIRMASI.hariMaks) return { error: { http: 422, kode: 'validasi_gagal', pesan: `hari harus 1 sampai ${AFIRMASI.hariMaks}.`, rinci: {} } };
  const buang = new Set(String(sembunyi || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, AFIRMASI.sembunyiMaks));
  const s = semuaKalimat(); const boleh = (x) => x.terbit === true && !buang.has(x.id); const isi = { kalimat: s.kalimat.filter(boleh), angka: s.angka.filter(boleh) };
  const hitung = isi.angka.length ? kemajuan(uid, now) : {}; const no0 = Math.round((awalHariWib(now) - awalHariWib(0)) / 86400_000); const out = [];
  for (let i = 0; i < n; i++) { const x = pilih(akunId, no0 + i, isi, i === 0 ? hitung : {}); if (x) out.push({ hari: wibDay(awalHariWib(now, i)), ...x }); }   // angka kemajuan hanya untuk hari ini; hari depan belum diketahui
  return { status: 200, body: { harian: out } };
}
