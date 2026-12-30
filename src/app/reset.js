// Reset per bagian, dan membatalkannya sampai tujuh hari. Yang dihapus disalin dulu ke data/batal/<uid>/<id>/, baru dibuang dari basis data akun; penyapu harian
// menghapus salinan yang lewat waktu. Pendaftaran dan perangkat tidak pernah disentuh.
// Tabel baru yang menyimpan isi pemakai ikut terbawa Reset akun dengan sendirinya; yang harus selamat ditulis di TETAP.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tx, snapshot, openDb } from './db.js';
import { arsipkan, muatUlangPenuh, naikAngkatan, bahanSah, userDb, userDbFile } from './sync.js';
import { nodeDb } from './kerja.js';
import { sapuDb } from './sapuan.js';
import { soalDb } from './soal.js';
import { tanyaBidang } from './bidang.js';
import { berkasPaket } from './paket.js';
import { bacaanDir, titipDir } from './bacaan.js';
import { audioDir } from './audio.js';
import { tulisGrafSatu } from './graf-ringkas.js';
import { iso, judulKey } from './rules.js';

export const RESET = Object.freeze({ batalMs: 7 * 86400_000, sisaDisk: 300 * 1024 * 1024 });
const ERR = (http, kode, pesan) => ({ error: { http, kode, pesan, rinci: {} } });
const TIDAK_ADA = 'Reset ini sudah tidak bisa dibatalkan.';
export const batalDir = () => path.resolve(process.env.BATAL_DIR || path.join(path.resolve(process.env.USERS_DIR || 'data/users'), '..', 'batal'));
const folder = (uid, id = '') => path.join(batalDir(), uid, id);
const J = (t, d = []) => { try { return JSON.parse(t) ?? d; } catch { return d; } };

/** `lagi` = yang terjadi sesudahnya, `kata` = yang harus diketik dulu. */
export const BAGIAN = Object.freeze({
  penilaian: { nama: 'Penilaian', lagi: 'Soal yang belum dijawab tetap ada. AI membuat soal baru dari catatanmu. Jawaban yang kamu tulis tetap ada di Raw.' },
  bidang: { nama: 'Bidang', lagi: 'AI menanyakan lagi arti tiap bidang lewat Inbox. Learning List, Polished, dan soalnya tetap ada, tanpa bidang.' },
  learning: { nama: 'Learning List', lagi: 'AI membaca ulang semua catatanmu lalu mengirim pertanyaan baru ke Inbox.' },
  raw: { nama: 'Raw', kata: 'hapus raw', lagi: 'Tulisanmu tidak bisa dibuat lagi oleh AI. Catatan Polished tetap ada. Riwayat jawaban yang kamu tulis di Assessment ikut hilang.' },
  polished: { nama: 'Polished', lagi: 'AI menyusunnya lagi dari Raw yang masih ada. Suntinganmu sendiri tidak ikut kembali.' },
  akun: { nama: 'Akun', kata: 'reset akun', lagi: 'Semua mulai dari kosong. Kamu tetap terdaftar dan tetap masuk. Berkas Bacaan dan Audio tetap ada, kecuali kamu centang.' },
});
export const NAMA_BERKAS = Object.freeze({ bacaan: 'Bacaan', audio: 'Audio' });

const ada = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const n = (db, q, ...a) => { const t = /FROM (\w+)/.exec(q)[1]; return ada(db, t) ? Number(Object.values(db.prepare(q).get(...a))[0] || 0) : 0; };
/** Basis data akun dengan semua tabel yang dibuat saat pertama dipakai. */
const buka = (uid) => { nodeDb(uid); sapuDb(uid); soalDb(uid); return userDb(uid); };

