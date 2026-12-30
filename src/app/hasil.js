// #102 (23 Des): laporan atas hasil kerja AI dan akibatnya. Hasil yang dilaporkan DISISIHKAN, tidak dihapus (pola "suspend" Anki), dan bisa dikembalikan;
// laporannya menyimpan potret isi saat itu (pola Open WebUI) dan satu tanda dari daftar pendek (pola LibreChat). Semua di dalam transaksi pemanggil.
import { judulKey } from './rules.js';
import { hentikanUlang } from './ulang.js';
import { MASALAH } from './masalah.js';

export const JENIS_HASIL = Object.freeze(Object.keys(MASALAH));
export const masalahSah = (jenis, m) => Object.hasOwn(MASALAH, jenis) && Object.hasOwn(MASALAH[jenis], m);
const J = (t, d) => { try { return JSON.parse(t); } catch { return d; } };
const intiJudul = (t) => judulKey(String(t ?? '').replace(/^\s*pelajari\s+(tentang\s+)?/i, ''));
/** Topik yang dimaksud: id topik, atau `<id paket>:<nomor baris>` untuk topik yang datang lewat paket (dicocokkan dari judulnya). */
function topikDari(db, ref, judul) {
  const t = db.prepare('SELECT * FROM topik WHERE id = ?').get(ref); if (t || !judul) return t || null;
  const k = intiJudul(judul); return db.prepare("SELECT * FROM topik WHERE status IN ('antre', 'ditahan')").all().find((x) => intiJudul(x.judul) === k) || null;
}
const ambilSoal = (db, id) => db.prepare('SELECT * FROM soal WHERE id = ?').get(id) || null;
const ambilNode = (db, id) => db.prepare('SELECT * FROM polished_node WHERE id = ?').get(id) || null;

