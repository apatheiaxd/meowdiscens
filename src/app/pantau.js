// Pemantauan untuk konsol: angka tiap akun (jumlah, ukuran, sapuan, pekerjaan yang menunggu) dan isi datanya bila orangnya mengizinkan. Tidak ada catatan yang diubah.
// Angka tidak pernah memuat teks catatan. Isi diperiksa izinnya di sini pada SETIAP permintaan, jadi mematikannya di Meowdiscens langsung berlaku.
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import { byAkunId, listAccounts, semuaAkun } from './accounts.js';
import { HASIL_JAWAB, izinDeveloper, userDb, userDbFile } from './sync.js';
import { izinRangkuman, nodeDb, RANGKUMAN, rawBelumDirapikan } from './kerja.js';
import { antrean, sapuDb, SAPUAN } from './sapuan.js';
import { antreanSoal, soalDb } from './soal.js';
import { kunciBagian } from './bagian.js';
import { siapkanUlang } from './ulang.js';
import { BACAAN, bacaanDir } from './bacaan.js';
import { AUDIO, audioDir } from './audio.js';
import { batalDir } from './reset.js';
import { grafDir } from './graf-ringkas.js';
import { akun as label } from './ai/catat.js';
import { penahan } from './ai/gerbang.js';
import { ADIKSIMBA, KATA6 } from './ai/adiksimba.js';
import { JEDA, jadwalKerja, sejakNyala } from './jadwal.js';
import { iso } from './rules.js';

const HARI = 86400_000; const ISI = Object.freeze({ batas: 15, huruf: 6000 });
const J = (t, d = []) => { try { return JSON.parse(t) ?? d; } catch { return d; } };
const ada = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
/** Baris hitungan satu tabel; tabel yang belum pernah dipakai dihitung nol. */
const hitung = (db, t, q, kosong) => (ada(db, t) ? { ...kosong, ...Object.fromEntries(Object.entries(db.prepare(`SELECT ${q} FROM ${t}`).get()).map(([k, v]) => [k, Number(v || 0)])) } : kosong);
const byte = (...kol) => `SUM(${kol.map((k) => `COALESCE(octet_length(${k}), 0)`).join(' + ')}) AS byte`;
const bila = (syarat, nama) => `SUM(CASE WHEN ${syarat} THEN 1 ELSE 0 END) AS ${nama}`;

/** Ukuran nyata di disk (seperti `du`): balok yang terpakai, termasuk berkas turunan. */
export function diDisk(dir) {
  let n = 0, jumlah = 0; let isi; try { isi = fs.readdirSync(dir, { withFileTypes: true }); } catch { return { byte: 0, berkas: 0 }; }
  for (const x of isi) { const f = path.join(dir, x.name); if (x.isDirectory()) { const d = diDisk(f); n += d.byte; jumlah += d.berkas; } else try { n += fs.statSync(f).blocks * 512; jumlah++; } catch { /* baru saja hilang */ } }
  return { byte: n, berkas: jumlah };
}
const grafDari = (uid, ruang) => { try { const f = path.join(grafDir(), `${label(uid)}-${ruang}.json`); const g = JSON.parse(fs.readFileSync(f, 'utf8')); return { titik: (g.simpul || []).length, garis: (g.garis || []).length, byte: fs.statSync(f).blocks * 512 }; } catch { return { titik: 0, garis: 0, byte: 0 }; } };

