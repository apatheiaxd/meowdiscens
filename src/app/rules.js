// Aturan bersama HP dan server (kontrak v0.2 bagian A1b; server yang berwenang). Murni, tanpa I/O.
export const LIMITS = Object.freeze({ bodyBytes: 256 * 1024, textChars: 20000, items: 50, minWords: 10,
  jumlahTampil: [1, 50], fokusBidang: 20, bidangChars: 60, judulChars: 200, futureSkewMs: 5 * 60_000, alasanLapor: 500, bodyMasuk: 4 * 1024 });
export const ZONA = 'Asia/Jakarta';
const WIB_MS = 7 * 3600_000;

/** Hitung kata: whitespace Unicode setelah trim; hanya token yang memuat huruf atau angka. */
export function countWords(s) {
  const t = String(s ?? '').trim(); if (!t) return 0;
  return t.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
/** Normalkan teks: NFC, akhir baris \n. null bila memuat kontrol terlarang (selain \n dan \t). */
export function cleanText(s) {
  if (typeof s !== 'string') return null;
  const t = s.normalize('NFC').replace(/\r\n?/g, '\n');
  if (/[\u0000-\u0008\u000B-\u001F\u007F]/.test(t)) return null;
  return t;
}
/** Panjang dalam titik kode Unicode. */
export const codePoints = (s) => [...s].length;

/** Nomor: buang +, spasi, tanda hubung, titik, kurung; awalan 0 -> 62. null bila tak masuk akal. */
export function normNomor(s) {
  let n = String(s ?? '').replace(/[\s+\-().]/g, '');
  if (/^0\d/.test(n)) n = '62' + n.slice(1);
  return /^\d{8,15}$/.test(n) ? n : null;
}
/** Pola id orang (uid Cecilia) di SATU tempat: saat #100 mengganti id, cukup diubah di sini. */
export const uidSah = (s) => /^u\d{3,}$/.test(String(s));
export const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);

/** Waktu dari HP: ISO 8601 sah; dijepit ke waktu server bila > 5 menit di masa depan. @returns {number|null} ms */
export function clampTime(iso, now = Date.now()) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(iso)) return null;
  const t = Date.parse(iso); if (!Number.isFinite(t)) return null;
  return t > now + LIMITS.futureSkewMs ? now : t;
}
/** Hari (YYYY-MM-DD) menurut WIB. */
export const wibDay = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
/** Awal hari WIB (00.00) yang memuat `ms`, ditambah sejumlah hari. */
export const awalHariWib = (ms, tambah = 0) => Math.floor((ms + WIB_MS) / 86400_000 + tambah) * 86400_000 - WIB_MS;
export const iso = (ms) => new Date(ms).toISOString();
/** Kunci judul untuk penggabungan topik: abaikan huruf besar/kecil dan spasi ganda. */
/** Nama bidang kanonik (bank soal): huruf kecil, spasi rapi, tanpa aksen. */
export const normBidang = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
export const judulKey = (s) => String(s).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Bandingkan versi "a.b.c": -1/0/1. */
export function cmpVersion(a, b) {
  const p = (v) => String(v).split('.').map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
