// Penelusuran istilah di SELURUH catatan satu akun (#103): bahan pemeriksa Learning List. Dulu hanya 12 catatan terbaru yang terlihat, jadi istilah yang sudah
// didefinisikan di catatan lama tetap diusulkan sebagai "belum ada definisinya". Memakai indeks pencarian yang sudah ada (cari.js, FTS5); hanya baca.
import { pastikanIndeks, kueri } from '../cari.js';
import { kalimat, kataIsi, bentukDasar } from './pagar.js';
import { bahanSah } from '../sync.js';

const DEFINISI = /\b(adalah|ialah|yaitu|yakni|merupakan|artinya|berarti|disebut|didefinisikan|dimaksud|maksudnya)\b/i;
/** Kalimat yang menyebut istilah (beserta kalimat sesudahnya), yang berciri definisi didahulukan. Murni. */
export function kutipanDari(teks, istilah, { kar = 400 } = {}) {
  const w = kataIsi(istilah).map(bentukDasar); const cocok = (k) => { const s = new Set(kataIsi(k).flatMap((x) => [...bentukDasar(x)])); return w.length ? w.every((d) => [...d].some((x) => s.has(x))) : k.toLowerCase().includes(istilah.toLowerCase()); };
  const K = kalimat(teks); return K.map((k, i) => (cocok(k) ? { t: `${k}${K[i + 1] ? ` ${K[i + 1]}` : ''}`.slice(0, kar), d: DEFINISI.test(k) } : null)).filter(Boolean).sort((a, b) => Number(b.d) - Number(a.d));
}
export function kutipanIstilah(db, istilah, { maks = 6 } = {}) {
  pastikanIndeks(db); const q = kueri(istilah); if (!q) return [];
  const baris = db.prepare(`SELECT f.isi FROM cari_fts f LEFT JOIN raw r ON f.ruang = 'raw' AND r.id = f.ref LEFT JOIN polished_node p ON f.ruang = 'polished' AND p.id = f.ref WHERE cari_fts MATCH ? AND ((p.id IS NOT NULL AND p.ditahan IS NULL AND p.perlu_susun IS NULL) OR (r.id IS NOT NULL AND ${bahanSah('r')})) ORDER BY bm25(cari_fts) LIMIT 40`).all(q);
  const sudah = new Set(); return baris.flatMap((x) => kutipanDari(x.isi, istilah)).sort((a, b) => Number(b.d) - Number(a.d)).map((x) => x.t).filter((t) => (sudah.has(t) ? false : sudah.add(t))).slice(0, maks);
}
