// Ruang data aplikasi per pengguna: data/users/<uid>/app/app.db (SQLite). Hanya subfolder app/ yang disentuh layanan ini.
// Kontrak v0.2: kirim (FIFO, idempoten per id) dan tarik (keadaan penuh dari tabel koleksi, lalu peristiwa berurutan).
// Server tidak menghitung antrean untuk HP; ia menjamin kunci_acak, urutan soal, penyebaran pengaturan, dan
// penyelesaian topik tepat sekali.
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb, snapshot, tx } from './db.js';
import { LIMITS, countWords, cleanText, codePoints, isUuid, uidSah, clampTime, wibDay, iso, judulKey, normBidang } from './rules.js';
import { siapkanUlang, catatUlang, nilaiEsai, NILAI, ULANG } from './ulang.js';
import { ringkasGalat } from './ai/catat.js';
import { namaTambahan } from './jenis-soal.js';
import { MASALAH } from './masalah.js';
import { JENIS_HASIL, masalahSah, potretHasil, terapkanLaporan, batalkanLaporan, versiUsulan } from './hasil.js';
import { ALASAN_HAPUS } from './masalah.js';
import { SKEMA_BIDANG, namaTampil, pilahBidang, artiDariJawaban, daftarArsip, daftarArti, tulisArti, gantiNama, hapusBidang, pulihkanBidang, BIDANG } from './bidang.js';

