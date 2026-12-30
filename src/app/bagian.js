// Semua catatan satu akun yang boleh diuji, dipotong menjadi bagian yang muat sekali baca: dipakai sapuan Learning List dan pembuat soal, supaya keduanya membaca potongan yang sama.
import crypto from 'node:crypto';
import { bahanSah } from './sync.js';
import { pecah, rapi } from './ai/bahan.js';
import { layakSoal } from './ai/pagar.js';
import { ADIK } from './ai/kerja.js';

export const sidikBagian = (judul, teks) => crypto.createHash('sha256').update(`${judul}\n${teks}`).digest('hex').slice(0, 24);
export const jumlahKata = (t) => (String(t).match(/[\p{L}\p{N}]+/gu) || []).length;
export const kunciBagian = (x) => `${x.ref}#${x.bagian}`;

/** Raw terbaru dulu, lalu Polished terbaru. Tulisan beberapa kata dilewati; catatan panjang dipecah, tidak dipotong. Judulnya topik atau pertanyaan yang dijawab. */
export function semuaBagian(db) {
  const raw = db.prepare(`SELECT w.id, w.teks, COALESCE(t.judul, s.pertanyaan, w.tanya) AS judul FROM raw w LEFT JOIN topik t ON t.id = w.topik_id LEFT JOIN soal s ON s.id = w.soal_id WHERE ${bahanSah('w')} ORDER BY w.diterima DESC, w.id`).all();
  const pol = db.prepare('SELECT id, teks, judul FROM polished_node WHERE ditahan IS NULL AND perlu_susun IS NULL ORDER BY diubah DESC, id').all(); const out = [];
  for (const [ruang, a] of [['raw', raw], ['polished', pol]]) for (const c of a) if (layakSoal(c.teks)) pecah(rapi(c.teks), ADIK.bagianHuruf).forEach((teks, bagian) => { const judul = c.judul || ''; out.push({ ruang, ref: c.id, bagian, judul, teks, kata: jumlahKata(teks), sidik: sidikBagian(judul, teks) }); });
  return out;
}
/** Catatan yang memuat hal yang sama: Raw beserta catatan rapi yang disusun darinya, dan sebaliknya. */
export function kerabat(db, ref) {
  const ids = new Set([ref]); const J = (t) => { try { return JSON.parse(t).map(String); } catch { return []; } };
  const n = db.prepare('SELECT sumber FROM polished_node WHERE id = ?').get(ref); if (n) for (const x of J(n.sumber)) ids.add(x);
  for (const p of db.prepare('SELECT id, sumber FROM polished_node WHERE sumber LIKE ?').all(`%"${ref}"%`)) { ids.add(p.id); for (const x of J(p.sumber)) ids.add(x); }
  return ids;
}