/** Judul topik usulan AI yang dilaporkan (termasuk yang belum sempat ditambahkan): tidak diusulkan lagi. */
export const topikTerlapor = (db) => db.prepare("SELECT hasil_id AS id, potret FROM laporan WHERE jenis = 'topik' AND dibatalkan IS NULL").all().map((l) => ({ id: l.id, judul: J(l.potret, null)?.judul })).filter((l) => l.judul);
/** Versi prompt yang mengusulkan topik berjudul ini; null bila topiknya bukan usulan AI (#135). */
export const versiUsulan = (db, judul) => { const k = intiJudul(judul); return db.prepare("SELECT judul, prompt_versi FROM hasil WHERE jenis = 'topik' AND prompt_versi IS NOT NULL").all().find((h) => intiJudul(h.judul) === k)?.prompt_versi ?? null; };
/** Isi hasil saat dilaporkan; null bila hasilnya tidak ditemukan sama sekali. */
export function potretHasil(db, jenis, ref, h) {
  if (jenis === 'soal') { const s = ambilSoal(db, ref); return s ? { pertanyaan: s.pertanyaan, pilihan: J(s.pilihan, null), tipe: s.tipe, bidang: s.bidang ?? null } : null; }
  if (jenis === 'topik') { const t = topikDari(db, ref, h?.judul); return t || h ? { judul: t?.judul ?? h.judul, alasan: h?.isi ?? null } : null; }
  if (jenis === 'polished' || jenis === 'hubungan') { const n = ambilNode(db, ref); return n ? { judul: n.judul, teks: n.teks, sumber: J(n.sumber, []) } : h ? { judul: h.judul, teks: h.isi } : null; }
  const v = db.prepare('SELECT nilai, catatan, rinci, hasil, kritik FROM nilai WHERE soal_id = ?').get(ref); if (v) return { nilai: v.nilai, catatan: v.catatan, ...Object.fromEntries(['rinci', 'hasil', 'kritik'].filter((k) => v[k]).map((k) => [k, v[k]])) };
  return h ? { judul: h.judul, isi: h.isi } : null;
}
/** Akibat sebuah laporan. `pancar(jenis, data)` = peristiwa ke perangkat; `bentuk` = pembentuk soal dan topik untuk perangkat. */
export function terapkanLaporan(db, { jenis, ref, h }, now, { pancar, bentuk }) {
  if (jenis === 'soal') {
    const s = ambilSoal(db, ref); if (!s) return; const u = db.prepare('SELECT aktif FROM ulang WHERE asal = ?').get(s.asal || s.id);
    for (const x of [s, u?.aktif && u.aktif !== s.id ? ambilSoal(db, u.aktif) : null]) if (x && x.status === 'antre') { db.prepare("UPDATE soal SET status = 'ditahan' WHERE id = ?").run(x.id); pancar('soal', bentuk.soal({ ...x, status: 'ditahan' })); }
    hentikanUlang(db, s, 'dilaporkan');
  } else if (jenis === 'topik') {
    const t = topikDari(db, ref, h?.judul); if (t && t.status === 'antre') { db.prepare("UPDATE topik SET status = 'ditahan' WHERE id = ?").run(t.id); pancar('topik', bentuk.topik({ ...t, status: 'ditahan' })); }
  } else if (jenis === 'polished' || jenis === 'hubungan') {
    const n = ambilNode(db, ref); if (!n) return;
    db.prepare('UPDATE polished_node SET ditahan = ? WHERE id = ?').run(now, n.id);   // keluar dari graf, pencarian, dan bahan; pekerja menyusun ulang dari Raw-nya
    if (jenis === 'hubungan') { const a = J(n.sumber, []).map(String).sort(); const ins = db.prepare('INSERT OR IGNORE INTO raw_pisah(a, b, dibuat) VALUES (?, ?, ?)'); for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) ins.run(a[i], a[j], now); }
  } else if (jenis === 'nilai') { db.prepare('DELETE FROM nilai WHERE soal_id = ?').run(ref); }   // dinilai ulang oleh pekerja; laporan kedua untuk hasil yang sama ditolak, jadi hanya sekali
}
/** @returns {string|null} kode penolakan, atau null bila keadaannya kembali seperti sebelum dilaporkan */
export function batalkanLaporan(db, { jenis, ref, h, potret }, now, { pancar, bentuk }) {
  if (jenis === 'soal') {
    const s = ambilSoal(db, ref); if (!s) return 'tidak_ditemukan'; const u = db.prepare('SELECT * FROM ulang WHERE asal = ?').get(s.asal || s.id);
    if (s.status === 'ditahan') { db.prepare("UPDATE soal SET status = 'antre' WHERE id = ?").run(s.id); pancar('soal', { ...bentuk.soal({ ...s, status: 'antre' }), hidup_lagi: true }); }
    if (u?.berhenti === 'dilaporkan') hentikanUlang(db, s, null);
  } else if (jenis === 'topik') {
    const t = topikDari(db, ref, h?.judul); if (t && t.status === 'ditahan' && !t.dihapus) { db.prepare("UPDATE topik SET status = 'antre' WHERE id = ?").run(t.id); pancar('topik', bentuk.topik({ ...t, status: 'antre' })); }
  } else if (jenis === 'polished' || jenis === 'hubungan') {
    const n = ambilNode(db, ref); if (!n) return 'sudah_diganti';
    db.prepare('UPDATE polished_node SET ditahan = NULL WHERE id = ?').run(n.id);
    if (jenis === 'hubungan') { const a = J(n.sumber, []).map(String); const del = db.prepare('DELETE FROM raw_pisah WHERE a = ? AND b = ?'); for (const x of a) for (const y of a) del.run(x, y); }
  } else if (jenis === 'nilai') {
    if (db.prepare('SELECT 1 FROM nilai WHERE soal_id = ?').get(ref)) return 'sudah_diganti';
    if (Number.isFinite(potret?.nilai)) db.prepare("INSERT INTO nilai(soal_id, nilai, catatan, rinci, hasil, kritik, status, dibuat) VALUES (?, ?, ?, ?, ?, ?, 'ok', ?)").run(ref, potret.nilai, potret.catatan ?? null, potret.rinci ?? null, potret.hasil ?? null, potret.kritik ?? null, now);
  }
  return null;
}