/** Yang akan hilang bila bagian ini direset sekarang. @returns {{nama:string, n:number, byte?:number}[]} */
function hitung(db, bagian, { bacaan = false, audio = false } = {}) {
  const butir = {
    penilaian: () => [['Soal yang sudah dijawab', n(db, "SELECT COUNT(*) FROM soal WHERE status = 'dijawab'")], ['Hasil dan kritik', n(db, "SELECT COUNT(*) FROM nilai WHERE status = 'ok'")], ['Sesi kuis', n(db, 'SELECT COUNT(*) FROM kuis_sesi')], ['Jadwal ulangan', n(db, 'SELECT COUNT(*) FROM ulang')]],
    bidang: () => [['Bidang', n(db, 'SELECT COUNT(*) FROM bidang_isi WHERE dihapus IS NULL')], ['Topik dan soal berbidang', n(db, "SELECT COUNT(*) FROM topik WHERE bidang <> '[]'") + n(db, "SELECT COUNT(*) FROM soal WHERE COALESCE(bidang, 'umum') <> 'umum'")], ['Bidang di Arsip', n(db, 'SELECT COUNT(*) FROM bidang_arsip')], ['Bidang fokus', J(db.prepare("SELECT v FROM pengaturan WHERE k = 'fokus_bidang'").get()?.v).length]],
    learning: () => [['Pertanyaan menunggu', n(db, "SELECT COUNT(*) FROM topik WHERE status = 'antre'")], ['Pertanyaan selesai', n(db, "SELECT COUNT(*) FROM topik WHERE status = 'selesai'")], ['Pertanyaan di Arsip', n(db, "SELECT COUNT(*) FROM topik WHERE status = 'ditahan'")], ['Usulan belum ditambahkan', n(db, 'SELECT COUNT(*) FROM adiksimba_usul WHERE dikirim IS NULL') + paketBelum(db).reduce((a, p) => a + (p.jumlah || 0), 0)]],
    raw: () => [['Tulisan', n(db, 'SELECT COUNT(*) FROM raw WHERE dihapus IS NULL')], ['Kata', n(db, 'SELECT SUM(kata) FROM raw WHERE dihapus IS NULL')], ['Di antaranya jawaban Assessment', n(db, "SELECT COUNT(*) FROM raw WHERE dihapus IS NULL AND jenis <> 'hasil_belajar'")]],
    polished: () => [['Catatan rapi', n(db, 'SELECT COUNT(*) FROM polished_node')], ['Di antaranya kamu sunting sendiri', n(db, 'SELECT COUNT(*) FROM polished_node WHERE diubah_manual IS NOT NULL')]],
    akun: () => [['Tulisan Raw', n(db, 'SELECT COUNT(*) FROM raw WHERE dihapus IS NULL')], ['Catatan Polished', n(db, 'SELECT COUNT(*) FROM polished_node')], ['Pertanyaan Learning List', n(db, 'SELECT COUNT(*) FROM topik')], ['Soal', n(db, "SELECT COUNT(*) FROM soal WHERE status <> 'ditahan'")], ['Bidang', n(db, 'SELECT COUNT(*) FROM bidang_isi WHERE dihapus IS NULL')], ['Materi Input Manual', n(db, 'SELECT COUNT(*) FROM manual_ll')], ['Debat', n(db, 'SELECT COUNT(*) FROM debat')], ['Pesan Inbox', n(db, 'SELECT COUNT(*) FROM inbox')],
      ...(bacaan ? [['Berkas Bacaan', ...isiBerkas(db, 'bacaan')]] : []), ...(audio ? [['Audio', ...isiBerkas(db, 'audio')]] : [])],
  };
  return butir[bagian]().map(([nama, jumlah, byte]) => ({ nama, n: jumlah, ...(byte === undefined ? {} : { byte }) }));
}
const isiBerkas = (db, t) => [n(db, `SELECT COUNT(*) FROM ${t}`), n(db, `SELECT SUM(ukuran) FROM ${t}`)];
const paketBelum = (db) => db.prepare("SELECT paket FROM inbox WHERE paket IS NOT NULL AND dibaca IS NULL AND judul LIKE 'Learning List%'").all().map((x) => J(x.paket, {}));
const bentuk = (db, bagian, pilih = {}) => { const hilang = hitung(db, bagian, pilih); const { nama, lagi, kata = null } = BAGIAN[bagian]; return { id: bagian, nama, hilang, kosong: hilang.every((x) => !x.n), lagi, kata }; };