/** Tiap fitur: jumlah dan ukurannya. `byte` = panjang isinya, `disk` = berkasnya di server bila disimpan sebagai berkas. */
function fitur(a, db) {
  const { uid } = a; const t = hitung(db, 'topik', `COUNT(*) AS n, ${bila("status = 'antre'", 'antre')}, ${bila("status = 'selesai'", 'selesai')}, ${bila("status = 'ditahan'", 'arsip')}, ${byte('judul', 'deskripsi')}`, { n: 0, antre: 0, selesai: 0, arsip: 0, byte: 0 });
  const w = hitung(db, 'raw', `COUNT(*) AS n, SUM(kata) AS kata, ${byte('teks', 'tanya')}`, { n: 0, kata: 0, byte: 0 }); const p = hitung(db, 'polished_node', `COUNT(*) AS n, ${byte('judul', 'teks')}`, { n: 0, byte: 0 }); const v = hitung(db, 'polished_versi', `COUNT(*) AS n, ${byte('judul', 'teks')}`, { n: 0, byte: 0 });
  const b = hitung(db, 'bidang_isi', `COUNT(*) AS n, ${byte('nama', 'teks')}`, { n: 0, byte: 0 }); const s = hitung(db, 'soal', `COUNT(*) AS n, ${bila("status = 'antre'", 'antre')}, ${bila("status = 'dijawab'", 'dijawab')}, ${byte('pertanyaan', 'pilihan')}`, { n: 0, antre: 0, dijawab: 0, byte: 0 });
  const n = hitung(db, 'nilai', `COUNT(*) AS n, ${byte('catatan', 'rinci', 'kritik')}`, { n: 0, byte: 0 }); const k = hitung(db, 'kuis_sesi', `COUNT(*) AS n`, { n: 0 }); const m = hitung(db, 'manual_ll', `COUNT(*) AS n, ${byte('teks', 'hasil')}`, { n: 0, byte: 0 }); const d = hitung(db, 'debat', 'COUNT(*) AS n', { n: 0 }), g = hitung(db, 'debat_giliran', byte('teks'), { byte: 0 });
  const i = hitung(db, 'inbox', `COUNT(*) AS n, ${bila('dibaca IS NULL', 'belum')}, ${byte('judul', 'isi')}`, { n: 0, belum: 0, byte: 0 }); const bc = hitung(db, 'bacaan', 'COUNT(*) AS n, SUM(ukuran) AS byte', { n: 0, byte: 0 }); const au = hitung(db, 'audio', 'COUNT(*) AS n, SUM(ukuran) AS byte', { n: 0, byte: 0 });
  const gr = grafDari(uid, 'raw'), gp = grafDari(uid, 'polished'); const salinan = diDisk(path.join(batalDir(), uid));
  return [
    { id: 'learning', nama: 'Learning List', n: t.n, byte: t.byte, rinci: { 'Belum dijawab': t.antre, Selesai: t.selesai, Arsip: t.arsip } },
    { id: 'raw', nama: 'Raw', n: w.n, byte: w.byte, rinci: { Kata: w.kata } }, { id: 'polished', nama: 'Polished', n: p.n, byte: p.byte + v.byte, rinci: { 'Versi lama': v.n } }, { id: 'bidang', nama: 'Bidang', n: b.n, byte: b.byte },
    { id: 'soal', nama: 'Soal', n: s.n, byte: s.byte, rinci: { 'Belum dijawab': s.antre, 'Sudah dijawab': s.dijawab } }, { id: 'penilaian', nama: 'Penilaian', n: n.n, byte: n.byte, rinci: { 'Sesi kuis': k.n } },
    { id: 'visual', nama: 'Visual', n: gr.titik + gp.titik, byte: gr.byte + gp.byte, rinci: { 'Titik Raw': gr.titik, 'Garis Raw': gr.garis, 'Titik Polished': gp.titik, 'Garis Polished': gp.garis } },
    { id: 'bacaan', nama: 'Bacaan', n: bc.n, byte: bc.byte, disk: diDisk(path.join(bacaanDir(), a.akun_id)).byte, batas: BACAAN.maksAkun }, { id: 'audio', nama: 'Audio', n: au.n, byte: au.byte, disk: diDisk(path.join(audioDir(), a.akun_id)).byte, batas: AUDIO.maksAkun },
    { id: 'manual', nama: 'Input Manual', n: m.n, byte: m.byte }, { id: 'debat', nama: 'Debat', n: d.n, byte: g.byte }, { id: 'inbox', nama: 'Inbox', n: i.n, byte: i.byte, rinci: { 'Belum dibaca': i.belum } },
    ...(salinan.berkas ? [{ id: 'salinan', nama: 'Salinan reset (7 hari)', n: fs.readdirSync(path.join(batalDir(), uid)).length, byte: salinan.byte }] : []),
  ];
}

