// Putaran 19 (RANCANGAN 179, 19.4; ide 60): pencarian teks penuh SQLite FTS5 per akun pada Learning List (judul, deskripsi, bidang),
// Raw (teks), dan Polished (judul, teks). Huruf besar/kecil dan aksen diabaikan, awalan kata boleh. Indeks dibangun sekali saat pertama
// dipakai lalu dijaga pemicu (trigger) di basis data akun, jadi ikut cadangan. Tanpa model; hanya akun sendiri; Raw terhapus tidak ikut.
import { userDb } from './sync.js';
import { iso } from './rules.js';

export const CARI = Object.freeze({ ruang: ['topik', 'raw', 'polished'], batasAwal: 20, batasMaks: 50, kataMaks: 8, potonganMaks: 160, buka: '⟦', tutup: '⟧' });
const SKEMA = `
CREATE VIRTUAL TABLE IF NOT EXISTS cari_fts USING fts5(ruang UNINDEXED, ref UNINDEXED, judul, isi, bidang, waktu UNINDEXED, tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS cari_topik_ai AFTER INSERT ON topik BEGIN INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) VALUES ('topik', new.id, new.judul, COALESCE(new.deskripsi, ''), new.bidang, new.dibuat); END;
CREATE TRIGGER IF NOT EXISTS cari_topik_au AFTER UPDATE OF judul, deskripsi, bidang ON topik BEGIN
  DELETE FROM cari_fts WHERE ruang = 'topik' AND ref = old.id;
  INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) VALUES ('topik', new.id, new.judul, COALESCE(new.deskripsi, ''), new.bidang, new.dibuat); END;
CREATE TRIGGER IF NOT EXISTS cari_topik_ad AFTER DELETE ON topik BEGIN DELETE FROM cari_fts WHERE ruang = 'topik' AND ref = old.id; END;
CREATE TRIGGER IF NOT EXISTS cari_raw_ai AFTER INSERT ON raw WHEN new.dihapus IS NULL BEGIN INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) VALUES ('raw', new.id, '', new.teks, '', new.dibuat); END;
CREATE TRIGGER IF NOT EXISTS cari_raw_hapus AFTER UPDATE OF dihapus ON raw WHEN new.dihapus IS NOT NULL BEGIN DELETE FROM cari_fts WHERE ruang = 'raw' AND ref = old.id; END;
CREATE TRIGGER IF NOT EXISTS cari_raw_ad AFTER DELETE ON raw BEGIN DELETE FROM cari_fts WHERE ruang = 'raw' AND ref = old.id; END;
CREATE TRIGGER IF NOT EXISTS cari_pol_ai AFTER INSERT ON polished_node BEGIN INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) VALUES ('polished', new.id, new.judul, new.teks, '', new.diubah); END;
CREATE TRIGGER IF NOT EXISTS cari_pol_au AFTER UPDATE OF judul, teks ON polished_node BEGIN
  DELETE FROM cari_fts WHERE ruang = 'polished' AND ref = old.id;
  INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) VALUES ('polished', new.id, new.judul, new.teks, '', new.diubah); END;
CREATE TRIGGER IF NOT EXISTS cari_pol_ad AFTER DELETE ON polished_node BEGIN DELETE FROM cari_fts WHERE ruang = 'polished' AND ref = old.id; END;`;

const ISI_TOPIK = "INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) SELECT 'topik', id, judul, COALESCE(deskripsi, ''), bidang, dibuat FROM topik";
/** Bangun indeks sekali (bertanda meta cari_v1). @returns {boolean} true bila baru dibangun */
export function pastikanIndeks(db) {
  if (db.prepare("SELECT v FROM meta WHERE k = 'cari_v1'").get()) return false;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(SKEMA); db.exec('DELETE FROM cari_fts');
    db.exec(ISI_TOPIK);
    db.exec("INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) SELECT 'raw', id, '', teks, '', dibuat FROM raw WHERE dihapus IS NULL");
    db.exec("INSERT INTO cari_fts(ruang, ref, judul, isi, bidang, waktu) SELECT 'polished', id, judul, teks, '', diubah FROM polished_node");
    db.prepare("INSERT INTO meta(k, v) VALUES ('cari_v1', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(String(Date.now()));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return true;
}

/**
 * Jalankan `tulis` tanpa pemicu topik lalu susun ulang indeks topiknya sekali (#140). Pemicunya mencari baris lama satu per satu (±3 ms), jadi mengubah
 * ribuan topik sekaligus akan menahan server belasan detik. Dipanggil di dalam transaksi: gagal = pemicu dan indeks kembali seperti semula.
 */
export function tanpaPemicuTopik(db, tulis) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'cari_topik_au'").get()) return tulis();
  db.exec('DROP TRIGGER cari_topik_au'); tulis();
  db.exec("DELETE FROM cari_fts WHERE ruang = 'topik'"); db.exec(ISI_TOPIK); db.exec(SKEMA);
}