// ---------- salinan untuk membatalkan ----------
const kolom = (db, skema, t) => db.prepare('SELECT name FROM pragma_table_info(?, ?)').all(t, skema).map((x) => x.name);
/** Alat satu reset: `hapus` menyalin baris lalu mencatatnya untuk dibuang, `simpan` menyalin nilai lama yang akan ditimpa. */
function alat(db) {
  const buang = [];
  return {
    hapus(t, di = '1', arg = []) { if (!ada(db, t)) return; const h = `batal.h_${t}`; if (db.prepare("SELECT 1 FROM batal.sqlite_master WHERE name = ?").get(`h_${t}`)) db.prepare(`INSERT INTO ${h} SELECT * FROM main.${t} WHERE ${di}`).run(...arg); else db.prepare(`CREATE TABLE ${h} AS SELECT * FROM main.${t} WHERE ${di}`).run(...arg); buang.push([t, di, arg]); },
    tanpaSalinan(t, di = '1') { if (ada(db, t)) buang.push([t, di, []]); },
    simpan(t, kol, di = '1') { db.exec(`CREATE TABLE batal.u_${t} AS SELECT ${kol.join(', ')} FROM main.${t} WHERE ${di}`); },
    buang: () => { for (const [t, di, arg] of buang) db.prepare(`DELETE FROM main.${t} WHERE ${di}`).run(...arg); },
  };
}
/** Indeks pencarian dibuang seluruhnya dan dibangun lagi saat pertama dicari: lebih cepat daripada menghapus baris satu per satu, dan tidak menyisakan teksnya. */
function buangIndeks(db) { for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'cari_%'").all()) db.exec(`DROP TRIGGER ${t.name}`); db.exec("DROP TABLE IF EXISTS cari_fts; DELETE FROM meta WHERE k = 'cari_v1'"); }

const TERJAWAB = "SELECT id FROM soal WHERE status = 'dijawab' OR asal IS NOT NULL";
/** Yang tidak ikut Reset akun: ingatan kiriman (supaya perangkat yang mengirim ulang tidak menghidupkan data lama), titik pangkas, dan yang diurus lewat centang. */
const TETAP = new Set(['kirim', 'peristiwa', 'meta', 'bacaan', 'bacaan_waktu', 'audio']);
/** Judul topik ditulis ke tulisannya, supaya Raw tetap menyebut pertanyaan yang dijawabnya. */
const ingatJudul = (db, di) => db.exec(`UPDATE raw SET tanya = (SELECT judul FROM topik t WHERE t.id = raw.topik_id) WHERE tanya IS NULL AND topik_id IN (SELECT id FROM topik WHERE ${di})`);

/** Tiap bagian: `salin` mencatat yang dihapus dan yang ditimpa, `ubah` menulis nilai barunya di transaksi yang sama dengan penghapusannya. */
const KERJA = {
  penilaian: {
    salin(db, a) {
      a.simpan('raw', ['id'], `jenis = 'jawaban_assessment' AND bahan IS NULL AND soal_id IN (${TERJAWAB}) AND id NOT IN (SELECT w.id FROM main.raw w WHERE ${bahanSah('w')})`);
      a.hapus('jejak', `jenis = 'soal' AND item_id IN (${TERJAWAB})`); a.hapus('ai_asal', `id IN (${TERJAWAB}) OR id LIKE 'nilai:%'`); a.hapus('hasil', "jenis IN ('soal', 'nilai')"); a.hapus('laporan', `jenis = 'nilai' OR (jenis = 'soal' AND hasil_id IN (${TERJAWAB}))`);
      for (const t of ['nilai', 'nilai_hasil', 'kuis_sesi', 'kuis_jawab', 'ulang', 'soal_cek']) a.hapus(t); a.hapus('raw', "jenis = 'jawaban_kuis'"); a.hapus('inbox', "judul = 'Hasil penilaian'"); a.hapus('ai_kerja', "tugas IN ('nilai', 'soal')"); a.hapus('soal', `id IN (${TERJAWAB})`); a.tanpaSalinan('meta', "k = 'ulang_hari'");
    },
    ubah(db) { db.exec(`UPDATE raw SET tanya = (SELECT pertanyaan FROM soal s WHERE s.id = raw.soal_id) WHERE jenis = 'jawaban_assessment' AND tanya IS NULL AND soal_id IN (${TERJAWAB}); UPDATE raw SET bahan = 0 WHERE id IN (SELECT id FROM batal.u_raw)`); },
    kembali(db) { db.exec('UPDATE main.raw SET bahan = NULL WHERE bahan = 0 AND id IN (SELECT id FROM batal.u_raw)'); },
  },
  bidang: {
    salin(db, a) {
      const tanya = db.prepare("SELECT nama FROM bidang_isi WHERE teks <> ''").all().map((x) => judulKey(tanyaBidang(x.nama))); this.di = `status = 'selesai' AND kunci IN (${tanya.map((x) => `'${x.replace(/'/g, "''")}'`).join(', ') || 'NULL'})`;
      a.simpan('topik', ['id', 'bidang', 'bidang_calon']); a.simpan('soal', ['id', 'bidang', 'bidang_calon']); for (const t of ['bidang_isi', 'bidang_nama', 'bidang_arsip']) a.hapus(t);
      a.hapus('pengaturan', "k IN ('fokus_bidang', 'mode_fokus')"); a.hapus('penghitung', "bidang <> ''"); a.hapus('topik', this.di);
    },
    /** Namanya menjadi calon lagi: tidak tampil sebagai bidang, tetapi AI menanyakan artinya. Pertanyaan arti yang lama ikut dibuang supaya bisa ditanyakan lagi. */
    ubah(db) {
      ingatJudul(db, this.di); const calon = (b, c) => { const l = [...new Set([...(Array.isArray(b) ? b : []), ...J(c)])]; return l.length ? JSON.stringify(l) : null; };
      const t = db.prepare("UPDATE topik SET bidang = '[]', bidang_calon = ? WHERE id = ?"); for (const x of db.prepare("SELECT id, bidang, bidang_calon FROM topik WHERE bidang <> '[]'").all()) t.run(calon(J(x.bidang), x.bidang_calon), x.id);
      const s = db.prepare("UPDATE soal SET bidang = 'umum', bidang_calon = ? WHERE id = ?"); for (const x of db.prepare("SELECT id, bidang, bidang_calon FROM soal WHERE COALESCE(bidang, 'umum') <> 'umum'").all()) s.run(calon([x.bidang], x.bidang_calon), x.id);
    },
    kembali(db) {
      for (const [t, kosong] of [['topik', "bidang = '[]'"], ['soal', "COALESCE(bidang, 'umum') = 'umum'"]]) db.exec(`UPDATE main.${t} SET (bidang, bidang_calon) = (SELECT u.bidang, u.bidang_calon FROM batal.u_${t} u WHERE u.id = main.${t}.id) WHERE ${kosong} AND id IN (SELECT id FROM batal.u_${t})`);
    },
  },
  learning: {
    salin(db, a) { a.hapus('penghitung'); a.hapus('adiksimba_usul'); a.hapus('adiksimba_cek'); a.hapus('inbox', "paket IS NOT NULL AND dibaca IS NULL AND judul LIKE 'Learning List%'"); a.hapus('hasil', "jenis = 'topik'"); a.hapus('laporan', "jenis = 'topik'"); a.hapus('jejak', "jenis = 'topik'"); a.hapus('ai_asal', "id IN (SELECT id FROM topik) OR tugas = 'adiksimba' AND id LIKE 'k%'"); a.hapus('ai_kerja', "tugas = 'adiksimba'"); a.hapus('topik'); a.tanpaSalinan('meta', "k = 'll_terakhir'"); },
    ubah(db) { ingatJudul(db, '1'); },
    paket: paketBelum,
  },
  raw: {
    salin(db, a) { a.simpan('polished_node', ['id', 'perlu_susun'], 'perlu_susun IS NOT NULL'); a.hapus('soal_cek', 'ref IN (SELECT id FROM raw)'); a.hapus('adiksimba_cek', "ruang = 'raw'"); a.hapus('nilai_hasil'); a.hapus('raw_pisah'); a.hapus('ai_kerja', "tugas = 'susun'"); a.hapus('raw'); },
    /** Catatan rapi yang sedang menunggu disusun ulang tidak lagi punya bahannya: dibiarkan seperti adanya, bukan dibuang. */
    ubah(db) { db.exec('UPDATE polished_node SET perlu_susun = NULL WHERE perlu_susun IS NOT NULL'); },
    kembali(db) { db.exec('UPDATE main.polished_node SET perlu_susun = (SELECT u.perlu_susun FROM batal.u_polished_node u WHERE u.id = main.polished_node.id) WHERE id IN (SELECT id FROM batal.u_polished_node)'); },
  },
  polished: {
    salin(db, a) { a.hapus('ai_asal', 'id IN (SELECT id FROM polished_node)'); a.hapus('soal_cek', 'ref IN (SELECT id FROM polished_node)'); a.hapus('adiksimba_cek', "ruang = 'polished'"); a.hapus('hasil', "jenis IN ('polished', 'hubungan')"); a.hapus('laporan', "jenis IN ('polished', 'hubungan')"); a.hapus('ai_kerja', "tugas = 'susun'"); for (const t of ['polished', 'polished_versi', 'polished_node']) a.hapus(t); },
    kembali: buangKembarannya,
  },
  akun: {
    salin(db, a, { bacaan, audio }) {
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'cari_fts%'").all()) if (!TETAP.has(name)) a.hapus(name);
      if (bacaan) { a.hapus('bacaan'); a.hapus('bacaan_waktu'); } if (audio) a.hapus('audio'); a.tanpaSalinan('meta', "k IN ('ll_terakhir', 'ulang_hari')");   // `rangkuman_terakhir` tetap: dari situ pekerja tahu ringkasan di Cecilia harus dicabut
    },
    kembali: buangKembarannya, paket: 'semua',
  },
};
/** Catatan rapi yang disusun AI sesudah reset dari bahan yang sama dengan catatan yang kembali: kembarannya, jadi disisihkan sebagai versi. Yang disunting pemakai tetap. */
function buangKembarannya(db, { waktu }, now) {
  if (!ada(db, 'polished_node')) return; const lama = new Set(db.prepare('SELECT id FROM batal.h_polished_node').all().map((x) => x.id)); const bahan = new Set(db.prepare('SELECT sumber FROM batal.h_polished_node').all().flatMap((x) => J(x.sumber).map(String)));
  for (const x of db.prepare('SELECT * FROM main.polished_node WHERE diubah_manual IS NULL AND dibuat >= ?').all(waktu)) { const s = J(x.sumber).map(String); if (!lama.has(x.id) && s.length && s.every((y) => bahan.has(y))) arsipkan(db, x, 'reset-dibatalkan', now); }
}