// ---------- pekerjaan otomatis ----------
const SEBAB = { dimatikan: 'AI untuk pekerjaan ini dimatikan', rem: 'AI sedang ditahan dari Kendali', tanpa_kunci: 'kunci gateway AI belum ada', gateway: 'gateway AI tidak menjawab', jatah: 'jatah AI hari ini habis', penuh: 'semua model AI sedang penuh' };
const tahan = (h) => (h ? { sebab: SEBAB[h.sebab] || 'AI sedang tidak bisa dipakai', sampai: h.sampai ? iso(h.sampai) : null } : null);
/** `ai` = tugas AI yang dipakainya (menentukan penahannya), `irama` = pewaktu yang menjalankannya. */
const KERJA = Object.freeze([
  { id: 'nilai', nama: 'Memeriksa jawaban', ai: 'nilai', irama: 'putaran', satuan: 'jawaban' }, { id: 'susun', nama: 'Menyusun Polished dari Raw', ai: 'susun', irama: 'susun', satuan: 'tulisan' }, { id: 'sapuan', nama: 'Membuat Learning List', ai: 'adiksimba', irama: 'putaran', satuan: 'bagian' },
  { id: 'soal', nama: 'Membuat soal', ai: 'kuis', irama: 'putaran', satuan: 'bagian' }, { id: 'manual', nama: 'Mengolah Input Manual', ai: 'manual', irama: 'susun', satuan: 'materi' }, { id: 'ulang', nama: 'Mengembalikan soal yang perlu diulang', irama: 'ulang', satuan: 'soal' }, { id: 'bacaan', nama: 'Memeriksa berkas Bacaan', ai: 'bacaan', irama: null, satuan: 'berkas' }, { id: 'ringkasan', nama: 'Mengirim ringkasan ke Cecilia', irama: 'putaran', satuan: 'ringkasan' },
]);
const gagalan = (db, tugas, now) => db.prepare('SELECT COUNT(*) AS n, MAX(lanjut) AS lanjut FROM ai_kerja WHERE tugas = ? AND lanjut > ?').get(tugas, now);
const kataRaw = (db, ids) => { const q = db.prepare('SELECT kata FROM raw WHERE id = ?'); return ids.reduce((n, x) => n + (q.get(x)?.kata || 0), 0); };