/** Kueri pengguna → ekspresi MATCH aman: tiap kata (huruf/angka) dikutip dan diberi awalan, digabung AND. null bila kosong. */
export function kueri(q) {
  const kata = String(q ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean).slice(0, CARI.kataMaks);
  return kata.length ? kata.map((k) => `"${k.replace(/"/g, '""')}"*`).join(' ') : null;
}
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const dec = (s) => { try { const o = JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8')); return o && Number.isInteger(o.o) && o.o >= 0 ? o : null; } catch { return null; } };
const pendek = (s) => { const a = [...String(s ?? '').replace(/\s+/g, ' ').trim()]; return a.length <= CARI.potonganMaks ? a.join('') : a.slice(0, CARI.potonganMaks - 1).join('') + '…'; };

function satuRuang(db, match, ruang, batas, offset) {
  const rows = db.prepare(`SELECT ruang, ref, judul, bidang, waktu, snippet(cari_fts, 3, ?, ?, '…', 16) AS potongan, highlight(cari_fts, 2, ?, ?) AS judul_sorot
    FROM cari_fts WHERE cari_fts MATCH ? AND ruang = ? AND NOT (ruang = 'polished' AND ref IN (SELECT id FROM polished_node WHERE ditahan IS NOT NULL))
    AND NOT (ruang = 'topik' AND ref IN (SELECT id FROM topik WHERE status = 'ditahan')) ORDER BY bm25(cari_fts, 0, 0, 5.0, 1.0, 2.0, 0) LIMIT ? OFFSET ?`).all(CARI.buka, CARI.tutup, CARI.buka, CARI.tutup, match, ruang, batas + 1, offset);
  const hasil = rows.slice(0, batas).map((r) => {
    let bidang = []; if (r.ruang === 'topik') { try { bidang = JSON.parse(r.bidang || '[]'); } catch { /* rusak */ } }
    return { id: r.ref, ruang: r.ruang, judul: r.judul ? r.judul : null, judul_sorot: r.judul ? r.judul_sorot : null, potongan: pendek(r.potongan || r.judul_sorot || ''), bidang, waktu: Number.isFinite(Number(r.waktu)) ? iso(Number(r.waktu)) : null };
  });
  return { hasil, ada_lagi: rows.length > batas };
}

/** GET /v1/cari?q=&ruang=topik|raw|polished|semua&batas=20&kursor= */
export function cari(uid, { q = '', ruang = 'semua', batas, kursor = '' } = {}) {
  const match = kueri(q); if (!match) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'q wajib berisi kata.', rinci: { q: 'kosong' } } };
  if (!['semua', ...CARI.ruang].includes(ruang)) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'ruang harus topik, raw, polished, atau semua.', rinci: {} } };
  let n = batas === undefined || batas === null || batas === '' ? CARI.batasAwal : Number(batas);
  if (!Number.isInteger(n) || n < 1) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'batas harus bilangan bulat positif.', rinci: {} } };
  n = Math.min(n, CARI.batasMaks);
  const db = userDb(uid); pastikanIndeks(db);
  if (ruang === 'semua') {                                                                 // halaman utama: dikelompokkan per ruang, tanpa kursor
    const kelompok = {}; for (const r of CARI.ruang) kelompok[r] = satuRuang(db, match, r, n, 0);
    return { status: 200, body: { q: String(q).slice(0, 200), kelompok } };
  }
  let o = 0; if (kursor) { const c = dec(kursor); if (!c) return { error: { http: 400, kode: 'permintaan_salah', pesan: 'Kursor tidak dikenali.', rinci: {} } }; o = c.o; }
  const r = satuRuang(db, match, ruang, n, o);
  return { status: 200, body: { q: String(q).slice(0, 200), ruang, hasil: r.hasil, ada_lagi: r.ada_lagi, kursor: r.ada_lagi ? enc({ o: o + n }) : null } };
}