// ---------- berkas di luar basis data ----------
const pindah = (dari, ke) => { if (!fs.existsSync(dari)) return false; fs.mkdirSync(path.dirname(ke), { recursive: true, mode: 0o700 }); fs.renameSync(dari, ke); return true; };
const isiFolder = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
/** Salinan basis data lama di samping basis data akun (sisa pekerjaan perawatan). */
const salinanLama = (uid) => { const f = userDbFile(uid); const milik = new Set(['app.db', 'app.db-wal', 'app.db-shm', 'app.snapshot.db']); return isiFolder(path.dirname(f)).filter((x) => x.startsWith('app.') && !milik.has(x)).map((x) => path.join(path.dirname(f), x)); };
function pindahBerkas(akun, bagian, dir, paket, { bacaan, audio }) {
  const uid = akun.uid; const taruh = (jenis, f) => pindah(f, path.join(dir, jenis, path.basename(f)));
  const fp = paket === 'semua' ? isiFolder(path.join(path.dirname(userDbFile(uid)), 'paket')).map((x) => path.join(path.dirname(userDbFile(uid)), 'paket', x)) : paket.map((p) => berkasPaket(uid, p.id)?.file).filter(Boolean); for (const f of fp) taruh('paket', f);
  if (bagian !== 'akun') return; for (const f of salinanLama(uid)) taruh('lama', f);
  for (const [nyala, induk, nama] of [[bacaan, bacaanDir(), 'bacaan'], [audio, audioDir(), 'audio']]) if (nyala) { pindah(path.join(induk, akun.akun_id), path.join(dir, nama)); for (const f of isiFolder(titipDir())) if (f.startsWith(`${akun.akun_id}.${nama[0]}`)) fs.rmSync(path.join(titipDir(), f), { force: true }); }   // pesanan ke bot: id Bacaan berawalan b, id Audio berawalan a
}
/** Kembalikan berkasnya satu per satu. Berkas yang barisnya tidak ikut kembali (sudah ditambahkan lagi oleh pemakai) dibuang bersama salinannya. */
function kembalikanBerkas(akun, db, dir) {
  const app = path.dirname(userDbFile(akun.uid)); const ke = (jenis, tujuan, boleh = () => true) => { for (const f of isiFolder(path.join(dir, jenis))) { const t = path.join(tujuan, f); if (boleh(f) && !fs.existsSync(t)) pindah(path.join(dir, jenis, f), t); } };
  ke('paket', path.join(app, 'paket')); ke('lama', app); for (const [t, induk] of [['bacaan', bacaanDir()], ['audio', audioDir()]]) if (ada(db, t)) { const punya = new Set(db.prepare(`SELECT id FROM ${t}`).all().map((x) => x.id)); ke(t, path.join(induk, akun.akun_id), (f) => punya.has(f.split('.')[0])); }
}