/** Sapuan Learning List satu akun: kata yang sudah dan belum dibaca, dan kapan selesai menurut irama yang benar-benar dipakai (bukan rata-rata harian, yang ikut turun saat memang tidak ada yang dibaca). */
export function sapuan(uid, now = Date.now()) {
  const db = sapuDb(uid); const q = antrean(db, now); const kata = (l) => l.reduce((n, x) => n + x.kata, 0); const sudah = [...q.segar, ...q.ulang]; const sisa = q.baru.length;
  const h = tahan(penahan('adiksimba', uid, now)); const g = gagalan(db, 'adiksimba', now); const tertunda = new Set(db.prepare("SELECT kunci FROM ai_kerja WHERE tugas = 'adiksimba' AND lanjut > ?").all(now).map((x) => x.kunci.replace(/^adiksimba:/, ''))); const jalan = q.baru.filter((x) => !tertunda.has(kunciBagian(x))).length;
  const terakhir = db.prepare('SELECT MAX(dicek) AS t FROM adiksimba_cek').get().t || null; const lamaMenunggu = q.baru.length ? Math.min(...q.baru.map((x) => db.prepare('SELECT diterima AS t FROM raw WHERE id = ?').get(x.ref)?.t ?? now)) : now;
  let selesai = null, sebab = null;
  if (sisa) {
    if (h) sebab = h.sebab; else if (!jalan) sebab = 'AI gagal membaca sisanya, dicoba lagi nanti'; else if (sejakNyala() && now - Math.max(terakhir || 0, lamaMenunggu, sejakNyala()) > 6 * JEDA.putaran) sebab = 'sudah lebih dari satu jam tidak ada bagian yang selesai dibaca';
    else selesai = Math.max((jadwalKerja('putaran', now).berikut ?? now + JEDA.putaran), now) + (Math.ceil(jalan / SAPUAN.perPutaran) - 1) * JEDA.putaran;
    if (selesai && g.n) selesai = Math.max(selesai, g.lanjut);
  }
  return { kata: { semua: kata(sudah) + kata(q.baru), dibaca: kata(sudah), sisa: kata(q.baru) }, bagian: { semua: sudah.length + sisa, dibaca: sudah.length, sisa }, minggu_ini: Number(db.prepare('SELECT SUM(kata) AS n FROM adiksimba_cek WHERE dicek >= ?').get(now - 7 * HARI).n || 0),
    usul: db.prepare('SELECT COUNT(*) AS n FROM adiksimba_usul WHERE dikirim IS NULL').get().n, paket_belum_dibaca: !!db.prepare("SELECT 1 FROM inbox WHERE paket IS NOT NULL AND dibaca IS NULL AND judul LIKE 'Learning List%'").get(), terakhir: terakhir ? iso(terakhir) : null, selesai: selesai ? iso(selesai) : null, sebab, tertahan: h };
}
/** Yang masih menunggu di tiap pekerjaan untuk satu akun. */
function menunggu(uid, db, now, sp) {
  const nilai = db.prepare("SELECT s.jawaban_id AS id FROM soal s JOIN jejak j ON j.item_id = s.id WHERE s.status = 'dijawab' AND s.tipe = 'essay' AND j.kunci IS NOT NULL AND s.id NOT IN (SELECT soal_id FROM nilai WHERE status = 'ok')").all().map((x) => x.id); const susun = rawBelumDirapikan(db);
  const q = antreanSoal(db); const bagian = new Map([...q.baru, ...q.lanjut, ...q.menunggu].map((x) => [kunciBagian(x), x.kata])); siapkanUlang(db);
  return { nilai: { n: nilai.length, kata: kataRaw(db, nilai) }, susun: { n: susun.length, kata: kataRaw(db, susun) }, sapuan: { n: sp.bagian.sisa, kata: sp.kata.sisa }, soal: { n: bagian.size, kata: [...bagian.values()].reduce((a, b) => a + b, 0) }, manual: { n: hitung(db, 'manual_ll', bila("status IN ('antre', 'proses', 'menunggu')", 'n'), { n: 0 }).n },
    ulang: { n: db.prepare('SELECT COUNT(*) AS n FROM ulang WHERE berhenti IS NULL AND aktif IS NULL AND jatuh <= ?').get(now).n }, bacaan: { n: hitung(db, 'bacaan', bila("keadaan IN ('periksa', 'ubah', 'lihat')", 'n'), { n: 0 }).n }, ringkasan: { n: izinRangkuman(db) && now - Number(db.prepare("SELECT v FROM meta WHERE k = 'rangkuman_terakhir'").get()?.v || 0) >= RANGKUMAN.jedaMs ? 1 : 0 } };
}

const siapkan = (uid) => { nodeDb(uid); sapuDb(uid); soalDb(uid); return userDb(uid); };
/** Angka semua akun. Nomor dan nama ikut karena pemanggilnya pengelola; konsol hanya menampilkannya saat kunci kendali terbuka. */
export function pantau(now = Date.now()) {
  const st = fs.statfsSync(path.dirname(path.resolve(process.env.USERS_DIR || 'data/users')), { throwIfNoEntry: false }) || { bavail: 0, blocks: 0, bsize: 1 }; const aktif = new Set(listAccounts().map((a) => a.akun_id)); const kerja = KERJA.map((k) => ({ ...k, n: 0, kata: 0 }));
  const akun = semuaAkun().map((a) => {
    const dasar = { tanda: label(a.uid), nomor: a.nomor, nama: a.nama || null, aktif: aktif.has(a.akun_id), sejak: a.ditambah || null, ...auth.pemakaian(a.akun_id) }; if (!fs.existsSync(userDbFile(a.uid))) return { ...dasar, izin: false, fitur: [], disk: { semua: 0, data: 0 }, sapuan: null, menunggu: {} };
    const db = siapkan(a.uid); const sp = sapuan(a.uid, now); const f = fitur(a, db); const m = menunggu(a.uid, db, now, sp); const data = diDisk(path.dirname(userDbFile(a.uid))).byte; if (aktif.has(a.akun_id)) for (const k of kerja) { k.n += m[k.id]?.n || 0; k.kata += m[k.id]?.kata || 0; }
    const luar = f.reduce((n, x) => n + (x.disk ?? (['visual', 'salinan'].includes(x.id) ? x.byte : 0)), 0); return { ...dasar, izin: izinDeveloper(db), fitur: f, disk: { semua: data + luar, data }, sapuan: sp, menunggu: m };
  });
  return { waktu: iso(now), server: { sisa: st.bavail * st.bsize, semua: st.blocks * st.bsize, cadangan: BACAAN.sisaDisk }, akun,
    kerja: kerja.map(({ ai, irama, ...k }) => { const j = irama ? jadwalKerja(irama, now) : { terakhir: null, berikut: null }; return { ...k, tiap_menit: irama ? JEDA[irama] / 60_000 : null, terakhir: j.terakhir ? iso(j.terakhir) : null, berikut: j.berikut ? iso(j.berikut) : null, tertahan: ai ? tahan(penahan(ai, null, now)) : null }; }),
    cara: { tiap_menit: JEDA.putaran / 60_000, bagian: SAPUAN.perPutaran, ulang_hari: SAPUAN.ulangMs / HARI, ulang_per_hari: SAPUAN.ulangPerHari, paket: SAPUAN.usulPaket, jeda_menit: SAPUAN.paketJedaMs / 60_000, bidang: SAPUAN.bidangPaket, tanya: KATA6.map((k) => ({ kata: ADIKSIMBA[k].kata, cari: ADIKSIMBA[k].cari })) } };
}

