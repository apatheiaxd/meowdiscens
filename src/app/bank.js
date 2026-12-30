// Pembantu bank soal: bidang tiap Raw untuk Visual, pengacak pilihan kuis, dan hitungan soal. Pembuat soalnya di soal.js.
import crypto from 'node:crypto';
import { RAW_JENIS, HURUF, userDb } from './sync.js';
import { normBidang } from './rules.js';

const bidangTopik = (json) => { try { const a = JSON.parse(json || '[]'); return Array.isArray(a) && a.length ? normBidang(a[0]) || null : null; } catch { return null; } };
/** Bidang tiap Raw: bidang pertama topiknya; jawaban = bidang soalnya; selain itu `umum`. */
export function petaBidangRaw(db) {
  const out = new Map();
  for (const r of db.prepare(`SELECT r.id, t.bidang AS tb, s.bidang AS sb FROM raw r LEFT JOIN topik t ON t.id = r.topik_id LEFT JOIN soal s ON s.id = r.soal_id
    WHERE r.dihapus IS NULL AND r.jenis IN (${RAW_JENIS.map(() => '?').join(',')})`).all(...RAW_JENIS)) out.set(r.id, (r.tb && bidangTopik(r.tb)) || (r.sb && normBidang(r.sb)) || 'umum');
  return out;
}
/** Pilihan kuis diacak OLEH KODE (model cenderung menaruh kunci di A/B). @returns {{pilihan:Record<string,string>, kunci:string}} */
export function acakPilihan(benar, pengecoh, rnd = (n) => crypto.randomInt(n)) {
  const a = [{ t: String(benar), k: true }, ...pengecoh.slice(0, 3).map((t) => ({ t: String(t), k: false }))];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  const pilihan = {}; let kunci = null; a.forEach((x, i) => { pilihan[HURUF[i]] = x.t; if (x.k) kunci = HURUF[i]; });
  return { pilihan, kunci };
}
/** GET /v1/bank: angka saja, tanpa isi soal. Isian pembagian lama tetap ada tetapi kosong, karena aplikasi HP yang terpasang masih membacanya. */
export function ringkasBank(uid) {
  const db = userDb(uid); const hitung = (st) => Object.fromEntries(['kuis', 'essay'].map((t) => [t, db.prepare('SELECT COUNT(*) AS n FROM soal WHERE status = ? AND tipe = ?').get(st, t).n]));
  return { status: 200, body: { ref: {}, total_kata: 0, rasio: [], kombinasi: [], panggilan_hari_ini: 0, alias_usulan: [], aktif: hitung('antre'), histori: hitung('dijawab'), ditahan: hitung('ditahan') } };
}