// ---------- reset dan batal ----------
/** Sesudah isi berubah besar: basis data dipadatkan (tidak menyisakan teks lama di dalam berkas), potret cadangan dan graf konsol ditulis ulang, semua perangkat memuat ulang. */
function rapikan(uid, db, now, log) {
  muatUlangPenuh(uid, now);
  for (const [langkah, fn] of [['padat', () => { db.exec('VACUUM'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); }], ['potret', () => snapshot(db, userDbFile(uid))]]) try { fn(); } catch (e) { log('reset.rapikan_gagal', { langkah, err: e.code || e.name }); }
  try { tulisGrafSatu(uid, now); } catch (e) { log('graf.gagal', { err: e.code || e.name }); }
}
const lampir = (db, f, fn) => { db.exec(`ATTACH DATABASE '${f.replace(/'/g, "''")}' AS batal`); try { return fn(); } finally { db.exec('DETACH DATABASE batal'); } };
const info = (uid, id) => { try { return JSON.parse(fs.readFileSync(path.join(folder(uid, id), 'info.json'), 'utf8')); } catch { return null; } };
const keluar = (x) => ({ id: x.id, bagian: x.bagian, nama: BAGIAN[x.bagian].nama, waktu: iso(x.waktu), sampai: iso(x.sampai), hilang: x.hilang });
const daftarBatal = (uid, now) => isiFolder(folder(uid)).map((id) => info(uid, id)).filter((x) => x && x.sampai > now).sort((a, b) => b.waktu - a.waktu);