// ---------- isi, hanya dengan izin ----------
const potong = (t) => { const c = [...String(t ?? '')]; return c.length > ISI.huruf ? `${c.slice(0, ISI.huruf).join('')}…` : String(t ?? ''); };
/** Tulisan tanpa judul: yang pendek tampil utuh sebagai judulnya, yang panjang diwakili kalimat awalnya. */
const awal = (t) => (t.length <= 160 ? { judul: t.trim() } : { judul: `${t.slice(0, 90).replace(/\s+\S*$/, '').replace(/[\s,;:.]+$/, '')}…`, teks: t });
const KEADAAN = { antre: 'Belum dijawab', selesai: 'Selesai', ditahan: 'Arsip', dijawab: 'Sudah dijawab' };
const JENIS_RAW = { hasil_belajar: 'Hasil Belajar', jawaban_assessment: 'Jawaban Assessment', jawaban_kuis: 'Kuis' };
const nilaiTeks = (s) => { const k = J(s.kritik, null); const poin = J(s.rinci, []); return [s.jawaban ? `Jawaban: ${s.jawaban}` : null, s.nilai !== null && s.nstatus === 'ok' ? `Hasil: ${HASIL_JAWAB[s.hasil] || `nilai ${s.nilai}`}${s.catatan ? `. ${s.catatan}` : ''}` : null, k ? `Kritik: ${typeof k === 'string' ? k : Object.values(k).flat().filter((x) => typeof x === 'string').join(' ')}` : null, Array.isArray(poin) && poin.length ? `Poin: ${poin.length}` : null].filter(Boolean).join('\n'); };
/** Bagian yang bisa dibaca: tabel, urutan terbaru dulu, dan bentuk barisnya. Bacaan dan Audio hanya judulnya, bukan berkasnya. */
const BACA = {
  learning: { t: 'topik', q: 'SELECT judul, deskripsi, bidang, status, dibuat FROM topik ORDER BY dibuat DESC, id', b: (x) => ({ judul: x.judul, tanda: KEADAAN[x.status] || x.status, ket: J(x.bidang).join(', '), teks: potong(x.deskripsi), waktu: x.dibuat }) },
  raw: { t: 'raw', q: 'SELECT w.teks, w.jenis, w.dibuat, w.dihapus, COALESCE(t.judul, s.pertanyaan, w.tanya) AS judul FROM raw w LEFT JOIN topik t ON t.id = w.topik_id LEFT JOIN soal s ON s.id = w.soal_id WHERE w.dihapus IS NULL ORDER BY w.dibuat DESC, w.id', syarat: 'dihapus IS NULL', b: (x) => ({ ...(x.judul ? { judul: x.judul, teks: potong(x.teks) } : awal(potong(x.teks))), tanda: JENIS_RAW[x.jenis] || x.jenis, waktu: x.dibuat }) },
  polished: { t: 'polished_node', q: 'SELECT judul, teks, dibuat, diubah, diubah_manual FROM polished_node ORDER BY diubah DESC, id', b: (x) => ({ judul: x.judul, tanda: x.diubah_manual ? 'Disunting sendiri' : null, teks: potong(x.teks), waktu: x.diubah }) },
  bidang: { t: 'bidang_isi', q: 'SELECT nama, teks, dibuat FROM bidang_isi WHERE dihapus IS NULL ORDER BY kunci', syarat: 'dihapus IS NULL', b: (x) => ({ judul: x.nama, teks: potong(x.teks), waktu: x.dibuat }) },
  soal: { t: 'soal', q: "SELECT s.pertanyaan, s.jenis_assessment, s.status, s.dibuat, s.bidang, w.teks AS jawaban, n.nilai, n.status AS nstatus, n.hasil, n.catatan, n.kritik, n.rinci FROM soal s LEFT JOIN raw w ON w.id = s.jawaban_id AND w.jenis = 'jawaban_assessment' LEFT JOIN nilai n ON n.soal_id = s.id ORDER BY s.dibuat DESC, s.id", b: (x) => ({ judul: x.pertanyaan, tanda: KEADAAN[x.status] || x.status, ket: [x.jenis_assessment.startsWith('j_') ? null : x.jenis_assessment, x.bidang === 'umum' ? null : x.bidang].filter(Boolean).join(', '), teks: potong(nilaiTeks(x)), waktu: x.dibuat }) },
  bacaan: { t: 'bacaan', q: "SELECT COALESCE(judul, nama, asal) AS judul, jenis, ukuran, halaman, hal, dibuat FROM bacaan ORDER BY dibuat DESC, id", b: (x) => ({ judul: x.judul, tanda: x.jenis, ket: x.halaman ? `halaman ${x.hal} dari ${x.halaman}` : '', byte: x.ukuran, waktu: Date.parse(x.dibuat) }) },
  audio: { t: 'audio', q: 'SELECT judul, pembuat, jenis, ukuran, detik, dibuat FROM audio ORDER BY dibuat DESC, id', b: (x) => ({ judul: x.judul, tanda: x.jenis, ket: x.pembuat || '', byte: x.ukuran, waktu: Date.parse(x.dibuat) }) },
};
export const BAGIAN_ISI = Object.freeze(Object.keys(BACA));
const tolak = (kode, pesan) => ({ ok: false, kode, pesan });
/** Satu halaman isi milik satu akun. @param {{tanda:string, bagian:string, mulai?:string|number}} o */
export function isi({ tanda, bagian, mulai = 0 }) {
  const a = /^[0-9a-f]{6}$/.test(String(tanda)) ? listAccounts().find((x) => label(x.uid) === tanda) : null; if (!a || !byAkunId(a.akun_id) || !fs.existsSync(userDbFile(a.uid))) return tolak('tidak_ditemukan', 'Akun itu tidak ada.');
  if (!Object.hasOwn(BACA, String(bagian))) return tolak('tidak_ditemukan', 'Bagian itu tidak ada.'); const db = siapkan(a.uid); if (!izinDeveloper(db)) return tolak('tanpa_izin', 'Orangnya belum mengizinkan isinya dilihat.');
  const s = BACA[bagian]; const dari = Number(mulai); if (!Number.isInteger(dari) || dari < 0 || dari > 1e6) return tolak('isian', 'Halaman itu tidak ada.'); if (!ada(db, s.t)) return { ok: true, bagian, jumlah: 0, mulai: 0, lanjut: null, isi: [] };
  const jumlah = db.prepare(`SELECT COUNT(*) AS n FROM ${s.t}${s.syarat ? ` WHERE ${s.syarat}` : ''}`).get().n; const l = db.prepare(`${s.q} LIMIT ? OFFSET ?`).all(ISI.batas, dari).map(s.b).map((x) => ({ ...x, waktu: Number.isFinite(x.waktu) ? iso(x.waktu) : null }));
  return { ok: true, bagian, jumlah, mulai: dari, lanjut: dari + l.length < jumlah ? dari + l.length : null, isi: l };
}