export const RULES = Object.freeze({ soalWindow: 20, inboxMax: 50, inboxPaketMaks: 50, hasilMaks: 300, buangRawMs: 30 * 86400_000, gagalMaks: 5, keepMs: 90 * 86400_000, tarikDefault: 100, tarikMax: 500 });
export const PENGATURAN_AWAL = Object.freeze({ jumlah_tampil: 5, mode_fokus: false, fokus_bidang: [], izin_rangkuman: false, izin_developer: false });   // kedua izin mati sampai pemakai menyalakannya sendiri
/** Jenis soal lama. Tidak dibuat dan tidak dikirim ke perangkat lagi; jenis yang berlaku ada di jenis-soal.js. */
export const JENIS_ASSESSMENT = Object.freeze(['recall', 'pemahaman_konsep', 'penalaran_logis', 'penalaran_numerik', 'soal_matematis',
  'interpretasi_data', 'penerapan', 'studi_kasus', 'analisis', 'sintesis']);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kirim(id TEXT PRIMARY KEY, hasil TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS kirim_at ON kirim(at);
CREATE TABLE IF NOT EXISTS raw(id TEXT PRIMARY KEY, jenis TEXT NOT NULL, hari TEXT NOT NULL, dibuat INTEGER NOT NULL, diterima INTEGER NOT NULL,
  teks TEXT NOT NULL, topik_id TEXT, soal_id TEXT, perangkat TEXT, dihapus INTEGER);
CREATE INDEX IF NOT EXISTS raw_hari ON raw(hari);
CREATE TABLE IF NOT EXISTS topik(id TEXT PRIMARY KEY, judul TEXT NOT NULL, kunci TEXT NOT NULL UNIQUE, bidang TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'antre', dibuat INTEGER NOT NULL, kunci_acak REAL NOT NULL, selesai INTEGER, sumber TEXT NOT NULL DEFAULT 'pengguna');
CREATE TABLE IF NOT EXISTS soal(id TEXT PRIMARY KEY, jenis_assessment TEXT NOT NULL, pertanyaan TEXT NOT NULL, dibuat INTEGER NOT NULL,
  urutan INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'antre', jawaban_id TEXT);
CREATE INDEX IF NOT EXISTS soal_antre ON soal(jenis_assessment, status, urutan);
CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY, waktu INTEGER NOT NULL, judul TEXT NOT NULL, isi TEXT NOT NULL, dibaca INTEGER);
CREATE TABLE IF NOT EXISTS pengaturan(k TEXT PRIMARY KEY, v TEXT NOT NULL, dibuat INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS penghitung(bidang TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS peristiwa(seq INTEGER PRIMARY KEY AUTOINCREMENT, jenis TEXT NOT NULL, data TEXT NOT NULL, waktu INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS polished(raw_id TEXT PRIMARY KEY, teks TEXT NOT NULL, status TEXT NOT NULL, alasan TEXT, dibuat INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS jejak(item_id TEXT PRIMARY KEY, jenis TEXT NOT NULL, sumber TEXT NOT NULL, kunci TEXT, dibuat INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS nilai(soal_id TEXT PRIMARY KEY, nilai INTEGER, catatan TEXT, status TEXT NOT NULL, dibuat INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS nilai_hasil(raw_id TEXT PRIMARY KEY, data TEXT, status TEXT NOT NULL, dibuat INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS polished_node(id TEXT PRIMARY KEY, judul TEXT NOT NULL, teks TEXT NOT NULL, sumber TEXT NOT NULL, dibuat INTEGER NOT NULL, diubah INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kuis_sesi(id TEXT PRIMARY KEY, mulai INTEGER NOT NULL, selesai INTEGER NOT NULL, pengaturan TEXT NOT NULL, ditampilkan INTEGER NOT NULL,
  dijawab INTEGER NOT NULL, benar INTEGER NOT NULL, salah INTEGER NOT NULL, habis INTEGER NOT NULL, tidak_sah INTEGER NOT NULL, total_ms INTEGER NOT NULL,
  rata_jawab_ms INTEGER, diterima INTEGER NOT NULL, perangkat TEXT);
CREATE INDEX IF NOT EXISTS kuis_sesi_mulai ON kuis_sesi(mulai);
CREATE TABLE IF NOT EXISTS kuis_jawab(sesi_id TEXT NOT NULL, no INTEGER NOT NULL, soal_id TEXT NOT NULL, tampil INTEGER, pilihan_muncul INTEGER, jawab_pada INTEGER,
  pilihan TEXT, status TEXT NOT NULL, benar INTEGER, durasi_ms INTEGER, PRIMARY KEY(sesi_id, no));
CREATE INDEX IF NOT EXISTS kuis_jawab_soal ON kuis_jawab(soal_id);
CREATE TABLE IF NOT EXISTS manual_ll(id TEXT PRIMARY KEY, dibuat INTEGER NOT NULL, teks TEXT, status TEXT NOT NULL, proses TEXT, hasil TEXT, alasan TEXT,
  diubah INTEGER NOT NULL, ukuran INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ai_kerja(kunci TEXT PRIMARY KEY, tugas TEXT NOT NULL, gagal INTEGER NOT NULL DEFAULT 0, tunda INTEGER NOT NULL DEFAULT 0, lanjut INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'menunggu', alasan TEXT, versi TEXT, diubah INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS polished_versi(node_id TEXT NOT NULL, no INTEGER NOT NULL, judul TEXT NOT NULL, teks TEXT NOT NULL, sumber TEXT NOT NULL, sebab TEXT, waktu INTEGER NOT NULL, PRIMARY KEY(node_id, no));
CREATE TABLE IF NOT EXISTS ai_asal(id TEXT PRIMARY KEY, tugas TEXT NOT NULL, versi TEXT, model TEXT, bukti TEXT, dibuat INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ai_contoh(no INTEGER PRIMARY KEY AUTOINCREMENT, tugas TEXT NOT NULL, alasan TEXT NOT NULL, data TEXT NOT NULL, waktu INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS hasil(id TEXT PRIMARY KEY, jenis TEXT NOT NULL, ref TEXT NOT NULL, judul TEXT NOT NULL, isi TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'baru', prompt_versi TEXT, model TEXT,
  dibuat INTEGER NOT NULL, diubah INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS hasil_ref ON hasil(jenis, ref);
CREATE TABLE IF NOT EXISTS laporan(jenis TEXT NOT NULL, hasil_id TEXT NOT NULL, masalah TEXT, alasan TEXT, potret TEXT, prompt_versi TEXT, model TEXT, dibuat INTEGER NOT NULL, ditinjau INTEGER, dibatalkan INTEGER,
  PRIMARY KEY(jenis, hasil_id));
CREATE TABLE IF NOT EXISTS raw_pisah(a TEXT NOT NULL, b TEXT NOT NULL, dibuat INTEGER NOT NULL, PRIMARY KEY(a, b));`;   // putaran 16 (173 I.5): nilai_hasil; putaran 19 (179): polished_node juga di sini, kuis, Input Manual

const usersDir = () => path.resolve(process.env.USERS_DIR || 'data/users');
export const userDbFile = (uid) => path.join(usersDir(), uid, 'app', 'app.db');
const open = new Map();
const dihapus = new Set();   // orang yang datanya baru saja dihapus: pekerjaan latar yang masih memegang uid-nya tidak boleh membuat basis datanya lagi
export function userDb(uid) {
  if (!uidSah(uid)) throw new Error('uid tidak valid');
  if (dihapus.has(uid)) throw new Error('akun sudah dihapus');
  const f = userDbFile(uid); let e = open.get(f);
  if (!e) {
    e = openDb(f, SCHEMA);
    const cols = new Set(e.prepare('PRAGMA table_info(topik)').all().map((c) => c.name));   // metadata topik untuk antrean (25 Nov)
    if (!cols.has('kategori')) e.exec('ALTER TABLE topik ADD COLUMN kategori TEXT');
    if (!cols.has('jenis')) e.exec('ALTER TABLE topik ADD COLUMN jenis TEXT');
    if (!cols.has('deskripsi')) e.exec('ALTER TABLE topik ADD COLUMN deskripsi TEXT');   // kontrak HP 0.1.6 (26 Nov): deskripsi topik, maks 2000 titik kode
    const icols = new Set(e.prepare('PRAGMA table_info(inbox)').all().map((c) => c.name));
    if (!icols.has('paket')) e.exec('ALTER TABLE inbox ADD COLUMN paket TEXT');           // {id, jenis, jumlah}: paket berkas (Learning List) yang dikonfirmasi di aplikasi
    migrasi19(e); migrasi23(e); siapkanUlang(e); e.exec(SKEMA_BIDANG);
    open.set(f, e);
  }
  return e;
}
/**
 * Putaran 19 (RANCANGAN 179, 19.1): soal bertipe (kuis | essay) dan berbidang; kunci kuis tetap di jejak.kunci; Raw mencatat jumlah kata
 * (Knowledge Ratio murah); Polished bisa diubah pemilik (diubah_manual). Soal lama otomatis `essay`. Idempoten.
 */
function migrasi19(e) {
  const cols = (t) => new Set(e.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
  const s = cols('soal');
  if (!s.has('tipe')) e.exec("ALTER TABLE soal ADD COLUMN tipe TEXT NOT NULL DEFAULT 'essay'");
  if (!s.has('bidang')) e.exec('ALTER TABLE soal ADD COLUMN bidang TEXT');
  if (!s.has('pilihan')) e.exec('ALTER TABLE soal ADD COLUMN pilihan TEXT');
  if (!s.has('bidang_sumber')) e.exec('ALTER TABLE soal ADD COLUMN bidang_sumber TEXT');
  e.exec('CREATE INDEX IF NOT EXISTS soal_kombinasi ON soal(status, tipe, jenis_assessment, bidang)');
  if (!cols('raw').has('kata')) e.exec('ALTER TABLE raw ADD COLUMN kata INTEGER');
  if (!cols('polished_node').has('diubah_manual')) e.exec('ALTER TABLE polished_node ADD COLUMN diubah_manual INTEGER');
  const kosong = e.prepare('SELECT id, teks FROM raw WHERE kata IS NULL').all();
  if (kosong.length) { const up = e.prepare('UPDATE raw SET kata = ? WHERE id = ?'); tx(e, () => { for (const r of kosong) up.run(countWords(r.teks), r.id); }); }
}
/** 23 Des (#96, #50, #102, #103): hanya menambah kolom, jadi kode lama tetap bisa membaca basis data ini. `ditahan` = catatan terlapor (#102), `perlu_susun` = memuat Raw yang dihapus. */
function migrasi23(e) {
  const tambah = (t, k, jenis) => { if (!e.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === k)) e.exec(`ALTER TABLE ${t} ADD COLUMN ${k} ${jenis}`); };
  tambah('polished_node', 'ditahan', 'INTEGER'); tambah('polished_node', 'perlu_susun', 'INTEGER'); tambah('raw', 'sesi_id', 'TEXT'); tambah('nilai', 'rinci', 'TEXT');
  tambah('topik', 'bidang_calon', 'TEXT'); tambah('soal', 'bidang_calon', 'TEXT');   // nama bidang yang belum punya deskripsi: tidak tampil sampai pemakai menjelaskannya
  tambah('nilai', 'hasil', 'TEXT'); tambah('nilai', 'kritik', 'TEXT'); tambah('raw', 'tanya', 'TEXT');   // `tanya` = pertanyaan yang dijawab tulisan ini, disimpan saat soal atau topiknya dihapus
  tambah('raw', 'bahan', 'INTEGER');   // 0 = jawaban yang tidak terbukti benar dan soalnya sudah dihapus: tetap tersimpan, tidak pernah menjadi bahan
  tambah('topik', 'dihapus', 'INTEGER'); for (const k of ['hapus_sebab', 'hapus_alasan', 'hapus_versi']) tambah('topik', k, 'TEXT');   // #135: waktu dan alasan menghapus; `hapus_versi` = versi prompt pengusulnya, dikosongkan sesudah ditinjau
}

// ---------- hasil AI: asal, laporan, dan versi catatan (dipakai pekerja, #102, #73, #103) ----------
/** Versi prompt, model nyata, dan kutipan bukti sebuah hasil: supaya hasil yang dilaporkan bisa dilacak ke sebabnya. */
export const catatAsal = (db, id, { tugas, versi = null, model = null, bukti = null }, now) => db.prepare('INSERT OR REPLACE INTO ai_asal(id, tugas, versi, model, bukti, dibuat) VALUES (?, ?, ?, ?, ?, ?)').run(id, tugas, versi, model, bukti ? String(bukti).slice(0, 600) : null, now);
/** Satu entri per hasil AI (#102). Hasil yang diperbarui memperbarui entrinya; yang sudah dilaporkan lalu diperbarui kembali `baru`. Dipanggil di dalam transaksi pembuat hasil. */
export function catatHasil(db, { jenis, ref, judul, isi, promptVersi = null, model = null }, now) {
  if (!JENIS_HASIL.includes(jenis)) throw new Error('jenis hasil tidak dikenal');
  db.prepare(`INSERT INTO hasil(id, jenis, ref, judul, isi, prompt_versi, model, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(jenis, ref) DO UPDATE SET judul = excluded.judul, isi = excluded.isi, status = 'baru', prompt_versi = excluded.prompt_versi, model = excluded.model, diubah = excluded.diubah`)
    .run('h' + crypto.randomBytes(6).toString('hex'), jenis, String(ref), String(judul).slice(0, 200), String(isi).slice(0, 2000), promptVersi, model, now, now);
  pancarHasil(db, jenis, ref, now);
}
const hasilOut = (h) => ({ id: h.id, jenis: h.jenis, ref: h.ref, judul: h.judul, isi: h.isi, waktu: iso(h.diubah), status: h.status });
/** Peristiwa `hasil`: hanya sampai ke klien yang menyebut kemampuan `hasil` (lihat untukKlien). */
function pancarHasil(db, jenis, ref, now) { const h = db.prepare('SELECT * FROM hasil WHERE jenis = ? AND ref = ?').get(jenis, String(ref)); if (h) emit(db, 'hasil', hasilOut(h), now); }
/** Soal menjadi entri hasil SESUDAH dikerjakan, supaya isinya tidak bocor lebih dulu (#102). */
function hasilSoal(db, s, now) {
  const a = db.prepare('SELECT versi, model FROM ai_asal WHERE id = ?').get(s.asal || s.id); let p = null; try { p = s.pilihan ? JSON.parse(s.pilihan) : null; } catch { /* rusak */ }
  const isi = s.tipe === 'kuis' && p ? `Kuis. Kunci: ${s.j_kunci}. ${p[s.j_kunci] ?? ''}` : 'Soal esai.';
  catatHasil(db, { jenis: 'soal', ref: s.id, judul: s.pertanyaan, isi, promptVersi: a?.versi ?? null, model: a?.model ?? null }, now);
}
/** Satu laporan per hasil, dengan potret isinya saat dilaporkan. `masalah` boleh kosong: dikelompokkan tinjauan malam (#73). @returns {boolean} false bila hasil itu sudah dilaporkan */
export function catatLaporan(db, { jenis, hasil_id, masalah = null, alasan = null, potret = null }, now) {
  const h = db.prepare('SELECT prompt_versi AS versi, model FROM hasil WHERE jenis = ? AND ref = ?').get(jenis, String(hasil_id)) || db.prepare('SELECT versi, model FROM ai_asal WHERE id = ?').get(String(hasil_id));
  return db.prepare('INSERT OR IGNORE INTO laporan(jenis, hasil_id, masalah, alasan, potret, prompt_versi, model, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(jenis, String(hasil_id), masalah, alasan ? String(alasan).slice(0, 500) : null, potret ? JSON.stringify(potret).slice(0, 8000) : null, h?.versi ?? null, h?.model ?? null, now).changes > 0;
}
const VERSI_SIMPAN = 5;
/** Simpan catatan apa adanya sebelum ditimpa atau dikeluarkan (5 versi terakhir per catatan). */
export function simpanVersi(db, n, sebab, now) {
  const no = (db.prepare('SELECT MAX(no) AS n FROM polished_versi WHERE node_id = ?').get(n.id).n || 0) + 1;
  db.prepare('INSERT INTO polished_versi(node_id, no, judul, teks, sumber, sebab, waktu) VALUES (?, ?, ?, ?, ?, ?, ?)').run(n.id, no, n.judul, n.teks, typeof n.sumber === 'string' ? n.sumber : JSON.stringify(n.sumber), sebab, now);
  db.prepare('DELETE FROM polished_versi WHERE node_id = ? AND no <= ?').run(n.id, no - VERSI_SIMPAN);
}
/** Keluarkan catatan dari Polished; isinya tetap tersimpan sebagai versi. */
export function arsipkan(db, n, sebab, now) { simpanVersi(db, n, sebab, now); db.prepare('DELETE FROM polished_node WHERE id = ?').run(n.id); }

export function snapshotUsers() { const out = []; for (const [f, d] of open) out.push(snapshot(d, f)); return out; }
export function _closeUsers() { for (const d of open.values()) { try { d.close(); } catch { /* abaikan */ } } open.clear(); dihapus.clear(); }
/** Tutup basis data satu orang dan jangan dibuka lagi, sampai ia didaftarkan lagi (`bolehBuka`). */
export function tutupUser(uid) { dihapus.add(uid); const f = userDbFile(uid); try { open.get(f)?.close(); } catch { /* sudah tertutup */ } open.delete(f); }
export const bolehBuka = (uid) => dihapus.delete(uid);

/** Naik tiap kali data seseorang direset atau dikembalikan. Pekerjaan AI yang sedang berjalan membandingkannya, supaya hasil dari data lama tidak mengisi lagi yang baru dikosongkan. */
const angkatan = new Map();
export const naikAngkatan = (uid) => angkatan.set(uid, (angkatan.get(uid) || 0) + 1);
export class DataDireset extends Error { constructor() { super('data direset selagi AI bekerja'); this.name = 'DataDireset'; } }
/** Pemanggil AI yang menolak meneruskan hasilnya bila data pemiliknya direset selagi ditunggu. */
export const terjaga = (call) => async (rute, badan, ...sisa) => { const uid = badan?.uid; const g = angkatan.get(uid); const x = await call(rute, badan, ...sisa); if (angkatan.get(uid) !== g) throw new DataDireset(); return x; };

// ---------- bentuk data untuk HP ----------
const topikOut = (t) => ({ id: t.id, judul: t.judul, bidang: JSON.parse(t.bidang), kategori: t.kategori ?? null, jenis: t.jenis ?? null, ...(t.deskripsi ? { deskripsi: t.deskripsi } : {}), sumber: t.sumber, status: t.status, dibuat: iso(t.dibuat), kunci_acak: t.kunci_acak, ...(t.dihapus ? { dihapus: iso(t.dihapus), hapus_sebab: t.hapus_sebab ?? null, hapus_alasan: t.hapus_alasan ?? null } : {}) });
/** Jenis topik (metadata antrean). Bukan daftar tertutup bagi HP; server hanya menerima ini. */
export const JENIS_TOPIK = Object.freeze(['konsep', 'fakta', 'prosedur', 'keterampilan', 'istilah']);
export const DESKRIPSI_MAKS = 2000;
/** Deskripsi topik (opsional): teks dengan aturan karakter kontrol yang sama; kosong = tidak ada. */
function deskripsiOf(v) {
  if (v === undefined || v === null) return { d: null };
  const t = cleanText(v); if (t === null) return { err: BAD('Deskripsi berisi karakter yang tidak diizinkan.') };
  const d = t.trim(); if (!d) return { d: null };
  if (codePoints(d) > DESKRIPSI_MAKS) return { err: BAD(`Deskripsi melebihi ${DESKRIPSI_MAKS} karakter.`) };
  return { d };
}
function metaOf(v) {
  const k = v?.kategori === undefined || v?.kategori === null ? null : cleanText(String(v.kategori))?.trim();
  if (k !== null && (!k || codePoints(k) > LIMITS.bidangChars)) return { err: BAD('Kategori tidak valid.') };
  const j = v?.jenis === undefined || v?.jenis === null ? null : String(v.jenis);
  if (j !== null && !JENIS_TOPIK.includes(j)) return { err: BAD(`Jenis harus salah satu: ${JENIS_TOPIK.join(', ')}.`) };
  return { kategori: k, jenis: j };
}
/** Putaran 19 (179, 19.1–19.2): tipe soal. Kuis = pilihan ganda {A..D} dengan satu kunci; essay = jawaban tertulis (kunci tidak pernah dikirim). */
export const TIPE_SOAL = Object.freeze(['kuis', 'essay']);
export const HURUF = Object.freeze(['A', 'B', 'C', 'D']);
/** Kelompok sumber soal (hash pendek dari id sumber terurut): perangkat memakainya untuk memilih beragam (maks 2 per kelompok per sesi, 19.1.14). */
export const kelompokSumber = (sumber) => { let ids = []; try { ids = (Array.isArray(sumber) ? sumber : JSON.parse(sumber || '[]')).map(String).sort(); } catch { /* rusak */ } return ids.length ? crypto.createHash('sha1').update(ids.join('|')).digest('hex').slice(0, 10) : null; };
/** Bentuk soal untuk HP. extra.kunci (huruf) hanya untuk kuis (19.2a: kunci kuis ikut ke perangkat); kunci essay tidak pernah dikirim. */
function soalOut(s, extra = {}) {
  const o = { id: s.id, jenis_assessment: s.jenis_assessment, pertanyaan: s.pertanyaan, dibuat: iso(s.dibuat), urutan: s.urutan, status: s.status, tipe: s.tipe || 'essay', bidang: s.bidang ?? null };
  if (o.tipe === 'kuis') { let p = null; try { p = s.pilihan ? JSON.parse(s.pilihan) : null; } catch { /* rusak */ } o.pilihan = p; if (extra.kunci) o.kunci = extra.kunci; }
  const nama = namaTambahan(s.jenis_assessment); if (nama) o.jenis_nama = nama;
  if (extra.kelompok) o.kelompok = extra.kelompok;
  if (s.asal) o.ulangan = true;                                                       // #47: soal yang diulang (terbit sebagai soal baru)
  return o;
}
/** Baris soal + jejak (kunci, sumber) → bentuk HP lengkap. */
const soalOutJejak = (r) => soalOut(r, { kunci: r.tipe === 'kuis' && HURUF.includes(r.j_kunci) ? r.j_kunci : undefined, kelompok: kelompokSumber(r.j_sumber) });
const SOAL_JEJAK = "SELECT s.*, j.kunci AS j_kunci, j.sumber AS j_sumber FROM soal s LEFT JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal'";
const inboxOut = (i) => ({ id: i.id, waktu: iso(i.waktu), judul: i.judul, isi: i.isi, dibaca: !!i.dibaca, ...(i.paket ? { paket: JSON.parse(i.paket) } : {}) });
function penghitung(db) {
  const by = {}; let total = 0;
  for (const r of db.prepare('SELECT bidang, n FROM penghitung').all()) { if (r.bidang === '') total = r.n; else by[r.bidang] = r.n; }
  return { completed_topics_total: total, completed_topics_by_field: by };
}
function pengaturan(db) {
  const out = { ...PENGATURAN_AWAL, fokus_bidang: [] };
  for (const r of db.prepare("SELECT k, v FROM pengaturan WHERE k <> 'judul_di_konsol'").all()) out[r.k] = JSON.parse(r.v);   // digantikan izin_developer, tanpa diwariskan
  const ar = daftarArsip(db); if (ar.length) out.bidang_dihapus = ar;   // #140: ikut pengaturan supaya sampai di tarikan penuh maupun susulan; klien lama mengabaikannya
  const ds = daftarArti(db); if (ds.length) out.bidang_isi = ds;
  return out;
}
const emit = (db, jenis, data, now) => db.prepare('INSERT INTO peristiwa(jenis, data, waktu) VALUES (?, ?, ?)').run(jenis, JSON.stringify(data), now);
const minKept = (db) => Number(db.prepare("SELECT v FROM meta WHERE k = 'pangkas_sampai'").get()?.v || 0);   // seq <= ini sudah dipangkas
const maxSeq = (db) => Math.max(db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM peristiwa').get().s, minKept(db));   // tabel kosong sesudah pangkas: tetap di titik pangkas

/** Putaran 16 (RANCANGAN 173 I.2): SELURUH bank soal yang belum dijawab dikirim ke perangkat sebagai salinan (tidak lagi jendela 20 per jenis).
 *  Fokus, antrean acak, dan shuffle terjadi di perangkat; server hanya mencoret soal yang dijawab.
 *  Putaran 19 (19.1.9): soal `kuis` hanya untuk perangkat yang mengirim `x-app-kap: kuis`; dibaca per halaman lewat SQL (bank bisa jauh > 1000). */
const LAMA_SQL = JENIS_ASSESSMENT.map((x) => `'${x}'`).join(', ');
/** Soal uraian berjenis lama tetap tersimpan, tetapi tidak dikirim lagi. */
const soalLama = (s) => (s.tipe || 'essay') !== 'kuis' && JENIS_ASSESSMENT.includes(s.jenis_assessment);
const soalWhere = (kuis) => `s.status = 'antre' AND (s.tipe = 'kuis' OR s.jenis_assessment NOT IN (${LAMA_SQL}))${kuis ? '' : " AND s.tipe = 'essay'"}`;

/** Jenis untuk layar dan hitungan: kuis lama maupun baru sama-sama "kuis". */
const JENIS_SQL = `CASE WHEN tipe = 'kuis' AND jenis_assessment IN (${LAMA_SQL}) THEN 'kuis' ELSE jenis_assessment END`;
/** Hitungan bank satu akun per jenis soal. @returns {Record<string, {antre:number, dijawab:number}>} */
export function hitungJenis(db) {
  const h = {}; for (const x of db.prepare(`SELECT ${JENIS_SQL} AS jenis, status, COUNT(*) AS n FROM soal WHERE status IN ('antre', 'dijawab') AND (tipe = 'kuis' OR jenis_assessment NOT IN (${LAMA_SQL})) GROUP BY 1, 2`).all()) (h[x.jenis] ??= { antre: 0, dijawab: 0 })[x.status] = x.n; return h;
}
/** Jenis soal dihapus: yang belum dijawab keluar dari bank semua perangkat, yang sudah dijawab tetap ada. @returns {number} soal yang disisihkan */
export function tahanJenis(uid, jenis, now = Date.now()) {
  const db = userDb(uid); return tx(db, () => { const l = db.prepare("SELECT * FROM soal WHERE jenis_assessment = ? AND status = 'antre'").all(jenis); for (const s of l) { db.prepare("UPDATE soal SET status = 'ditahan' WHERE id = ?").run(s.id); emit(db, 'soal', soalOut({ ...s, status: 'ditahan' }), now); } return l.length; });
}

/** Pesan Inbox di dalam transaksi pemanggil: 50 terbaru disimpan; paket yang belum dibuka tidak ikut terbuang (audit O16), paling banyak 50 lagi. */
function tulisInbox(db, { judul, isi, paket = null }, now) {
  const id = 'i' + crypto.randomBytes(6).toString('hex');
  db.prepare('INSERT INTO inbox(id, waktu, judul, isi, paket) VALUES (?, ?, ?, ?, ?)').run(id, now, String(judul).slice(0, 120), String(isi).slice(0, 2000), paket ? JSON.stringify(paket) : null);
  db.prepare(`DELETE FROM inbox WHERE id NOT IN (SELECT id FROM inbox ORDER BY waktu DESC, id DESC LIMIT ?)
    AND id NOT IN (SELECT id FROM inbox WHERE paket IS NOT NULL AND dibaca IS NULL ORDER BY waktu DESC, id DESC LIMIT ?)`).run(RULES.inboxMax, RULES.inboxPaketMaks);
  emit(db, 'inbox', inboxOut(db.prepare('SELECT * FROM inbox WHERE id = ?').get(id)), now);
  return id;
}
/** Tambah pemberitahuan ke inbox pengguna. `hasil` (#102): entri hasil AI yang datang bersama paket, ref `<id paket>:<nomor baris>`. */
export function addInbox(uid, { judul, isi, paket = null, hasil = [] }, now = Date.now()) {
  const db = userDb(uid);
  return tx(db, () => {
    const id = tulisInbox(db, { judul, isi, paket }, now);
    if (paket) hasil.forEach((h, i) => catatHasil(db, { jenis: 'topik', ref: `${paket.id}:${i + 1}`, judul: h.judul, isi: h.isi, promptVersi: h.promptVersi ?? null, model: h.model ?? null }, now));
    return id;
  });
}
/**
 * Tambah soal (pengisi Assessment dan uji). urutan berikutnya per jenis. Putaran 19: tipe, bidang, pilihan (kuis), dan jejak (sumber + kunci)
 * ditulis dalam SATU transaksi supaya peristiwa `soal` yang dikirim ke perangkat sudah membawa kunci kuis dan kelompok sumber.
 */
export function addSoal(uid, { jenis_assessment, pertanyaan, tipe = 'essay', bidang = null, pilihan = null, bidang_sumber = null, bidang_calon = null, jejak = null, kunci = null, asal = null }, now = Date.now()) {
  const db = userDb(uid);
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(String(jenis_assessment))) throw new Error('jenis_assessment tidak valid');
  if (!TIPE_SOAL.includes(tipe)) throw new Error('tipe tidak valid');
  if (tipe === 'kuis' && (!pilihan || HURUF.some((h) => typeof pilihan[h] !== 'string' || !pilihan[h].trim()) || !HURUF.includes(kunci))) throw new Error('kuis butuh pilihan A–D dan kunci');
  return tx(db, () => {
    const id = 's' + crypto.randomBytes(6).toString('hex');
    const urutan = db.prepare('SELECT COALESCE(MAX(urutan), 0) + 1 AS u FROM soal WHERE jenis_assessment = ?').get(jenis_assessment).u;
    db.prepare('INSERT INTO soal(id, jenis_assessment, pertanyaan, dibuat, urutan, tipe, bidang, pilihan, bidang_sumber, asal, bidang_calon) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, jenis_assessment, String(pertanyaan).slice(0, 4000), now, urutan, tipe, bidang, pilihan ? JSON.stringify(pilihan) : null, bidang_sumber, asal, bidang_calon?.length ? JSON.stringify(bidang_calon) : null);
    if (jejak) db.prepare("INSERT INTO jejak(item_id, jenis, sumber, kunci, dibuat) VALUES (?, 'soal', ?, ?, ?)").run(id, JSON.stringify(jejak), kunci === null ? null : String(kunci), now);
    emit(db, 'soal', soalOutJejak(db.prepare(`${SOAL_JEJAK} WHERE s.id = ?`).get(id)), now);   // putaran 16: semua soal baru masuk salinan bank di perangkat
    return id;
  });
}

// ---------- hasil kerja Cecilia (RANCANGAN 118, 120): selalu berjejak ke Raw milik user yang sama ----------
const teksCalon = (c) => (c.length ? JSON.stringify(c) : null);
/** Bidang satu topik baru: yang sudah punya deskripsi menjadi labelnya, sisanya calon. Usulan Learning List membawa calonnya sendiri, karena paketnya hanya memuat bidang yang sudah ada. */
function pilahTopik(db, judul, daftar) {
  let usul = []; if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'adiksimba_usul'").get()) { const u = db.prepare('SELECT bidang FROM adiksimba_usul WHERE tanya = ? ORDER BY no DESC LIMIT 1').get(judul); if (u) usul = JSON.parse(u.bidang); }
  return pilahBidang(db, [...daftar, ...usul]);
}
function tambahCalon(db, t, calon) {
  if (!calon.length) return; const lama = JSON.parse(t.bidang_calon || '[]'); const gab = [...lama, ...calon.filter((x) => !lama.some((y) => judulKey(y) === judulKey(x)))];
  if (gab.length > lama.length) db.prepare('UPDATE topik SET bidang_calon = ? WHERE id = ?').run(JSON.stringify(gab.slice(0, BIDANG.maksPerTopik)), t.id);
}
/** Topik learning list dari Cecilia. Judul yang sudah ada dilewati (tidak digabung). @returns {string|null} id topik baru */
export function addTopikCecilia(uid, { judul, jejak, bidang = [], kategori = null, jenis = null }, now = Date.now()) {
  const db = userDb(uid); const j = cleanText(String(judul ?? ''))?.trim();
  if (!j || codePoints(j) > LIMITS.judulChars) return null;
  const bd = bidangOf(Array.isArray(bidang) ? bidang.slice(0, 3) : []); const m = metaOf({ kategori, jenis });
  const b = pilahTopik(db, j, bd.err ? [] : bd.b); const meta = m.err ? { kategori: null, jenis: null } : m;
  return tx(db, () => {
    if (db.prepare('SELECT 1 FROM topik WHERE kunci = ?').get(judulKey(j))) return null;
    const id = crypto.randomUUID(); const kunci = crypto.randomInt(0, 2 ** 47) / 2 ** 47;
    db.prepare("INSERT INTO topik(id, judul, kunci, bidang, dibuat, kunci_acak, sumber, kategori, jenis, bidang_calon) VALUES (?, ?, ?, ?, ?, ?, 'cecilia', ?, ?, ?)").run(id, j, judulKey(j), JSON.stringify(b.ada), now, kunci, meta.kategori, meta.jenis, teksCalon(b.calon));
    db.prepare("INSERT INTO jejak(item_id, jenis, sumber, dibuat) VALUES (?, 'topik', ?, ?)").run(id, JSON.stringify(jejak), now);
    emit(db, 'topik', topikOut(db.prepare('SELECT * FROM topik WHERE id = ?').get(id)), now);
    return id;
  });
}
/**
 * Putaran 19 (19.3.3): topik hasil Input Manual yang dikonfirmasi pemilik, lewat aturan yang sama dengan item `tambah_topik`
 * (judul sama = digabung, bidang ditambahkan, deskripsi diisi bila kosong), sumber `manual`, peristiwa `topik` ke perangkat.
 * @param {{judul:string, deskripsi?:string|null, bidang?:string[], kategori?:string|null}[]} list @returns {{ditambahkan:number, digabung:number, dilewati:number}}
 */
export function addTopikManual(uid, list, now = Date.now()) {
  const db = userDb(uid); const out = { ditambahkan: 0, digabung: 0, dilewati: 0 };
  return tx(db, () => {
    for (const t of list) {
      const j = cleanText(String(t?.judul ?? ''))?.trim(); if (!j || codePoints(j) > LIMITS.judulChars) { out.dilewati++; continue; }
      const bd = bidangOf(Array.isArray(t.bidang) ? t.bidang.slice(0, 3).map((x) => [...String(x)].slice(0, LIMITS.bidangChars).join('')) : []); const b = pilahTopik(db, j, bd.err ? [] : bd.b);
      const kat = t.kategori ? [...String(cleanText(String(t.kategori)) ?? '').trim()].slice(0, LIMITS.bidangChars).join('') || null : null;
      const ds = deskripsiOf(t.deskripsi ?? null); const d = ds.err ? null : ds.d;
      const key = judulKey(j); const ada = db.prepare('SELECT * FROM topik WHERE kunci = ?').get(key);
      if (ada) {
        const gab = [...new Set([...JSON.parse(ada.bidang), ...b.ada])]; const isiDesk = !ada.deskripsi && d;
        hidupkanTopik(db, ada, now); tambahCalon(db, ada, b.calon);
        if (gab.length !== JSON.parse(ada.bidang).length || isiDesk) {
          db.prepare('UPDATE topik SET bidang = ?, deskripsi = ? WHERE id = ?').run(JSON.stringify(gab), isiDesk ? d : ada.deskripsi, ada.id);
          emit(db, 'topik', topikOut(db.prepare('SELECT * FROM topik WHERE id = ?').get(ada.id)), now);
        }
        out.digabung++; continue;
      }
      const id = crypto.randomUUID(); const kunci = crypto.randomInt(0, 2 ** 47) / 2 ** 47;
      db.prepare("INSERT INTO topik(id, judul, kunci, bidang, dibuat, kunci_acak, sumber, kategori, deskripsi, bidang_calon) VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)").run(id, j, key, JSON.stringify(b.ada), now, kunci, kat, d, teksCalon(b.calon));
      emit(db, 'topik', topikOut(db.prepare('SELECT * FROM topik WHERE id = ?').get(id)), now);
      out.ditambahkan++;
    }
    return out;
  });
}
/**
 * Putaran 19 (19.1c b): ubah bidang satu soal dan pancarkan peristiwa `soal` (soal aktif) supaya salinan bank di perangkat ikut berubah.
 * sumber: 'jejak' | 'umum' | 'tebak-kata' | 'dibuat'. Hanya mengubah kolom bidang; isi soal dan jejak tidak disentuh.
 */
export function setBidangSoal(uid, id, bidang, sumber, now = Date.now()) {
  const db = userDb(uid);
  return tx(db, () => {
    const s = db.prepare(`${SOAL_JEJAK} WHERE s.id = ?`).get(String(id)); if (!s) return false;
    db.prepare('UPDATE soal SET bidang = ?, bidang_sumber = ? WHERE id = ?').run(bidang, sumber, s.id);
    if (s.status === 'antre') emit(db, 'soal', soalOutJejak({ ...s, bidang }), now);
    return true;
  });
}
/** Soal Assessment dari Cecilia, dengan kunci (dari catatan user) disimpan di jejak, tidak dikirim ke HP. */
export function addSoalCecilia(uid, { jenis, pertanyaan, kunci, jejak, tipe = 'essay', bidang = null, pilihan = null, bidang_sumber = 'dibuat' }, now = Date.now()) {
  const p = pilahBidang(userDb(uid), (Array.isArray(bidang) ? bidang : [bidang]).filter(Boolean));
  return addSoal(uid, { jenis_assessment: jenis, pertanyaan, tipe, bidang: p.ada.length ? normBidang(p.ada[0]) : 'umum', bidang_calon: p.calon, pilihan, bidang_sumber, jejak, kunci }, now);
}

// ---------- kirim ----------
const R = (status, kode, pesan, extra = {}) => ({ status, kode, pesan, ...extra });
const BAD = (pesan) => R('ditolak', 'validasi_gagal', pesan);
function teksOf(v, { min = 1 } = {}) {
  const t = cleanText(v); if (t === null) return { err: BAD('Teks berisi karakter yang tidak diizinkan.') };
  if (!t.trim()) return { err: BAD('Teks kosong.') };
  // putaran 16 (173 I.5a): tidak ada batas panjang teks; yang membatasi hanya ukuran badan permintaan (LIMITS.bodyBytes)
  if (countWords(t) < min) return { err: R('ditolak', 'isi_terlalu_pendek', `Tulis minimal ${min} kata.`) };
  return { t };
}
function bidangOf(v) {
  if (v === undefined) return { b: [] };
  if (!Array.isArray(v) || v.length > LIMITS.fokusBidang) return { err: BAD('Bidang harus daftar berisi maksimal 20 butir.') };
  const out = [];
  for (const x of v) { const s = cleanText(x); if (s === null || !s.trim() || codePoints(s.trim()) > LIMITS.bidangChars) return { err: BAD('Nama bidang tidak valid.') }; if (!out.includes(s.trim())) out.push(s.trim()); }
  return { b: out };
}
function addRaw(db, { id, jenis, dibuat, now, teks, topik_id = null, soal_id = null, perangkat = null, sesi_id = null }) {
  db.prepare('INSERT INTO raw(id, jenis, hari, dibuat, diterima, teks, topik_id, soal_id, perangkat, kata, sesi_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, jenis, wibDay(dibuat), dibuat, now, teks, topik_id, soal_id, perangkat, countWords(teks), sesi_id);
}

// ---------- putaran 19 (RANCANGAN 179, 19.2): Kuis. Timer dan layar ada di perangkat; server menyimpan sesi dan MENGHITUNG SENDIRI benar/salah. ----------
export const KUIS = Object.freeze({ maksSoalSesi: 200, maksSesiHari: 60, toleransiMs: 500, bacaMaks: 60, jawabMaks: 300, jedaMaks: 60, jumlahMaks: 500 });
const msOf = (v, now) => (v === null || v === undefined ? null : clampTime(v, now));
const intIn = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
export const KUIS_KELIRU_MAKS = 20;
/** Teks Raw satu sesi kuis (#96): jumlah benar dan soal yang keliru beserta kuncinya. Rincian tiap soal tetap di `kuis_jawab`. */
function teksSesiKuis(terjawab) {
  const salah = terjawab.filter((x) => !x.benar); const p = (s) => { try { return JSON.parse(s.pilihan || '{}'); } catch { return {}; } };
  const baris = salah.slice(0, KUIS_KELIRU_MAKS).map((x, i) => `${i + 1}. ${x.s.pertanyaan}\n   Dipilih: ${x.pilih}. ${p(x.s)[x.pilih] ?? ''}\n   Kunci: ${x.s.j_kunci}. ${p(x.s)[x.s.j_kunci] ?? ''}`);
  return [`Sesi kuis: ${terjawab.length - salah.length} dari ${terjawab.length} benar.`, ...(salah.length ? ['Yang keliru:', ...baris] : []), ...(salah.length > KUIS_KELIRU_MAKS ? [`… dan ${salah.length - KUIS_KELIRU_MAKS} soal lain.`] : [])].join('\n');
}
/** #47: catat jawaban ke penjadwal ulang; soal yang empat kali berturut-turut salah berhenti diulang dan catatan asalnya disebut. Dipakai juga penilaian esai. */
export function jadwalkanUlang(db, s, nilai, now) {
  const r = catatUlang(db, s, nilai, now); if (r.berhenti !== 'sulit') return r;
  let ids = []; try { ids = JSON.parse(db.prepare("SELECT sumber FROM jejak WHERE item_id = ? AND jenis = 'soal'").get(s.id)?.sumber || '[]').map(String); } catch { /* rusak */ }
  const nama = ids.map((id) => db.prepare('SELECT judul FROM polished_node WHERE id = ? OR sumber LIKE ?').get(id, `%"${id}"%`)?.judul || db.prepare('SELECT t.judul FROM raw r JOIN topik t ON t.id = r.topik_id WHERE r.id = ?').get(id)?.judul
    || db.prepare('SELECT substr(teks, 1, 80) AS judul FROM raw WHERE id = ? AND dihapus IS NULL').get(id)?.judul).find(Boolean);
  tulisInbox(db, { judul: 'Baca lagi catatannya', isi: `Soal ini sudah ${ULANG.salahMaks} kali berturut-turut salah, jadi berhenti diulang:\n${String(s.pertanyaan).slice(0, 400)}${nama ? `\n\nCatatan asalnya: ${nama}` : ''}` }, now);
  return r;
}
/** #47: esai yang sudah dinilai ikut dijadwalkan, sekali per jawaban (penilaian ulang tidak menghitung dua kali). */
export function ulangEsai(db, soalId, nilai, now) {
  const s = db.prepare('SELECT * FROM soal WHERE id = ?').get(String(soalId)); if (!s) return null;
  const u = db.prepare('SELECT aktif FROM ulang WHERE asal = ?').get(s.asal || s.id); return u && u.aktif !== s.id ? null : jadwalkanUlang(db, s, nilaiEsai(nilai), now);
}
function sesiKuisHandler(db, it, c) {
  const v = it.isi; const mulai = msOf(v.mulai, c.now), selesai = msOf(v.selesai, c.now);
  if (mulai === null || selesai === null || selesai < mulai) return BAD('mulai dan selesai harus waktu ISO 8601, selesai tidak sebelum mulai.');
  const g = v.pengaturan && typeof v.pengaturan === 'object' ? v.pengaturan : null; if (!g) return BAD('pengaturan wajib.');
  if (!intIn(g.baca_dtk, 0, KUIS.bacaMaks) || !intIn(g.jawab_dtk, 1, KUIS.jawabMaks) || !intIn(g.jeda_dtk, 0, KUIS.jedaMaks)) return BAD('baca_dtk 0–60, jawab_dtk 1–300, jeda_dtk 0–60 (bilangan bulat).');
  if (!['bidang', 'acak'].includes(g.mode)) return BAD('mode harus bidang atau acak.');
  if (g.jumlah !== null && g.jumlah !== undefined && !intIn(g.jumlah, 1, KUIS.jumlahMaks)) return BAD('jumlah harus 1–500 atau null (tanpa batas).');
  const bd = g.mode === 'bidang' ? cleanText(String(g.bidang ?? ''))?.trim() : null;
  if (g.mode === 'bidang' && (!bd || codePoints(bd) > LIMITS.bidangChars)) return BAD('mode bidang butuh nama bidang.');
  const J = v.jawaban; if (!Array.isArray(J) || !J.length || J.length > KUIS.maksSoalSesi) return BAD(`jawaban harus daftar berisi 1 sampai ${KUIS.maksSoalSesi} soal.`);
  const hari = wibDay(c.now); const hariIni = db.prepare('SELECT diterima FROM kuis_sesi').all().filter((x) => wibDay(x.diterima) === hari).length;
  if (hariIni >= KUIS.maksSesiHari) return R('ditolak', 'batas_harian', `Maksimal ${KUIS.maksSesiHari} sesi kuis per hari.`);
  const getSoal = db.prepare(`${SOAL_JEJAK} WHERE s.id = ?`);
  const ins = db.prepare('INSERT INTO kuis_jawab(sesi_id, no, soal_id, tampil, pilihan_muncul, jawab_pada, pilihan, status, benar, durasi_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const batasMs = g.jawab_dtk * 1000 + KUIS.toleransiMs; const t = { dijawab: 0, benar: 0, salah: 0, habis: 0, tidak_sah: 0, durasi: [] }; const terjawab = [], sudah = new Set();
  J.forEach((a, no) => {
    const sid = String(a?.soal_id ?? ''); const s = getSoal.get(sid);
    const tampil = msOf(a?.tampil, c.now), muncul = msOf(a?.pilihan_muncul, c.now), jawab = msOf(a?.jawab_pada, c.now);
    let status = a?.status === 'habis' ? 'habis' : a?.status === 'dijawab' ? 'dijawab' : 'tidak_sah';
    if (!s || s.tipe !== 'kuis') status = 'tidak_dikenal';
    const pilih = typeof a?.pilihan === 'string' ? a.pilihan.toUpperCase() : null;
    let durasi = null, benar = null;
    if (status === 'dijawab') {
      durasi = jawab !== null && muncul !== null ? jawab - muncul : null;
      if (!HURUF.includes(pilih) || durasi === null || durasi < 0 || durasi > batasMs) status = 'tidak_sah';   // di luar jendela jawab: tidak dihitung, soal tetap aktif
      else { benar = pilih === s.j_kunci; t.dijawab++; benar ? t.benar++ : t.salah++; t.durasi.push(durasi); }
    }
    if (status === 'habis') t.habis++; else if (status === 'tidak_sah' || status === 'tidak_dikenal') t.tidak_sah++;
    ins.run(it.id, no + 1, sid.slice(0, 64), tampil, muncul, status === 'dijawab' ? jawab : null, status === 'dijawab' ? pilih : null, status, benar === null ? null : Number(benar), status === 'dijawab' ? durasi : null);
    if (status === 'dijawab' && s.status === 'antre' && !sudah.has(s.id)) { sudah.add(s.id); terjawab.push({ s, pilih, benar, jawab }); }   // ide 57 §3C: dijawab → histori; waktu habis → tetap aktif
  });
  if (terjawab.length) {                                                                      // #96 (pemilik): SATU Raw per sesi, bukan satu per soal; `soal_id` = soal pertama supaya bentuk untuk APK 0.1.10 tetap
    const rid = crypto.randomUUID(); const up = db.prepare("UPDATE soal SET status = 'dijawab', jawaban_id = ? WHERE id = ?");
    addRaw(db, { id: rid, jenis: 'jawaban_kuis', dibuat: terjawab.at(-1).jawab, now: c.now, teks: teksSesiKuis(terjawab), soal_id: terjawab[0].s.id, perangkat: c.perangkat, sesi_id: it.id });
    for (const x of terjawab) {                                                               // titik per soal terjawab (dipakai juga penjadwal ulang #47)
      up.run(rid, x.s.id); emit(db, 'soal', soalOut({ ...x.s, status: 'dijawab' }), c.now);
      jadwalkanUlang(db, x.s, x.benar ? NILAI.benar : NILAI.salah, c.now); hasilSoal(db, x.s, c.now);
    }
  }
  const rata = t.durasi.length ? Math.round(t.durasi.reduce((x, y) => x + y, 0) / t.durasi.length) : null;
  const ring = { ditampilkan: J.length, dijawab: t.dijawab, benar: t.benar, salah: t.salah, tidak_dijawab: t.habis, tidak_sah: t.tidak_sah, total_ms: selesai - mulai, rata_jawab_ms: rata };
  db.prepare('INSERT INTO kuis_sesi(id, mulai, selesai, pengaturan, ditampilkan, dijawab, benar, salah, habis, tidak_sah, total_ms, rata_jawab_ms, diterima, perangkat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(it.id, mulai, selesai, JSON.stringify({ baca_dtk: g.baca_dtk, jawab_dtk: g.jawab_dtk, jeda_dtk: g.jeda_dtk, mode: g.mode, bidang: bd, jumlah: g.jumlah ?? null }), J.length, t.dijawab, t.benar, t.salah, t.habis, t.tidak_sah, ring.total_ms, rata, c.now, c.perangkat);
  return R('diterima', 'ok', 'Sesi kuis tersimpan.', { ringkas: ring });
}

/** GET /v1/kuis/ringkas: tiga angka blok Play (ide 57 §1) + soal tersedia per bidang; #47: hitungan benar per bidang dan jenis soal untuk urutan Latihan. Hanya akun sendiri; tanpa model. */
export function kuisRingkas(uid) {
  const db = userDb(uid);
  const tersedia = db.prepare("SELECT COUNT(*) AS n FROM soal WHERE status = 'antre' AND tipe = 'kuis'").get().n;
  const j = db.prepare("SELECT COUNT(*) AS n, SUM(benar) AS b, AVG(durasi_ms) AS d FROM kuis_jawab WHERE status = 'dijawab'").get();
  const per = db.prepare("SELECT COALESCE(bidang, 'umum') AS bidang, COUNT(*) AS tersedia FROM soal WHERE status = 'antre' AND tipe = 'kuis' GROUP BY 1 ORDER BY tersedia DESC").all();
  const jenis = db.prepare("SELECT COALESCE(s.bidang, 'umum') AS bidang, s.jenis_assessment AS jenis, COUNT(*) AS dijawab, SUM(k.benar) AS benar FROM kuis_jawab k JOIN soal s ON s.id = k.soal_id WHERE k.status = 'dijawab' GROUP BY 1, 2 ORDER BY 1, 2").all().map((x) => ({ ...x, benar: x.benar || 0 }));
  return { status: 200, body: { tersedia, dijawab: j.n || 0, benar: j.b || 0, rata_jawab_ms: j.d == null ? null : Math.round(j.d), sesi: db.prepare('SELECT COUNT(*) AS n FROM kuis_sesi').get().n, per_bidang: per, per_jenis: jenis } };
}
/** GET /v1/kuis/sesi?kursor=&batas= : riwayat sesi terbaru dulu, 20 per halaman; kunci hanya untuk soal yang dijawab. */
export function kuisSesi(uid, { kursor = '', batas } = {}) {
  const db = userDb(uid);
  let n = batas === undefined || batas === null || batas === '' ? 20 : Number(batas);
  if (!Number.isInteger(n) || n < 1) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'batas harus bilangan bulat positif.', rinci: {} } };
  n = Math.min(n, 50);
  let c = null; if (kursor) { c = dec(kursor); if (!c || !Number.isInteger(c.m) || typeof c.i !== 'string') return { error: { http: 400, kode: 'permintaan_salah', pesan: 'Kursor tidak dikenali.', rinci: {} } }; }
  const rows = c ? db.prepare('SELECT * FROM kuis_sesi WHERE mulai < ? OR (mulai = ? AND id < ?) ORDER BY mulai DESC, id DESC LIMIT ?').all(c.m, c.m, c.i, n + 1)
    : db.prepare('SELECT * FROM kuis_sesi ORDER BY mulai DESC, id DESC LIMIT ?').all(n + 1);
  const page = rows.slice(0, n); const last = page.at(-1);
  const jw = db.prepare(`SELECT k.*, s.pertanyaan, s.pilihan AS s_pilihan, s.bidang, s.jenis_assessment, j.kunci FROM kuis_jawab k LEFT JOIN soal s ON s.id = k.soal_id LEFT JOIN jejak j ON j.item_id = k.soal_id AND j.jenis = 'soal' WHERE k.sesi_id = ? ORDER BY k.no`);
  const sesi = page.map((x) => ({ id: x.id, mulai: iso(x.mulai), selesai: iso(x.selesai), pengaturan: JSON.parse(x.pengaturan), ditampilkan: x.ditampilkan, dijawab: x.dijawab, benar: x.benar, salah: x.salah,
    tidak_dijawab: x.habis, tidak_sah: x.tidak_sah, total_ms: x.total_ms, rata_jawab_ms: x.rata_jawab_ms,
    soal: jw.all(x.id).map((k) => { let p = null; try { p = k.s_pilihan ? JSON.parse(k.s_pilihan) : null; } catch { /* rusak */ }
      return { no: k.no, soal_id: k.soal_id, pertanyaan: k.pertanyaan ?? null, pilihan: p, bidang: k.bidang ?? null, jenis_assessment: k.jenis_assessment ?? null, dipilih: k.pilihan, status: k.status,
        benar: k.benar === null ? null : !!k.benar, durasi_ms: k.durasi_ms, ...(k.status === 'dijawab' && HURUF.includes(k.kunci) ? { kunci: k.kunci } : {}) }; }) }));
  return { status: 200, body: { sesi, ada_lagi: rows.length > n, kursor: last ? enc({ m: last.mulai, i: last.id }) : (kursor || null) } };
}

/**
 * #96: hapus Raw merambat ke turunannya (dulu isinya tetap menjadi bahan soal lewat Polished; temuan A9). Catatan yang semua sumbernya terhapus keluar dari Polished
 * (tersimpan sebagai versi); yang sumber lainnya masih ada ditandai `perlu_susun`: bukan bahan lagi, tetap tampil sampai pekerja menyusun gantinya; catatan
 * yang diubah pemilik tidak disentuh, hanya bukan bahan. Soal aktif yang seluruh jejaknya terhapus ditahan. @returns {number} catatan terdampak
 */
function rambatkanHapus(db, rid, now) {
  const kena = db.prepare('SELECT * FROM polished_node WHERE sumber LIKE ?').all(`%"${rid}"%`); const hidup = db.prepare('SELECT 1 FROM raw WHERE id = ? AND dihapus IS NULL'); const mati = new Set([rid]);
  for (const n of kena) {
    if (JSON.parse(n.sumber).some((id) => hidup.get(String(id)))) { db.prepare('UPDATE polished_node SET perlu_susun = ? WHERE id = ?').run(now, n.id); continue; }
    mati.add(n.id); if (n.diubah_manual) db.prepare('UPDATE polished_node SET perlu_susun = ? WHERE id = ?').run(now, n.id); else arsipkan(db, n, 'sumber-dihapus', now);
  }
  for (const id of mati) for (const j of db.prepare("SELECT j.item_id, j.sumber FROM jejak j JOIN soal s ON s.id = j.item_id WHERE j.jenis = 'soal' AND s.status = 'antre' AND j.sumber LIKE ?").all(`%"${id}"%`)) {
    const lain = JSON.parse(j.sumber).map(String).filter((x) => !mati.has(x) && (hidup.get(x) || db.prepare('SELECT 1 FROM polished_node WHERE id = ?').get(x))); if (lain.length) continue;
    const s = db.prepare('SELECT * FROM soal WHERE id = ?').get(j.item_id); db.prepare("UPDATE soal SET status = 'ditahan' WHERE id = ?").run(s.id); emit(db, 'soal', soalOut({ ...s, status: 'ditahan' }), now);
  }
  return kena.length;
}
/** Topik yang disisihkan (dilaporkan atau kembar) lalu ditambahkan lagi dengan sengaja: hidup kembali. */
function hidupkanTopik(db, t, now) {
  if (t.status !== 'ditahan') return; const kosong = { status: 'antre', dihapus: null, hapus_sebab: null, hapus_alasan: null };
  db.prepare("UPDATE topik SET status = 'antre', dihapus = NULL, hapus_sebab = NULL, hapus_alasan = NULL, hapus_versi = NULL WHERE id = ?").run(t.id); emit(db, 'topik', topikOut({ ...t, ...kosong }), now);
}
/** Penjelasan bebas (laporan #102, alasan hapus #135): boleh kosong. */
function alasanOf(v) {
  if (v === undefined || v === null) return { a: null }; const a = cleanText(v)?.trim();
  return a === undefined || codePoints(a) > LIMITS.alasanLapor ? { err: BAD(`Alasan paling banyak ${LIMITS.alasanLapor} karakter.`) } : { a: a || null };
}
const NAMA_HASIL = Object.freeze({ soal: 'soal', topik: 'usulan topik', polished: 'catatan rapi', hubungan: 'penggabungan catatan', nilai: 'nilai tulisan' });
/** Laporan hasil AI untuk pengurus: jenis, tanda masalah, dan alasan pelapor. Isi catatannya tetap di akunnya. */
const beritaLaporan = (jenis, masalah, alasan) => `Hasil AI dilaporkan: ${NAMA_HASIL[jenis] || jenis}${masalah ? `, ${MASALAH[jenis][masalah]}` : ''}.${alasan ? ` "${alasan}"` : ''}`;
/** Yang dibutuhkan hasil.js untuk memancarkan perubahan ke perangkat. */
const alatBidang = (db, now) => ({ ...alat(db, now), pengaturan: () => pengaturan(db), penghitung: () => penghitung(db) });
const alat = (db, now) => ({ pancar: (jenis, data) => emit(db, jenis, data, now), bentuk: { soal: (s) => (s.status === 'antre' ? soalOutJejak({ ...s, ...db.prepare("SELECT kunci AS j_kunci, sumber AS j_sumber FROM jejak WHERE item_id = ? AND jenis = 'soal'").get(s.id) }) : soalOut(s)), topik: topikOut } });

/** Jawaban atas "Apa itu <bidang>?" menjadi deskripsi bidang itu; calonnya boleh masih menunggu di usulan yang belum dikirim. */
function jadiArti(db, topik, teks, c) {
  const usul = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'adiksimba_usul'").get() ? db.prepare('SELECT bidang FROM adiksimba_usul').all().flatMap((u) => JSON.parse(u.bidang)) : [];
  return artiDariJawaban(db, topik.judul, teks, c, alatBidang(db, c.now), usul);
}
/** Untuk sapuan: calon bidang yang pertanyaannya sudah pernah dijawab sebelum ia menjadi calon. @returns {string|null} */
export function artiDariCatatan(uid, nama, now = Date.now()) {
  const db = userDb(uid); const t = db.prepare("SELECT * FROM topik WHERE kunci = ? AND status = 'selesai'").get(judulKey(`Apa itu ${nama}?`)); if (!t) return null;
  const w = db.prepare("SELECT teks, dibuat FROM raw WHERE topik_id = ? AND jenis = 'hasil_belajar' AND dihapus IS NULL ORDER BY diterima DESC LIMIT 1").get(t.id); return w ? tx(db, () => jadiArti(db, t, w.teks, { dibuat: w.dibuat, now })) : null;
}

const HANDLERS = {
  hasil_belajar(db, it, c) {
    const { t, err } = teksOf(it.isi?.teks); if (err) return err;
    const tid = it.isi?.topik_id ?? null;
    const top = tid === null ? null : db.prepare('SELECT * FROM topik WHERE id = ?').get(String(tid)); if (tid !== null && !top) return R('ditolak', 'topik_tidak_ditemukan', 'Topik tidak ditemukan.');
    addRaw(db, { id: it.id, jenis: 'hasil_belajar', dibuat: c.dibuat, now: c.now, teks: t, topik_id: tid, perangkat: c.perangkat }); if (top) jadiArti(db, top, t, c);
    return R('diterima', 'ok', 'Tersimpan.');
  },
  selesai_topik(db, it, c) {
    const top = db.prepare('SELECT * FROM topik WHERE id = ?').get(String(it.isi?.topik_id ?? ''));
    if (!top) return R('ditolak', 'topik_tidak_ditemukan', 'Topik tidak ditemukan.');
    const { t, err } = teksOf(it.isi?.teks);
    if (top.status === 'selesai') {                                                          // audit O5: topik diselesaikan juga di perangkat lain; hitungannya tetap sekali, tetapi catatannya tidak dibuang
      if (err || db.prepare('SELECT 1 FROM raw WHERE topik_id = ? AND teks = ?').get(top.id, t)) return R('duplikat', 'sudah_selesai', 'Topik ini sudah selesai.');
      addRaw(db, { id: it.id, jenis: 'hasil_belajar', dibuat: c.dibuat, now: c.now, teks: t, topik_id: top.id, perangkat: c.perangkat });
      return R('duplikat', 'sudah_selesai', 'Topik ini sudah selesai; catatanmu tetap disimpan.', { catatan_disimpan: true });
    }
    if (err) return err;                                                                     // putaran 16: minimal kata dicabut
    addRaw(db, { id: it.id, jenis: 'hasil_belajar', dibuat: c.dibuat, now: c.now, teks: t, topik_id: top.id, perangkat: c.perangkat });
    db.prepare("UPDATE topik SET status = 'selesai', selesai = ? WHERE id = ?").run(c.now, top.id); jadiArti(db, top, t, c);
    const inc = db.prepare('INSERT INTO penghitung(bidang, n) VALUES (?, 1) ON CONFLICT(bidang) DO UPDATE SET n = n + 1');
    inc.run(''); for (const b of JSON.parse(top.bidang)) inc.run(b);                        // total sekali; tiap bidang topik sekali
    emit(db, 'topik', topikOut(db.prepare('SELECT * FROM topik WHERE id = ?').get(top.id)), c.now);
    emit(db, 'penghitung', penghitung(db), c.now);
    return R('diterima', 'ok', 'Topik selesai.');
  },
  /** Tong sampah di web (25 Des): hapus LUNAK {topik_id, masalah, alasan?}. Judulnya tetap tercatat, jadi tidak diusulkan lagi; alasannya menjadi bahan usulan berikutnya (#135). Kiriman lama tanpa alasan tetap diterima. */
  hapus_topik(db, it, c) {
    const t = db.prepare('SELECT * FROM topik WHERE id = ?').get(String(it.isi?.topik_id ?? ''));
    if (!t) return R('ditolak', 'topik_tidak_ditemukan', 'Topik tidak ditemukan.');
    if (t.status === 'selesai') return R('duplikat', 'sudah_selesai', 'Topik ini sudah selesai.');
    if (t.status === 'ditahan') return R('duplikat', 'sudah_dihapus', 'Topik ini sudah dihapus.');
    const sebab = it.isi?.masalah ?? null; if (sebab !== null && !Object.hasOwn(ALASAN_HAPUS, sebab)) return BAD('Alasan menghapus tidak dikenal.');
    const { a, err } = alasanOf(it.isi?.alasan); if (err) return err; const baru = { status: 'ditahan', dihapus: c.dibuat, hapus_sebab: sebab, hapus_alasan: a };
    db.prepare("UPDATE topik SET status = 'ditahan', dihapus = ?, hapus_sebab = ?, hapus_alasan = ?, hapus_versi = ? WHERE id = ?").run(c.dibuat, sebab, a, versiUsulan(db, t.judul), t.id); emit(db, 'topik', topikOut({ ...t, ...baru }), c.now);
    return R('diterima', 'ok', 'Topik dipindah ke Arsip.');
  },
  pulihkan_topik(db, it, c) {
    const t = db.prepare('SELECT * FROM topik WHERE id = ?').get(String(it.isi?.topik_id ?? ''));
    if (!t) return R('ditolak', 'topik_tidak_ditemukan', 'Topik tidak ditemukan.');
    if (t.status !== 'ditahan') return R('duplikat', 'tidak_dihapus', 'Topik ini tidak sedang dihapus.');
    hidupkanTopik(db, t, c.now);
    return R('diterima', 'ok', 'Topik kembali ke Learning List.');
  },
  tambah_topik(db, it, c) {
    const j = cleanText(it.isi?.judul);
    if (j === null || !j.trim() || codePoints(j.trim()) > LIMITS.judulChars) return BAD('Judul tidak valid.');
    const bd = bidangOf(it.isi?.bidang); if (bd.err) return bd.err; const b = pilahTopik(db, j.trim(), bd.b);   // nama yang sudah diganti atau dihapus tidak muncul lagi lewat paket baru
    const m = metaOf(it.isi); if (m.err) return m.err;
    const ds = deskripsiOf(it.isi?.deskripsi); if (ds.err) return ds.err;
    const key = judulKey(j); const ada = db.prepare('SELECT * FROM topik WHERE kunci = ?').get(key);
    if (ada) {                                                                              // spek 4.4: judul sama disatukan, bidang ditambahkan; deskripsi diisi bila topik lama belum punya
      hidupkanTopik(db, ada, c.now); tambahCalon(db, ada, b.calon);
      const gab = [...new Set([...JSON.parse(ada.bidang), ...b.ada])]; const isiDesk = !ada.deskripsi && ds.d;
      if (gab.length !== JSON.parse(ada.bidang).length || isiDesk) {
        db.prepare('UPDATE topik SET bidang = ?, deskripsi = ? WHERE id = ?').run(JSON.stringify(gab), isiDesk ? ds.d : ada.deskripsi, ada.id);
        emit(db, 'topik', topikOut(db.prepare('SELECT * FROM topik WHERE id = ?').get(ada.id)), c.now);
      }
      return R('diterima', 'digabung', 'Topik sudah ada; bidang digabungkan.', { topik_id: ada.id });
    }
    const id = it.id; const kunci = crypto.randomInt(0, 2 ** 47) / 2 ** 47;   // kontrak A3.3: topik baru ber-id sama dengan id item (HP tak menampilkan dobel); kunci_acak CSPRNG, tetap selamanya
    db.prepare('INSERT INTO topik(id, judul, kunci, bidang, dibuat, kunci_acak, kategori, jenis, deskripsi, bidang_calon) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, j.trim(), key, JSON.stringify(b.ada), c.dibuat, kunci, m.kategori, m.jenis, ds.d, teksCalon(b.calon));
    emit(db, 'topik', topikOut(db.prepare('SELECT * FROM topik WHERE id = ?').get(id)), c.now);
    return R('diterima', 'ok', 'Topik ditambahkan.', { topik_id: id });
  },
  /** #140: ganti nama bidang {dari, jadi} di semua topik dan soal; bila nama barunya sudah ada, keduanya bergabung. */
  ubah_bidang(db, it, c) {
    const { b, err } = bidangOf([it.isi?.dari]); if (err) return err; const j = bidangOf([it.isi?.jadi]); if (j.err) return j.err;
    const n = gantiNama(db, b[0], j.b[0], c, alatBidang(db, c.now));
    return n === null ? R('duplikat', 'bidang_tidak_ditemukan', 'Bidang ini sudah tidak ada.') : R('diterima', 'ok', 'Bidang diganti.', { jumlah: n });
  },
  /** Deskripsi bidang {nama, teks} yang ditulis pemakai. Wajib berisi: bidang tanpa deskripsi tidak dibuat. */
  isi_bidang(db, it, c) {
    const { b, err } = bidangOf([it.isi?.nama]); if (err) return err; const t = cleanText(it.isi?.teks ?? '')?.trim(); if (t === undefined || codePoints(t) > BIDANG.artiHuruf) return BAD(`Deskripsi bidang paling panjang ${BIDANG.artiHuruf} karakter.`);
    const h = tulisArti(db, b[0], t, c, alatBidang(db, c.now)); if (h === 'kosong') return BAD('Tulis dulu deskripsi bidangnya.'); if (h === 'penuh') return R('ditolak', 'bidang_terlalu_banyak', `Bidang paling banyak ${BIDANG.artiMaks}.`);
    return R('diterima', h, h === 'usang' ? 'Ada perubahan yang lebih baru dari perangkat lain.' : 'Deskripsi disimpan.');
  },
  hapus_bidang(db, it, c) {
    const { b, err } = bidangOf([it.isi?.nama]); if (err) return err; const n = hapusBidang(db, b[0], c, alatBidang(db, c.now), it.id);
    return n === null ? R('duplikat', 'bidang_tidak_ditemukan', 'Bidang ini sudah tidak ada.') : R('diterima', 'ok', 'Bidang dihapus. Topiknya tetap ada.', { jumlah: n });
  },
  pulihkan_bidang(db, it, c) {
    const { b, err } = bidangOf([it.isi?.nama]); if (err) return err; const n = pulihkanBidang(db, b[0], c, alatBidang(db, c.now));
    return n === null ? R('duplikat', 'bidang_tidak_ditemukan', 'Bidang ini tidak sedang dihapus.') : R('diterima', 'ok', 'Bidang dikembalikan.', { jumlah: n });
  },
  jawaban_assessment(db, it, c) {
    const s = db.prepare('SELECT * FROM soal WHERE id = ?').get(String(it.isi?.soal_id ?? ''));
    if (!s) return R('ditolak', 'soal_tidak_ditemukan', 'Soal tidak ditemukan.');
    if (s.status === 'dijawab') return R('ditolak', 'soal_sudah_dijawab', 'Soal ini sudah dijawab.', { asli: { jawaban_id: s.jawaban_id } });
    if (s.tipe === 'kuis') return R('ditolak', 'tipe_salah', 'Soal kuis dijawab lewat sesi kuis.');                 // putaran 19
    const { t, err } = teksOf(it.isi?.teks); if (err) return err;
    addRaw(db, { id: it.id, jenis: 'jawaban_assessment', dibuat: c.dibuat, now: c.now, teks: t, soal_id: s.id, perangkat: c.perangkat });
    db.prepare("UPDATE soal SET status = 'dijawab', jawaban_id = ? WHERE id = ?").run(it.id, s.id);
    emit(db, 'soal', soalOut(db.prepare('SELECT * FROM soal WHERE id = ?').get(s.id)), c.now); hasilSoal(db, s, c.now);
    return R('diterima', 'ok', 'Jawaban tersimpan.');
  },
  baca_inbox(db, it, c) {
    const i = db.prepare('SELECT * FROM inbox WHERE id = ?').get(String(it.isi?.inbox_id ?? ''));
    if (!i) return R('ditolak', 'tidak_ditemukan', 'Pemberitahuan tidak ditemukan.');
    if (!i.dibaca) { db.prepare('UPDATE inbox SET dibaca = ? WHERE id = ?').run(c.now, i.id); emit(db, 'inbox', inboxOut({ ...i, dibaca: c.now }), c.now); }
    return R('diterima', 'ok', 'Ditandai sudah dibaca.');
  },
  /** Hapus satu pesan Inbox. Jenis peristiwanya sendiri, karena aplikasi lama akan menampilkan pesan kosong bila memakai `inbox`. Pertanyaan di paket yang dihapus tidak ditawarkan lagi. Idempoten. */
  hapus_inbox(db, it, c) {
    const id = String(it.isi?.inbox_id ?? ''); if (db.prepare('DELETE FROM inbox WHERE id = ?').run(id).changes) emit(db, 'inbox_hapus', { id }, c.now);
    return R('diterima', 'ok', 'Pesan dihapus.');
  },
  /** Tandai semua pemberitahuan sudah dibaca (eksekusi biasa 11 Des: satu item 5 Des tertinggal belum dibaca karena klien menandai satu per satu). Idempoten; tiap item memancarkan peristiwa `inbox`. */
  baca_inbox_semua(db, it, c) {
    const sampai = Date.parse(it.isi?.sampai ?? '');   // web menyebut pesan terbaru yang terlihat: yang datang selama ia luring tetap belum dibaca
    const baris = db.prepare('SELECT * FROM inbox WHERE (dibaca IS NULL OR dibaca = 0) AND waktu <= ?').all(Number.isFinite(sampai) ? sampai : Number.MAX_SAFE_INTEGER);
    for (const i of baris) { db.prepare('UPDATE inbox SET dibaca = ? WHERE id = ?').run(c.now, i.id); emit(db, 'inbox', inboxOut({ ...i, dibaca: c.now }), c.now); }
    return R('diterima', 'ok', 'Semua pemberitahuan ditandai sudah dibaca.', { jumlah: baris.length });
  },
  umpan_balik(db, it, c) {
    const { t, err } = teksOf(it.isi?.teks); if (err) return err;
    // putaran 19 (19.2.5): lapor soal bermasalah. soal_id opsional; soal berstatus `ditahan` keluar dari bank (tidak dihapus).
    // Laporan soal disimpan bersama soalnya di akun ini (dibaca tinjauan malam); yang diteruskan ke konsol hanya alasannya, karena soalnya memuat potongan catatan.
    let ditahan = false;
    if (it.isi?.soal_id !== undefined && it.isi?.soal_id !== null) {
      const s = db.prepare('SELECT * FROM soal WHERE id = ?').get(String(it.isi.soal_id));
      if (!s) return R('ditolak', 'soal_tidak_ditemukan', 'Soal tidak ditemukan.');
      const alasan = /^soal ini bermasalah\.?$/i.test(t.trim()) ? null : t.trim(); c.feedback?.({ teks: beritaLaporan('soal', null, alasan) });
      catatLaporan(db, { jenis: 'soal', hasil_id: s.id, alasan, potret: { pertanyaan: s.pertanyaan, pilihan: s.pilihan ? JSON.parse(s.pilihan) : null, tipe: s.tipe } }, c.now);
      ditahan = s.status === 'antre'; terapkanLaporan(db, { jenis: 'soal', ref: s.id }, c.now, alat(db, c.now));
      if (db.prepare("UPDATE hasil SET status = 'dilaporkan' WHERE jenis = 'soal' AND ref = ? AND status <> 'dilaporkan'").run(s.id).changes) pancarHasil(db, 'soal', s.id, c.now);
    } else c.feedback?.({ teks: t.slice(0, 2000), versi_app: typeof it.isi?.versi_app === 'string' ? it.isi.versi_app.slice(0, 40) : null });
    return R('diterima', 'ok', ditahan ? 'Terima kasih; soal itu dikeluarkan dari bank.' : 'Terima kasih, masukanmu terkirim.');
  },
  /** #102: laporkan satu hasil AI {jenis, ref, masalah?, alasan?}. Laporan kedua untuk hasil yang sama diabaikan. */
  lapor_hasil(db, it, c) {
    const jenis = String(it.isi?.jenis ?? ''), ref = String(it.isi?.ref ?? '').slice(0, 64); if (!JENIS_HASIL.includes(jenis) || !ref) return BAD('Jenis hasil tidak dikenal.');
    const masalah = it.isi?.masalah ?? null; if (masalah !== null && !masalahSah(jenis, masalah)) return BAD('Tanda masalah tidak dikenal.');
    const { a: alasan, err } = alasanOf(it.isi?.alasan); if (err) return err;
    const h = db.prepare('SELECT * FROM hasil WHERE jenis = ? AND ref = ?').get(jenis, ref); const potret = potretHasil(db, jenis, ref, h); if (!potret) return R('ditolak', 'tidak_ditemukan', 'Hasil ini tidak ditemukan.');
    const lama = db.prepare('SELECT dibatalkan FROM laporan WHERE jenis = ? AND hasil_id = ?').get(jenis, ref);
    if (lama && !lama.dibatalkan) return R('duplikat', 'sudah_dilaporkan', 'Hasil ini sudah dilaporkan.');
    if (lama) db.prepare('DELETE FROM laporan WHERE jenis = ? AND hasil_id = ?').run(jenis, ref);
    catatLaporan(db, { jenis, hasil_id: ref, masalah, alasan, potret }, c.now); c.feedback?.({ teks: beritaLaporan(jenis, masalah, alasan) });
    terapkanLaporan(db, { jenis, ref, h }, c.now, alat(db, c.now));
    db.prepare("UPDATE hasil SET status = 'dilaporkan' WHERE jenis = ? AND ref = ?").run(jenis, ref); pancarHasil(db, jenis, ref, c.now);
    return R('diterima', 'ok', 'Terima kasih, hasil ini disisihkan.');
  },
  batal_lapor(db, it, c) {
    const jenis = String(it.isi?.jenis ?? ''), ref = String(it.isi?.ref ?? '').slice(0, 64);
    const l = JENIS_HASIL.includes(jenis) ? db.prepare('SELECT * FROM laporan WHERE jenis = ? AND hasil_id = ? AND dibatalkan IS NULL').get(jenis, ref) : null; if (!l) return R('duplikat', 'tidak_dilaporkan', 'Hasil ini tidak sedang dilaporkan.');
    let potret = null; try { potret = JSON.parse(l.potret); } catch { /* terpotong */ }
    const tolak = batalkanLaporan(db, { jenis, ref, h: db.prepare('SELECT * FROM hasil WHERE jenis = ? AND ref = ?').get(jenis, ref), potret }, c.now, alat(db, c.now));
    if (tolak) return R('ditolak', tolak, tolak === 'sudah_diganti' ? 'Hasil ini sudah dikerjakan ulang, jadi laporannya tidak bisa dibatalkan.' : 'Hasil ini tidak ditemukan.');
    db.prepare('UPDATE laporan SET dibatalkan = ? WHERE jenis = ? AND hasil_id = ?').run(c.now, jenis, ref);
    db.prepare("UPDATE hasil SET status = 'baru' WHERE jenis = ? AND ref = ?").run(jenis, ref); pancarHasil(db, jenis, ref, c.now);
    return R('diterima', 'ok', 'Laporan dibatalkan.');
  },
  sesi_kuis: (db, it, c) => sesiKuisHandler(db, it, c),
  hapus_raw(db, it, c) {                                                                    // putaran 19 (19.7b i): hapus LUNAK; isi Raw tidak pernah diubah
    const r = db.prepare('SELECT id, dihapus FROM raw WHERE id = ?').get(String(it.isi?.raw_id ?? ''));
    if (!r) return R('ditolak', 'tidak_ditemukan', 'Entri Raw tidak ditemukan.');
    if (r.dihapus) return R('duplikat', 'sudah_dihapus', 'Entri ini sudah dihapus.');
    db.prepare('UPDATE raw SET dihapus = ? WHERE id = ?').run(c.now, r.id);
    const terdampak = rambatkanHapus(db, r.id, c.now);
    return R('diterima', 'ok', 'Entri dihapus dari Raw, bahan soal, dan rasio.', { polished_terdampak: terdampak });
  },
  edit_polished(db, it, c) {                                                                // putaran 19 (19.7b ii): diubah pemilik; Cecilia tidak menimpanya
    const n = db.prepare('SELECT * FROM polished_node WHERE id = ?').get(String(it.isi?.id ?? ''));
    if (!n) return R('ditolak', 'tidak_ditemukan', 'Catatan Polished tidak ditemukan.');
    const { t, err } = teksOf(it.isi?.teks); if (err) return err;
    let judul = n.judul;
    if (it.isi?.judul !== undefined && it.isi?.judul !== null) { const j = cleanText(String(it.isi.judul))?.trim(); if (!j || codePoints(j) > 120) return BAD('Judul tidak valid (1–120 karakter).'); judul = j; }
    if (c.dibuat < (n.diubah_manual || 0)) return R('diterima', 'usang', 'Ada perubahan yang lebih baru dari perangkat lain.');
    db.prepare('UPDATE polished_node SET judul = ?, teks = ?, diubah = ?, diubah_manual = ? WHERE id = ?').run(judul, t.trim(), c.now, c.dibuat, n.id);
    return R('diterima', 'ok', 'Catatan diperbarui.');
  },
  ubah_pengaturan(db, it, c) {
    const v = it.isi || {}; const set = {};
    if (v.jumlah_tampil !== undefined) { const n = v.jumlah_tampil; if (!Number.isInteger(n) || n < LIMITS.jumlahTampil[0] || n > LIMITS.jumlahTampil[1]) return BAD('jumlah_tampil harus 1 sampai 50.'); set.jumlah_tampil = n; }
    if (v.mode_fokus !== undefined) { if (typeof v.mode_fokus !== 'boolean') return BAD('mode_fokus harus true atau false.'); set.mode_fokus = v.mode_fokus; }
    if (v.fokus_bidang !== undefined) { const { b, err } = bidangOf(v.fokus_bidang); if (err) return err; set.fokus_bidang = b; }
    if (v.izin_rangkuman !== undefined) { if (typeof v.izin_rangkuman !== 'boolean') return BAD('izin_rangkuman harus true atau false.'); set.izin_rangkuman = v.izin_rangkuman; }
    if (v.izin_developer !== undefined) { if (typeof v.izin_developer !== 'boolean') return BAD('izin_developer harus true atau false.'); set.izin_developer = v.izin_developer; }
    if (!Object.keys(set).length) return v.judul_di_konsol !== undefined ? R('diterima', 'usang', 'Pengaturan ini sudah tidak dipakai.') : BAD('Tidak ada pengaturan yang diubah.');
    let applied = 0;
    for (const [k, val] of Object.entries(set)) {                                           // terakhir-menang per bidang menurut `dibuat` (dijepit); seri = urutan tiba
      const cur = db.prepare('SELECT dibuat FROM pengaturan WHERE k = ?').get(k);
      if (cur && cur.dibuat > c.dibuat) continue;
      db.prepare('INSERT INTO pengaturan(k, v, dibuat) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, dibuat = excluded.dibuat').run(k, JSON.stringify(val), c.dibuat);
      applied++;
    }
    if (applied) emit(db, 'pengaturan', pengaturan(db), c.now);
    return applied ? R('diterima', 'ok', 'Pengaturan disimpan.') : R('diterima', 'usang', 'Ada perubahan yang lebih baru dari perangkat lain.');
  },
};

/** Butir yang gagal di server, per id: sesudah `gagalMaks` kali berturut-turut ditolak supaya tidak menyumbat antrean perangkat selamanya. */
const gagalBerulang = new Map();
/** Id butir yang datanya sudah tersimpan walau ingatan kirimnya sudah dipangkas (> 90 hari): duplikat, bukan galat (audit O11). */
function sudahTersimpan(db, it) {
  if (['hasil_belajar', 'selesai_topik', 'jawaban_assessment'].includes(it.jenis)) return db.prepare('SELECT 1 FROM raw WHERE id = ?').get(it.id) ? {} : null;
  if (it.jenis === 'sesi_kuis') return db.prepare('SELECT 1 FROM kuis_sesi WHERE id = ?').get(it.id) ? {} : null;
  if (it.jenis === 'tambah_topik') return db.prepare('SELECT 1 FROM topik WHERE id = ?').get(it.id) ? { topik_id: it.id } : null;
  return null;
}
/**
 * POST /sinkron/kirim. @returns {{status:number, body:object, galat?:{jenis:string, err:string}}}
 * opts.feedback(payload): dipanggil untuk umpan_balik (diteruskan ke wa-agent lewat kotak keluar).
 * Bila satu butir gagal karena galat server, hasil butir SEBELUMNYA tetap dikembalikan dan sisanya dibiarkan di antrean perangkat (urutan terjaga).
 */
export function kirim(uid, body, { now = Date.now(), perangkat = null, feedback = null } = {}) {
  const items = body?.items;
  if (!Array.isArray(items) || !items.length || items.length > LIMITS.items) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'items harus daftar berisi 1 sampai 50 butir.', rinci: {} } };
  const db = userDb(uid); const hasil = []; let galat = null;
  const ingat = (id, r) => { db.prepare('INSERT INTO kirim(id, hasil, at) VALUES (?, ?, ?)').run(id, JSON.stringify(r), now); return r; };   // hasil asli diingat (duplikat = hasil sama)
  for (const it of items) {
    const id = it?.id;
    if (!isUuid(id)) { hasil.push({ id: typeof id === 'string' ? id.slice(0, 64) : null, ...BAD('id harus uuid.') }); continue; }
    const lama = db.prepare('SELECT hasil FROM kirim WHERE id = ?').get(id);
    if (lama) { const h = JSON.parse(lama.hasil); hasil.push({ id, ...h, status: 'duplikat', asli_status: h.status }); continue; }
    try {
      const h = tx(db, () => {
        const dibuat = clampTime(it.dibuat, now);
        if (dibuat === null) return ingat(id, BAD('dibuat harus waktu ISO 8601.'));
        if (!it.isi || typeof it.isi !== 'object' || Array.isArray(it.isi)) return ingat(id, BAD('isi harus objek.'));
        if (!Object.hasOwn(HANDLERS, it.jenis)) return ingat(id, R('ditolak', 'jenis_tidak_dikenal', 'Jenis data tidak dikenal.'));
        const ada = sudahTersimpan(db, it); if (ada) return ingat(id, R('duplikat', 'sudah_tersimpan', 'Sudah tersimpan.', ada));
        return ingat(id, HANDLERS[it.jenis](db, it, { now, dibuat, perangkat, feedback }));
      });
      gagalBerulang.delete(id); hasil.push({ id, ...h });
    } catch (e) {
      galat = { jenis: String(it.jenis).slice(0, 30), err: ringkasGalat(e) }; const n = (gagalBerulang.get(id) || 0) + 1;
      if (gagalBerulang.size > 500) gagalBerulang.clear(); gagalBerulang.set(id, n);
      if (n >= RULES.gagalMaks) { gagalBerulang.delete(id); hasil.push({ id, ...ingat(id, R('ditolak', 'galat_server', 'Server gagal memproses butir ini. Isinya masih ada di perangkatmu.')) }); continue; }
      if (!hasil.length) throw e;
      break;
    }
  }
  return { status: 200, body: { hasil }, ...(galat ? { galat } : {}) };
}

// ---------- tarik ----------
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function dec(s) { try { const o = JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8')); return o && typeof o === 'object' ? o : null; } catch { return null; } }

/**
 * Keadaan penuh per halaman (potret): pengaturan dan penghitung, semua topik, soal aktif, Inbox, hasil AI. Halaman dilanjutkan dari KUNCI baris terakhir
 * (bukan lompatan OFFSET), jadi soal yang dijawab di tengah penarikan tidak membuat soal lain terlompati (audit O12).
 */
const BAGIAN = Object.freeze({
  kepala: { ambil: (db) => [{ id: 'k-pengaturan', jenis: 'pengaturan', data: pengaturan(db) }, { id: 'k-penghitung', jenis: 'penghitung', data: penghitung(db) }], utuh: true },
  topik: { sql: 'SELECT * FROM topik', kunci: ['dibuat', 'id'], bentuk: (t) => ({ id: 'k-topik-' + t.id, jenis: 'topik', data: topikOut(t) }) },
  soal: { sql: SOAL_JEJAK, dan: (kap) => soalWhere(kap.has('kuis')), kunci: ['tipe', 'jenis_assessment', 'urutan', 'id'], awalan: 's.', bentuk: (s) => ({ id: 'k-soal-' + s.id, jenis: 'soal', data: soalOutJejak(s) }) },
  inbox: { sql: 'SELECT * FROM inbox', kunci: ['waktu', 'id'], bentuk: (i) => ({ id: 'k-inbox-' + i.id, jenis: 'inbox', data: inboxOut(i) }) },
  hasil: { sql: 'SELECT * FROM hasil', kap: 'hasil', kunci: ['diubah', 'id'], bentuk: (h) => ({ id: 'k-hasil-' + h.id, jenis: 'hasil', data: hasilOut(h) }) },
});
const URUT_BAGIAN = Object.keys(BAGIAN);
function halamanPotret(db, now, { b, k }, n, kap) {
  const w = iso(now); const out = []; const beri = (x) => ({ out: out.map((e) => ({ ...e, waktu: w })), ...x });
  for (let i = URUT_BAGIAN.indexOf(b); i < URUT_BAGIAN.length; i++, k = null) {
    const g = BAGIAN[URUT_BAGIAN[i]]; if (g.kap && !kap.has(g.kap)) continue;
    if (out.length >= n) return beri({ b: URUT_BAGIAN[i], k: null });
    if (g.utuh) { out.push(...g.ambil(db)); continue; }
    const kol = g.kunci.map((x) => (g.awalan || '') + x); const di = [...(g.dan ? [g.dan(kap)] : []), ...(k ? [`(${kol.join(', ')}) > (${kol.map(() => '?').join(', ')})`] : [])];
    const rows = db.prepare(`${g.sql}${di.length ? ` WHERE ${di.join(' AND ')}` : ''} ORDER BY ${kol.join(', ')} LIMIT ?`).all(...(k || []), n - out.length + 1); const lebih = rows.length > n - out.length; if (lebih) rows.pop();
    out.push(...rows.map(g.bentuk)); if (lebih) return beri({ b: URUT_BAGIAN[i], k: g.kunci.map((x) => rows.at(-1)[x]) });
  }
  return beri({ habis: true });
}
/** Yang boleh sampai ke klien menurut kemampuannya; klien tanpa header menerima bentuk lama persis. */
function untukKlien(e, kap) {
  if (e.jenis === 'soal' && e.data?.tipe === 'kuis' && !kap.has('kuis')) return null;             // putaran 19: perangkat lama tidak menerima soal kuis
  if (e.jenis === 'soal' && soalLama({ tipe: e.data?.tipe, jenis_assessment: e.data?.jenis_assessment }) && e.data?.status === 'antre') return null;
  if (kap.has('hasil')) return e;
  if (e.jenis === 'hasil') return null;
  return e.jenis === 'topik' && e.data?.status === 'ditahan' ? { ...e, data: { ...e.data, status: 'antre', dihapus: undefined, hapus_sebab: undefined, hapus_alasan: undefined } } : e;   // aplikasi lama belum mengenal topik yang disisihkan
}
/** Kemampuan klien dari header `x-app-kap` (daftar dipisah koma, mis. "kuis,hierarki"). Klien tanpa header = perilaku lama. */
export const kapOf = (h) => new Set(String(h ?? '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean));

// -69 (putaran 4, RANCANGAN 132 B dan G): baca Raw milik akun sendiri, PER ENTRI (tidak digabung per hari).
// Hanya dua jenis Raw (hasil_belajar, jawaban_assessment); hari menurut WIB (zona akun ditunda, 132 G.4). Halaman dengan kursor.
export const RAW_JENIS = Object.freeze(['hasil_belajar', 'jawaban_assessment']);
/**
 * Raw yang boleh menjadi bahan soal dan catatan rapi: semua Hasil Belajar, dan jawaban assessment yang tidak salah. Jawaban yang belum diperiksa menunggu; yang bertentangan,
 * tidak menjawab, atau bukan jawaban tetap tersimpan di Raw, tetapi tidak dipakai sebagai kunci. Jawaban kuis hanya pilihan, jadi bukan bahan. `a` = nama tabel raw di kueri.
 */
export const bahanSah = (a) => `${a}.dihapus IS NULL AND (${a}.jenis = 'hasil_belajar' OR (${a}.jenis = 'jawaban_assessment' AND (NOT EXISTS (SELECT 1 FROM soal bs WHERE bs.id = ${a}.soal_id) AND ${a}.bahan IS NULL
  OR EXISTS (SELECT 1 FROM nilai bn WHERE bn.soal_id = ${a}.soal_id AND bn.status = 'ok' AND (bn.hasil IN ('tepat', 'kurang_lengkap') OR (bn.hasil IS NULL AND bn.nilai >= 50))))))`;
/** Putaran 19 (19.2b): jawaban kuis TERLIHAT di Raw (GET /v1/raw) tetapi bukan bahan Polished, soal, atau Knowledge Ratio (yang memakai RAW_JENIS). */
export const RAW_TAMPIL = Object.freeze([...RAW_JENIS, 'jawaban_kuis']);
const HARI = /^\d{4}-\d{2}-\d{2}$/;
/** GET /v1/raw?dari=&sampai=&kursor=&batas= */
export function bacaRaw(uid, { dari = '', sampai = '', kursor = '', batas } = {}) {
  const db = userDb(uid);
  for (const [k, v] of [['dari', dari], ['sampai', sampai]]) if (v && !HARI.test(v)) return { error: { http: 422, kode: 'validasi_gagal', pesan: `${k} harus YYYY-MM-DD.`, rinci: { [k]: 'format' } } };
  if (dari && sampai && dari > sampai) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'dari tidak boleh sesudah sampai.', rinci: {} } };
  let n = batas === undefined || batas === null || batas === '' ? RULES.tarikDefault : Number(batas);
  if (!Number.isInteger(n) || n < 1) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'batas harus bilangan bulat positif.', rinci: {} } };
  n = Math.min(n, RULES.tarikMax);
  let c = null; if (kursor) { c = dec(kursor); if (!c || !Number.isInteger(c.d) || typeof c.i !== 'string') return { error: { http: 400, kode: 'permintaan_salah', pesan: 'Kursor tidak dikenali.', rinci: {} } }; }
  const where = ['dihapus IS NULL', `jenis IN (${RAW_TAMPIL.map(() => '?').join(',')})`]; const args = [...RAW_TAMPIL];
  if (dari) { where.push('hari >= ?'); args.push(dari); }
  if (sampai) { where.push('hari <= ?'); args.push(sampai); }
  if (c) { where.push('(dibuat > ? OR (dibuat = ? AND id > ?))'); args.push(c.d, c.d, c.i); }
  const rows = db.prepare(`SELECT id, jenis, hari, dibuat, diterima, teks, topik_id, soal_id, sesi_id, tanya FROM raw WHERE ${where.join(' AND ')} ORDER BY dibuat, id LIMIT ?`).all(...args, n + 1);
  const page = rows.slice(0, n); const last = page[page.length - 1];
  return { status: 200, body: { entri: page.map((r) => ({ id: r.id, jenis: r.jenis, hari: r.hari, dibuat: iso(r.dibuat), diterima: iso(r.diterima), teks: r.teks, topik_id: r.topik_id ?? null, soal_id: r.soal_id ?? null,
    karakter: codePoints(r.teks), sumber: sumberRaw(db, r), nilai: nilaiRaw(db, r) })),
    ada_lagi: rows.length > n, kursor: last ? enc({ d: last.dibuat, i: last.id }) : (kursor || null) } };
}

// ---------- putaran 16 (RANCANGAN 173 I.3 dan I.5): sumber entri, nilai, dan data dashboard penilaian ----------
const sesiHitung = (db, id) => { const s = db.prepare('SELECT benar, salah FROM kuis_sesi WHERE id = ?').get(id); return { benar: s?.benar || 0, salah: s?.salah || 0 }; };
/** Asal satu entri Raw: butir learning list yang mana, atau jawaban atas soal yang mana. */
export function sumberRaw(db, r) {
  if (r.jenis === 'jawaban_kuis' && r.sesi_id) { const s = db.prepare('SELECT jenis_assessment, bidang FROM soal WHERE id = ?').get(r.soal_id); const k = sesiHitung(db, r.sesi_id); return { jenis: 'kuis', soal_id: r.soal_id, jenis_assessment: s?.jenis_assessment ?? 'recall', pertanyaan: `Sesi kuis: ${k.benar} benar, ${k.salah} salah`, bidang: s?.bidang ?? null, sesi_id: r.sesi_id, jumlah: k }; }   // #96
  if (r.jenis === 'jawaban_kuis') { const s = db.prepare('SELECT id, jenis_assessment, pertanyaan, bidang FROM soal WHERE id = ?').get(r.soal_id); return { jenis: 'kuis', soal_id: r.soal_id, ...(s ? { jenis_assessment: s.jenis_assessment, pertanyaan: s.pertanyaan, bidang: s.bidang } : {}) }; }   // putaran 19
  if (r.soal_id) { const s = db.prepare('SELECT id, jenis_assessment, pertanyaan FROM soal WHERE id = ?').get(r.soal_id); const nama = s && namaTambahan(s.jenis_assessment); return s ? { jenis: 'assessment', soal_id: s.id, jenis_assessment: s.jenis_assessment, ...(nama ? { jenis_nama: nama } : {}), pertanyaan: s.pertanyaan } : { jenis: 'assessment', soal_id: r.soal_id, ...(r.tanya ? { pertanyaan: r.tanya } : {}) }; }
  if (r.topik_id) { const t = db.prepare('SELECT id, judul, bidang FROM topik WHERE id = ?').get(r.topik_id); return t ? { jenis: 'learning_list', topik_id: t.id, judul: t.judul, bidang: JSON.parse(t.bidang) } : { jenis: 'learning_list', topik_id: r.topik_id, ...(r.tanya ? { judul: r.tanya } : {}) }; }
  return { jenis: 'bebas' };
}
/** Hasil pemeriksaan jawaban yang ditulis: satu dari lima, menurut kesesuaiannya dengan pertanyaan. */
export const HASIL_JAWAB = Object.freeze({ tepat: 'Tepat', kurang_lengkap: 'Kurang lengkap', bertentangan: 'Bertentangan', tidak_menjawab: 'Tidak menjawab', bukan_jawaban: 'Bukan jawaban' });
const hasilNilai = (v) => (v.hasil && HASIL_JAWAB[v.hasil] ? { hasil: v.hasil } : {}); const kritikNilai = (v) => (v.kritik ? { kritik: JSON.parse(v.kritik) } : {});
/** Penilaian satu entri. Hasil Belajar tidak dinilai: hanya jawaban atas soal. null bila belum diperiksa. */
export function nilaiRaw(db, r) {
  if (r.jenis === 'jawaban_kuis' && r.sesi_id) { const k = sesiHitung(db, r.sesi_id); return { jenis: 'kuis', benar: k.salah === 0, jumlah: k }; }   // #96: satu entri per sesi
  if (r.jenis === 'jawaban_kuis') { const k = db.prepare("SELECT benar FROM kuis_jawab WHERE soal_id = ? AND status = 'dijawab' ORDER BY rowid LIMIT 1").get(r.soal_id); return k ? { jenis: 'kuis', benar: !!k.benar } : null; }   // putaran 19: dihitung kode
  if (r.soal_id) { const v = db.prepare("SELECT nilai, catatan, rinci, hasil, kritik FROM nilai WHERE soal_id = ? AND status = 'ok'").get(r.soal_id); return v ? { jenis: 'assessment', nilai: v.nilai, catatan: v.catatan, ...hasilNilai(v), ...kritikNilai(v), ...(v.rinci ? { poin: JSON.parse(v.rinci) } : {}) } : null; }
  return null;
}
/** Bidang satu entri: dari topik learning list, atau dari sumber soal (jejak → Raw/Polished → topik). */
function bidangRaw(db, r, memo = new Map()) {
  if (memo.has(r.id)) return memo.get(r.id); memo.set(r.id, []);
  let out = [];
  if (r.topik_id) { const t = db.prepare('SELECT bidang FROM topik WHERE id = ?').get(r.topik_id); if (t) out = JSON.parse(t.bidang); }
  else if (r.soal_id) {
    const s = db.prepare('SELECT bidang FROM soal WHERE id = ?').get(r.soal_id); if (s?.bidang && s.bidang !== 'umum') { memo.set(r.id, [s.bidang]); return [s.bidang]; }
    const j = db.prepare("SELECT sumber FROM jejak WHERE item_id = ? AND jenis = 'soal'").get(r.soal_id); let ids = []; try { ids = JSON.parse(j?.sumber || '[]'); } catch { /* rusak */ }
    const raws = new Set();
    for (const id of ids) { let node = null; try { node = db.prepare('SELECT sumber FROM polished_node WHERE id = ?').get(String(id)); } catch { /* tabel belum ada */ } if (node) for (const x of JSON.parse(node.sumber)) raws.add(String(x)); else raws.add(String(id)); }
    for (const id of raws) { const w = db.prepare('SELECT id, topik_id, soal_id FROM raw WHERE id = ?').get(id); if (w && w.id !== r.id) out.push(...bidangRaw(db, w, memo)); }
  }
  out = [...new Set(out)]; memo.set(r.id, out); return out;
}
const statKar = (a) => (a.length ? { n: a.length, tertinggi: Math.max(...a), terendah: Math.min(...a), rata: Math.round(a.reduce((x, y) => x + y, 0) / a.length) } : { n: 0, tertinggi: null, terendah: null, rata: null });
const DIMENSI = Object.freeze(['pemahaman', 'kejelasan', 'artikulasi']);   // hanya bentuk jawaban untuk aplikasi lama; isinya selalu kosong
const hitungHasil = () => ({ ...Object.fromEntries(Object.keys(HASIL_JAWAB).map((k) => [k, 0])), benar: 0, salah: 0 });
/** Semua soal yang sudah dijawab beserta hasilnya; dipakai hitungan dan riwayat, jadi angkanya selalu sama dengan isinya. */
const JAWABAN_SQL = `SELECT w.id AS kunci, 'menulis' AS cara, s.id AS soal, w.dibuat AS t, w.teks AS jawaban, COALESCE(CASE WHEN v.status = 'ok' THEN v.hasil END, 'menunggu') AS hasil, NULL AS pilihan
      FROM soal s JOIN raw w ON w.id = s.jawaban_id AND w.dihapus IS NULL LEFT JOIN nilai v ON v.soal_id = s.id WHERE s.status = 'dijawab' AND s.tipe = 'essay' AND s.jenis_assessment NOT IN (${LAMA_SQL})
    UNION ALL SELECT k.sesi_id || ':' || k.no, 'memilih', k.soal_id, COALESCE(k.jawab_pada, q.selesai), NULL, CASE WHEN k.benar = 1 THEN 'benar' ELSE 'salah' END, k.pilihan
      FROM kuis_jawab k JOIN kuis_sesi q ON q.id = k.sesi_id JOIN soal s ON s.id = k.soal_id WHERE k.status = 'dijawab'`;
export function hitungJawaban(db) { const h = { ...hitungHasil(), menunggu: 0 }; for (const x of db.prepare(`SELECT hasil, COUNT(*) AS n FROM (${JAWABAN_SQL}) GROUP BY hasil`).all()) h[x.hasil] = x.n; return h; }
/** GET /v1/penilaian: data dashboard penilaian (hanya akun sendiri). Per entri: karakter dan bidang; ringkasan karakter 10/100/semua; hasil jawaban per bidang. */
export function penilaian(uid) {
  const db = userDb(uid); const memo = new Map(); const hasil = hitungJawaban(db); const kosong = Object.fromEntries(DIMENSI.map((d) => [d, null]));
  const rows = db.prepare(`SELECT id, jenis, hari, dibuat, teks, topik_id, soal_id FROM raw WHERE dihapus IS NULL AND jenis IN (${RAW_JENIS.map(() => '?').join(',')}) ORDER BY dibuat, id`).all(...RAW_JENIS);
  const entri = rows.map((r) => { const v = r.soal_id ? nilaiRaw(db, r) : null; return { id: r.id, jenis: r.jenis, hari: r.hari, dibuat: iso(r.dibuat), karakter: codePoints(r.teks), bidang: bidangRaw(db, r, memo), skor: null, nilai_kunci: v?.nilai ?? null, ...(v?.hasil ? { hasil: v.hasil } : {}), ...(r.topik_id ? { topik_id: r.topik_id } : {}) }; });
  const kar = entri.map((e) => e.karakter); const per = new Map();
  const tampil = namaTampil(db); const ambil = (nama) => { const b = tampil(nama); let x = per.get(b); if (!x) per.set(b, (x = { bidang: b, hasil_belajar: 0, jawaban: 0, karakter: [], kunci: [], hasil: hitungHasil() })); return x; };
  for (const e of entri) for (const b of (e.bidang.length ? new Set(e.bidang.map(tampil)) : ['(tanpa bidang)'])) { const x = ambil(b); if (e.jenis === 'hasil_belajar') x.hasil_belajar++; else x.jawaban++; x.karakter.push(e.karakter); if (Number.isFinite(e.nilai_kunci)) x.kunci.push(e.nilai_kunci); if (e.hasil) x.hasil[e.hasil]++; }
  for (const k of db.prepare("SELECT COALESCE(s.bidang, 'umum') AS bidang, SUM(k.benar) AS benar, COUNT(*) AS n FROM kuis_jawab k JOIN soal s ON s.id = k.soal_id WHERE k.status = 'dijawab' GROUP BY 1").all()) {
    const x = ambil(k.bidang === 'umum' ? '(tanpa bidang)' : k.bidang); const benar = k.benar || 0; x.hasil.benar += benar; x.hasil.salah += k.n - benar;
  }
  const avg = (a) => (a.length ? Number((a.reduce((p, q) => p + q, 0) / a.length).toFixed(2)) : null); const banyak = (x) => x.hasil_belajar + x.jawaban + x.hasil.benar + x.hasil.salah;
  const per_bidang = [...per.values()].sort((a, b) => banyak(b) - banyak(a)).map((x) => ({ bidang: x.bidang, hasil_belajar: x.hasil_belajar, jawaban: x.jawaban, karakter_rata: avg(x.karakter), skor_rata: kosong, nilai_kunci_rata: avg(x.kunci), hasil: x.hasil }));
  return { status: 200, body: { entri, per_topik: [], hasil, karakter: { semua: statKar(kar), akhir_10: statKar(kar.slice(-10)), akhir_100: statKar(kar.slice(-100)) }, per_bidang } };
}
/**
 * GET /v1/jawaban?kursor=&batas=&hasil=: tiap soal yang sudah dijawab, terbaru dulu, dengan pertanyaan, jawaban, hasil, poin, dan kritiknya. `hasil` menyaring: salah satu
 * HASIL_JAWAB, `benar`, `salah`, atau `menunggu` (belum diperiksa).
 */
export function jawabanSoal(uid, { kursor = '', batas, hasil = '' } = {}) {
  const db = userDb(uid); let n = batas === undefined || batas === null || batas === '' ? 20 : Number(batas); if (!Number.isInteger(n) || n < 1) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'batas harus bilangan bulat positif.', rinci: {} } }; n = Math.min(n, 50);
  if (hasil && !HASIL_JAWAB[hasil] && !['benar', 'salah', 'menunggu'].includes(hasil)) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'hasil tidak dikenal.', rinci: {} } };
  let c = null; if (kursor) { c = dec(kursor); if (!c || !Number.isInteger(c.t) || typeof c.i !== 'string') return { error: { http: 400, kode: 'permintaan_salah', pesan: 'Kursor tidak dikenali.', rinci: {} } }; }
  const rows = db.prepare(`SELECT * FROM (${JAWABAN_SQL})
    WHERE (? = '' OR hasil = ?) AND (? IS NULL OR t < ? OR (t = ? AND kunci < ?)) ORDER BY t DESC, kunci DESC LIMIT ?`).all(hasil, hasil, c?.t ?? null, c?.t ?? null, c?.t ?? null, c?.i ?? null, n + 1);
  const page = rows.slice(0, n), last = page.at(-1); const baca = db.prepare(`${SOAL_JEJAK} WHERE s.id = ?`), nl = db.prepare("SELECT hasil, kritik, rinci FROM nilai WHERE soal_id = ? AND status = 'ok'"); const J = (x) => { try { return JSON.parse(x); } catch { return null; } };
  const tampil = namaTampil(db); const butir = page.map((r) => {
    const s = baca.get(r.soal); const o = { id: r.kunci, soal_id: r.soal, cara: r.cara, jenis: s.tipe === 'kuis' && JENIS_ASSESSMENT.includes(s.jenis_assessment) ? 'kuis' : s.jenis_assessment, bidang: s.bidang && s.bidang !== 'umum' ? tampil(s.bidang) : null, waktu: iso(r.t), pertanyaan: s.pertanyaan, hasil: r.hasil }; const nama = namaTambahan(s.jenis_assessment); if (nama) o.jenis_nama = nama;
    if (r.cara === 'memilih') return { ...o, pilihan: J(s.pilihan), dipilih: r.pilihan, kunci: HURUF.includes(s.j_kunci) ? s.j_kunci : null };
    const v = r.hasil === 'menunggu' ? null : nl.get(r.soal); return { ...o, jawaban: r.jawaban, ...(v ? { poin: J(v.rinci) || [], kritik: J(v.kritik) || {} } : {}) };
  });
  return { status: 200, body: { butir, ada_lagi: rows.length > n, kursor: last ? enc({ t: last.t, i: last.kunci }) : (kursor || null) } };
}

/** GET /sinkron/tarik?kursor=&batas= . `potret` {awal, akhir} hanya ada pada tarikan penuh: klien membuang yang tidak ada di potret (audit O13). */
export function tarik(uid, { kursor = '', batas, kap = new Set() } = {}, now = Date.now()) {
  const db = userDb(uid);
  let n = batas === undefined || batas === '' ? RULES.tarikDefault : Number(batas);
  if (!Number.isInteger(n) || n < 1) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'batas harus bilangan bulat positif.', rinci: {} } };
  n = Math.min(n, RULES.tarikMax);
  const awal = !kursor; const c = awal ? { m: 's', s: maxSeq(db), b: URUT_BAGIAN[0], k: null } : dec(kursor);
  if (!c || !['s', 'e'].includes(c.m) || !Number.isInteger(c.s) || c.s < 0) return { error: { http: 400, kode: 'permintaan_salah', pesan: 'Kursor tidak dikenali.', rinci: {} } };
  const potretSah = c.m === 'e' || (URUT_BAGIAN.includes(c.b) && (c.k === null || (Array.isArray(c.k) && c.k.length === (BAGIAN[c.b].kunci?.length ?? -1) && c.k.every((x) => typeof x === 'string' || typeof x === 'number'))));
  if (c.s < minKept(db) || !potretSah) return { error: { http: 410, kode: 'kursor_kedaluwarsa', pesan: 'Data perlu dimuat ulang penuh.', rinci: {} } };   // termasuk kursor potret bentuk lama: mulai lagi dari awal
  const saring = (a) => a.map((e) => untukKlien(e, kap)).filter(Boolean);
  if (c.m === 's') {                                                                        // keadaan penuh bertahap; sesudahnya putar ulang peristiwa sejak awal potret
    const h = halamanPotret(db, now, c, n, kap);
    if (!h.habis) return { status: 200, body: { kursor: enc({ m: 's', s: c.s, b: h.b, k: h.k }), ada_lagi: true, peristiwa: saring(h.out), potret: { awal, akhir: false } } };
    return { status: 200, body: { kursor: enc({ m: 'e', s: c.s }), ada_lagi: maxSeq(db) > c.s, peristiwa: saring(h.out), potret: { awal, akhir: true } } };
  }
  const rows = db.prepare('SELECT * FROM peristiwa WHERE seq > ? ORDER BY seq LIMIT ?').all(c.s, n + 1);
  const page = rows.slice(0, n); const last = page.length ? page[page.length - 1].seq : c.s;
  return { status: 200, body: { kursor: enc({ m: 'e', s: last }), ada_lagi: rows.length > n, peristiwa: saring(page.map((r) => ({ id: 'p' + r.seq, jenis: r.jenis, waktu: iso(r.waktu), data: JSON.parse(r.data) }))) } };
}

/** Suruh semua perangkat akun ini memuat ulang penuh. Titik pangkas melewati peristiwa terakhir, jadi perangkat yang sudah paling baru pun mendapat 410. */
export function muatUlangPenuh(uid, now = Date.now()) {
  const db = userDb(uid);
  return tx(db, () => {
    const s = Math.max(Number(emit(db, 'muat_ulang', {}, now).lastInsertRowid), minKept(db));
    db.prepare('DELETE FROM peristiwa WHERE seq <= ?').run(s); db.prepare("INSERT INTO meta(k, v) VALUES ('pangkas_sampai', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(String(s)); return s;
  });
}

/** Orang ini mengizinkan developer membaca isi datanya di konsol? Dibaca dari basis data tiap kali ditanya. */
export const izinDeveloper = (db) => { try { return JSON.parse(db.prepare("SELECT v FROM pengaturan WHERE k = 'izin_developer'").get()?.v ?? 'false') === true; } catch { return false; } };

/** Pangkas peristiwa dan ingatan id kirim > 90 hari. Kursor yang menunjuk sebelum titik pangkas mendapat 410. */
export function pruneUser(uid, now = Date.now()) {
  const db = userDb(uid); const cut = now - RULES.keepMs;
  return tx(db, () => {
    const gone = db.prepare('SELECT MAX(seq) AS s FROM peristiwa WHERE waktu < ?').get(cut).s;
    if (gone) { db.prepare('DELETE FROM peristiwa WHERE seq <= ?').run(gone); db.prepare("INSERT INTO meta(k, v) VALUES ('pangkas_sampai', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(String(gone)); }
    db.prepare('DELETE FROM kirim WHERE at < ?').run(cut);
    db.prepare('DELETE FROM ai_contoh WHERE waktu < ?').run(now - 7 * 86400_000);              // #80: contoh yang ditolak hanya untuk diperiksa, paling lama 7 hari
    db.prepare("DELETE FROM manual_ll WHERE status IN ('ditambahkan', 'batal') AND diubah < ?").run(now - 30 * 86400_000);   // putaran 19 (19.3.4)
    db.prepare('DELETE FROM hasil WHERE diubah < ?').run(cut);                                   // #102: entri hasil 90 hari, paling banyak 300 per jenis; laporannya tetap
    for (const j of JENIS_HASIL) db.prepare('DELETE FROM hasil WHERE jenis = ? AND id NOT IN (SELECT id FROM hasil WHERE jenis = ? ORDER BY diubah DESC, id DESC LIMIT ?)').run(j, j, RULES.hasilMaks);
    return gone || 0;
  });
}
// ---------- #48: perbaikan data tanpa menghapus (dipanggil rawat-data.js atas permintaan pemilik) ----------
/** Sisihkan soal yang rusak atau kehilangan catatan asalnya; perangkat ikut diberi tahu. @returns {number} */
export function sisihkanSoal(uid, ids, now = Date.now()) {
  const db = userDb(uid); return tx(db, () => { let n = 0; for (const id of ids) { const s = db.prepare("SELECT * FROM soal WHERE id = ? AND status = 'antre'").get(String(id)); if (!s) continue; db.prepare("UPDATE soal SET status = 'ditahan' WHERE id = ?").run(s.id); emit(db, 'soal', soalOut({ ...s, status: 'ditahan' }), now); n++; } return n; });
}
/** Ganti kalimat pertanyaan satu soal yang masih menunggu; pilihan, kunci, dan jejaknya tetap, dan perangkat ikut diberi tahu. @returns {number} */
export function gantiPertanyaan(uid, id, teks, now = Date.now()) {
  const db = userDb(uid); return tx(db, () => { const n = db.prepare("UPDATE soal SET pertanyaan = ? WHERE id = ? AND status = 'antre'").run(String(teks).slice(0, 4000), String(id)).changes; if (n) emit(db, 'soal', soalOutJejak(db.prepare(`${SOAL_JEJAK} WHERE s.id = ?`).get(String(id))), now); return Number(n); });
}
/** Gabungkan topik kembar ke topik pertamanya (bidang dan deskripsi ikut), lalu sisihkan kembarannya. `inti(judul)` = kunci pembanding. @returns {number} */
export function gabungTopik(uid, inti, now = Date.now()) {
  const db = userDb(uid); return tx(db, () => {
    const utama = new Map(); let n = 0;
    for (const t of db.prepare("SELECT * FROM topik WHERE status = 'antre' ORDER BY dibuat, id").all()) {
      const k = inti(t.judul); const a = utama.get(k); if (!a) { utama.set(k, t); continue; }
      a.bidang = JSON.stringify([...new Set([...JSON.parse(a.bidang), ...JSON.parse(t.bidang)])]); a.deskripsi ||= t.deskripsi;
      db.prepare('UPDATE topik SET bidang = ?, deskripsi = ? WHERE id = ?').run(a.bidang, a.deskripsi, a.id); db.prepare("UPDATE topik SET status = 'ditahan' WHERE id = ?").run(t.id);
      emit(db, 'topik', topikOut(a), now); emit(db, 'topik', topikOut({ ...t, status: 'ditahan' }), now); n++;
    }
    return n;
  });
}
/** Audit O25: Raw yang sudah dihapus pengguna > 30 hari benar-benar dibuang beserta nilai dan versi catatan yang hanya berasal darinya. Hanya dipanggil bila saklar `buang_raw` nyala. */
export function buangTerhapus(uid, now = Date.now()) {
  const db = userDb(uid); const batas = now - RULES.buangRawMs;
  return tx(db, () => {
    const ids = db.prepare('SELECT id FROM raw WHERE dihapus IS NOT NULL AND dihapus < ?').all(batas).map((r) => r.id);
    for (const id of ids) { db.prepare('DELETE FROM nilai_hasil WHERE raw_id = ?').run(id); db.prepare('DELETE FROM raw WHERE id = ?').run(id); }
    const n = db.prepare("DELETE FROM polished_versi WHERE sebab = 'sumber-dihapus' AND waktu < ?").run(batas).changes;
    return { raw: ids.length, versi: n };
  });
}