/** GET /v1/reset: yang akan hilang di tiap bagian, dan reset yang masih bisa dibatalkan. */
export function keadaanReset(akun, now = Date.now()) {
  const db = buka(akun.uid); return { status: 200, body: { hari: RESET.batalMs / 86400_000, bagian: Object.keys(BAGIAN).map((b) => bentuk(db, b)), berkas: Object.keys(NAMA_BERKAS).map((t) => { const [jumlah, byte] = isiBerkas(db, t); return { id: t, nama: NAMA_BERKAS[t], n: jumlah, byte }; }), batal: daftarBatal(akun.uid, now).map(keluar) } };
}
/**
 * POST /v1/reset {bagian, kering?, kata?, bacaan?, audio?}. `kering` hanya menghitung.
 * @param {{uid:string, akun_id:string}} akun
 */
export function reset(akun, b = {}, { now = Date.now(), log = () => {} } = {}) {
  const bagian = String(b.bagian ?? ''); if (!Object.hasOwn(BAGIAN, bagian)) return ERR(422, 'validasi_gagal', 'Bagian itu tidak dikenal.'); if (!/^[\w-]{8,64}$/.test(akun.akun_id)) throw new Error('akun tidak sah');
  const pilih = { bacaan: bagian === 'akun' && b.bacaan === true, audio: bagian === 'akun' && b.audio === true }; const { uid } = akun; const db = buka(uid); const x = bentuk(db, bagian, pilih); if (b.kering === true) return { status: 200, body: x };
  if (x.kata && String(b.kata ?? '').trim().toLowerCase() !== x.kata) return ERR(422, 'kata_salah', `Ketik "${x.kata}" dulu.`); if (x.kosong) return ERR(409, 'kosong', 'Sudah kosong.');
  fs.mkdirSync(folder(uid), { recursive: true, mode: 0o700 }); const st = fs.statfsSync(folder(uid)); if (st.bavail * st.bsize < RESET.sisaDisk) return ERR(503, 'tempat_penuh', 'Tempat di server hampir penuh, jadi salinan untuk membatalkannya tidak bisa disimpan. Belum ada yang dihapus.');
  const id = `r${now.toString(36)}${crypto.randomBytes(4).toString('hex')}`; const dir = folder(uid, id); fs.mkdirSync(dir, { mode: 0o700 }); const f = path.join(dir, 'data.db'); openDb(f, '').close(); const k = KERJA[bagian]; let paket = []; const catat = { id, bagian, waktu: now, sampai: now + RESET.batalMs, hilang: x.hilang, ...pilih };
  try {
    lampir(db, f, () => {
      const a = alat(db); tx(db, () => { k.salin(db, a, pilih); db.exec('CREATE TABLE batal.t_raw AS SELECT id FROM main.raw WHERE tanya IS NULL'); }); paket = typeof k.paket === 'function' ? k.paket(db) : k.paket || [];
      fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify(catat), { mode: 0o600 });   // salinan dan catatannya sudah di disk sebelum ada yang dihapus
      tx(db, () => { buangIndeks(db); k.ubah?.(db); a.buang(); naikAngkatan(uid); });
    });
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  pindahBerkas(akun, bagian, dir, paket, pilih); rapikan(uid, db, now, log); return { status: 200, body: keluar(catat) };
}
/** POST /v1/reset/batal {id}: yang lama kembali, yang baru tidak ditimpa. */
export function batalkan(akun, b = {}, { now = Date.now(), log = () => {} } = {}) {
  const { uid } = akun; const id = String(b.id ?? ''); const x = /^r[0-9a-z]{12,30}$/.test(id) ? info(uid, id) : null; if (!x || x.sampai <= now) return ERR(410, 'lewat_waktu', TIDAK_ADA);
  const db = buka(uid); const dir = folder(uid, id); let kembali = 0, dilewati = 0;
  lampir(db, path.join(dir, 'data.db'), () => tx(db, () => {
    buangIndeks(db);
    for (const { name } of db.prepare("SELECT name FROM batal.sqlite_master WHERE type = 'table' AND name LIKE 'h\\_%' ESCAPE '\\'").all()) {
      const t = name.slice(2); if (!ada(db, t)) continue; const punya = new Set(kolom(db, 'main', t)); const kol = kolom(db, 'batal', name).filter((c) => punya.has(c) && !(c === 'no' && ['adiksimba_usul', 'ai_contoh'].includes(t))).map((c) => `"${c}"`).join(', '); const semua = db.prepare(`SELECT COUNT(*) AS n FROM batal.${name}`).get().n;
      const r = t === 'penghitung' ? db.prepare('INSERT INTO main.penghitung(bidang, n) SELECT bidang, n FROM batal.h_penghitung WHERE 1 ON CONFLICT(bidang) DO UPDATE SET n = n + excluded.n').run()
        : db.prepare(`INSERT OR IGNORE INTO main.${t}(${kol}) SELECT ${kol} FROM batal.${name}${t === 'adiksimba_usul' ? ' WHERE tanya NOT IN (SELECT tanya FROM main.adiksimba_usul)' : ''}`).run();
      kembali += Number(r.changes); if (t !== 'penghitung') dilewati += semua - Number(r.changes);
    }
    db.exec('UPDATE main.raw SET tanya = NULL WHERE id IN (SELECT id FROM batal.t_raw) AND (topik_id IN (SELECT id FROM main.topik) OR soal_id IN (SELECT id FROM main.soal))'); KERJA[x.bagian].kembali?.(db, x, now); naikAngkatan(uid);
  }));
  kembalikanBerkas(akun, db, dir); fs.rmSync(dir, { recursive: true, force: true }); try { fs.rmdirSync(folder(uid)); } catch { /* masih ada reset lain */ } rapikan(uid, db, now, log);
  return { status: 200, body: { id, bagian: x.bagian, nama: BAGIAN[x.bagian].nama, kembali, dilewati } };
}
/** Buang salinan yang lewat waktunya, dan sisa reset yang gagal di tengah jalan. @returns {number} */
export function sapuBatal(now = Date.now()) {
  let habis = 0;
  for (const uid of isiFolder(batalDir())) { for (const id of isiFolder(folder(uid))) { const x = info(uid, id); let lewat = x ? x.sampai <= now : false; if (!x) try { lewat = now - fs.statSync(folder(uid, id)).mtimeMs > 86400_000; } catch { /* baru saja hilang */ } if (lewat) { fs.rmSync(folder(uid, id), { recursive: true, force: true }); habis++; } } try { fs.rmdirSync(folder(uid)); } catch { /* masih ada isinya */ } }
  return habis;
}
/** Untuk penghapusan akun oleh pengurus: salinannya ikut hilang seketika. */
export const buangSemuaBatal = (uid) => fs.rmSync(folder(uid), { recursive: true, force: true });
