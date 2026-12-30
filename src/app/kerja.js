// Pekerja latar meowdiscens (RANCANGAN 120, #123): Raw -> Polished, learning list, soal Assessment, dan penilaian, dengan AI Meowdiscens sendiri (ai/jalur.js).
// Semua bahan dari Raw/Polished user itu sendiri; satu user per panggilan; hasil disimpan di DB app user itu.
// Gateway mati atau kunci belum ada: pekerjaan ditunda, tidak dihitung gagal. Salah isi: dihitung per pekerjaan (ai/pekerjaan.js) dan hanya menahan
// pekerjaan itu; akun dan pekerjaan lain tetap jalan (temuan A2-A6).
import crypto from 'node:crypto';
import { userDb, addInbox, bahanSah, HASIL_JAWAB, catatHasil, catatAsal, simpanVersi, arsipkan, ulangEsai, terjaga, DataDireset } from './sync.js';
import { codePoints } from './rules.js';
import { sapuUser } from './sapuan.js';
import { isiSoal } from './soal.js';
import { panggil } from './ai/jalur.js';
import { versiPrompt } from './ai/prompt.js';
import { ringkasGalat, perluCatat } from './ai/catat.js';
import { pecah, rapi } from './ai/bahan.js';
import { padan, kehilangan, kataIsi, RULES as PAGAR } from './ai/pagar.js';
import * as pekerjaan from './ai/pekerjaan.js';
import { manualUser } from './manual.js';

export const RULES = Object.freeze({ susunJedaMs: 5 * 60_000, susunMaks: 12, potongChars: 2900, susunChars: 10_000, lamaChars: 800, lamaTotal: 6000, rapikanPerPutaran: 3,
  nilaiPerPutaran: 3 });
/** Hasil dari pintu lama hanya berupa angka: diterjemahkan ke hasil yang paling dekat. */
const hasilDari = (b) => (HASIL_JAWAB[b.hasil] ? b.hasil : b.nilai >= 80 ? 'tepat' : b.nilai > 0 ? 'kurang_lengkap' : 'tidak_menjawab');
/** Rangkuman ke Cecilia paling sering sekali sehari, hanya dengan izin. */
export const RANGKUMAN = Object.freeze({ jedaMs: 24 * 3600_000, hariMs: 7 * 86400_000, topikMaks: 5, bidangMaks: 3 });

const meta = (db, k) => Number(db.prepare('SELECT v FROM meta WHERE k = ?').get(k)?.v || 0);
const setMeta = (db, k, v) => db.prepare('INSERT INTO meta(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));

// Putaran 7: Raw = entri mentah (hasil belajar dan hasil uji, diperlakukan sama); Polished = catatan rapi hasil
// gabung/lebur/pecah oleh Cecilia (tabel polished_node; tabel lama `polished` 1:1 tidak dipakai lagi, datanya dibiarkan).
const SCHEMA = `CREATE TABLE IF NOT EXISTS polished_node(id TEXT PRIMARY KEY, judul TEXT NOT NULL, teks TEXT NOT NULL, sumber TEXT NOT NULL, dibuat INTEGER NOT NULL, diubah INTEGER NOT NULL);`;
const ready = new WeakSet();
export function nodeDb(uid) { const d = userDb(uid); if (!ready.has(d)) { d.exec(SCHEMA); ready.add(d); } return d; }
const nodes = (db) => db.prepare('SELECT * FROM polished_node ORDER BY diubah DESC').all().map((n) => ({ ...n, sumber: JSON.parse(n.sumber) }));

/** Tulisan yang belum masuk catatan rapi mana pun. */
export const rawBelumDirapikan = (db) => { const jadi = new Set(nodes(db).flatMap((n) => n.sumber)); return db.prepare(`SELECT id FROM raw WHERE ${bahanSah('raw')}`).all().map((r) => r.id).filter((id) => !jadi.has(id)); };
export const belumDirapikan = (db) => rawBelumDirapikan(db).length;
/** Bug -87 (e): Raw yang menyerah dan belum ber-Polished dibuka lagi untuk dicoba. Data kecil; dijalankan HANYA atas perintah pemilik, lewat rawat data. */
export const susunMenyerah = (db) => { nodeDbOf(db); const covered = new Set(nodes(db).flatMap((n) => n.sumber)); return db.prepare("SELECT kunci FROM ai_kerja WHERE tugas = 'susun' AND status = 'menyerah'").all().map((x) => x.kunci).filter((k) => !covered.has(k.slice(6))); };
export function ulangSusunBuntu(db) { const k = susunMenyerah(db); for (const x of k) pekerjaan.selesai(db, x); return k.length; }
const nodeDbOf = (db) => { if (!ready.has(db)) { db.exec(SCHEMA); ready.add(db); } return db; };

/** Entri untuk satu run: yang belum pernah gagal didahulukan bersama-sama; yang pernah gagal dikerjakan SENDIRIAN, supaya satu entri bermasalah tidak
 *  menyeret entri lain. Entri panjang dipecah (dulu dipotong 3.000 karakter dan sisanya hilang dari Polished); id potongan = `<id>#<n>`. */
function pilihEntri(db, siap) {
  const pisah = pasanganPisah(db);
  const pernah = (w) => (pekerjaan.lihat(db, 'susun:' + w.id)?.gagal || 0) > 0; const baru = siap.filter((w) => !pernah(w)); const urut = baru.length ? baru : siap.slice(0, 1);
  const entri = [], potong = []; let kar = 0;
  for (const w of urut) {
    if (entri.some((e) => pisah(e.id, w.id))) continue;                                        // #102: dua entri yang hubungannya dilaporkan keliru tidak disusun bersama
    const p = pecah(w.teks, RULES.potongChars); const n = p.reduce((a, x) => a + x.length, 0); if (entri.length && (potong.length + p.length > RULES.susunMaks || kar + n > RULES.susunChars)) break;
    entri.push(w); kar += n; potong.push(...p.map((teks, i) => ({ id: p.length > 1 ? `${w.id}#${i + 1}` : w.id, teks }))); if (potong.length >= RULES.susunMaks) break;
  }
  const kelompok = []; let k = [], m = 0; for (const x of potong) { if (k.length && (k.length >= RULES.susunMaks || m + x.teks.length > RULES.susunChars)) { kelompok.push(k); k = []; m = 0; } k.push(x); m += x.teks.length; } if (k.length) kelompok.push(k);
  return { entri, potong, kelompok };
}
/** Catatan lama yang ditawarkan untuk dilebur: hanya yang muat UTUH (A1: dulu dipotong 800 karakter lalu ditimpa versi terpotong), yang paling mirip dulu. */
function pilihLama(db, semua, potong) {
  const pisah = pasanganPisah(db); const id = [...new Set(potong.map((x) => x.id.split('#')[0]))];
  const kata = new Set(potong.flatMap((x) => kataIsi(x.teks))); const skor = (n) => kataIsi(`${n.judul} ${n.teks}`).filter((w) => kata.has(w)).length; let kar = 0;
  return semua.filter((n) => !n.diubah_manual && !n.ditahan && !n.perlu_susun && rapi(n.teks).length <= RULES.lamaChars && !n.sumber.some((s) => id.some((x) => pisah(s, x)))).map((n) => ({ n, s: skor(n) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || b.n.diubah - a.n.diubah).slice(0, 30)
    .filter(({ n }) => (kar += n.teks.length) <= RULES.lamaTotal).map(({ n }) => ({ id: n.id, judul: n.judul, teks: n.teks, sumber: n.sumber }));   // putaran 19 (19.7b): catatan yang diubah pemilik tidak ditimpa
}
/** Dua Raw yang hubungannya dilaporkan keliru (#102, tabel raw_pisah). */
function pasanganPisah(db) { const s = new Set(db.prepare('SELECT a, b FROM raw_pisah').all().flatMap((x) => [`${x.a}|${x.b}`, `${x.b}|${x.a}`])); return s.size ? (a, b) => s.has(`${a}|${b}`) : () => false; }
/** Catatan yang harus diganti keluar dari Polished begitu semua sumbernya yang masih hidup sudah masuk catatan lain; sampai saat itu ia tetap tampil. */
function gantiSelesai(db, ganti, now) {
  if (!ganti.length) return; const id = new Set(ganti.map((n) => n.id)); const tutup = new Set(nodes(db).filter((n) => !id.has(n.id)).flatMap((n) => n.sumber)); const hidup = db.prepare('SELECT 1 FROM raw WHERE id = ? AND dihapus IS NULL');
  for (const n of ganti) if (n.sumber.every((s) => tutup.has(s) || !hidup.get(s))) arsipkan(db, n, n.ditahan ? 'dilaporkan' : 'sumber-dihapus', now);
}

/**
 * Raw → Polished (gabung/lebur/pecah) untuk satu pengguna. Jalan bila ada Raw baru dan Raw terbaru sudah ≥ 5 menit (debounce). Maks 12 potongan per
 * panggilan. Entri baru dianggap selesai hanya bila SELURUH potongannya masuk catatan dan ≥ separuh kata isinya ada di sana; yang gagal dicoba lagi
 * 30 menit kemudian, tiga kali, lalu menyerah 7 hari (tetap Raw, tidak pernah jadi Polished apa adanya; -72).
 * @returns {{ran:boolean, alasan?:string, baru?:number, ubah?:number, asli?:number, buntu?:number, tunda?:boolean, semua?:boolean, ditolak?:object}}
 */
export async function susunUser(uid, { call: ke = panggil, now = Date.now(), log = () => {} } = {}) {
  const db = nodeDb(uid); const call = terjaga(ke);
  // Catatan yang memuat Raw terhapus (#96) atau dilaporkan (#102) tidak dihitung menutupi sumbernya: sumber yang masih hidup disusun ulang, lalu catatannya diganti.
  const all = nodes(db); const ganti = all.filter((n) => (n.perlu_susun || n.ditahan) && !n.diubah_manual); const tetap = all.filter((n) => !ganti.includes(n)); const covered = new Set(tetap.flatMap((n) => n.sumber));
  const pending = db.prepare(`SELECT id, teks, diterima FROM raw WHERE ${bahanSah('raw')} ORDER BY diterima`).all()
    .filter((w) => !covered.has(w.id) && String(w.teks || '').trim());
  if (!pending.length) { gantiSelesai(db, ganti, now); return { ran: false, alasan: 'tidak-ada-raw-baru' }; }
  if (now - Math.max(...pending.map((w) => w.diterima)) < RULES.susunJedaMs) return { ran: false, alasan: 'jeda' };
  const versi = versiPrompt('susun'); const kunci = (w) => 'susun:' + w.id;
  const siap = pending.filter((w) => pekerjaan.boleh(db, kunci(w), now, versi));
  if (!siap.length) return { ran: false, alasan: 'menunggu-ulang' };
  const { entri, potong, kelompok } = pilihEntri(db, siap); const hasil = []; const r = { ran: true, baru: 0, ubah: 0, asli: 0, ditolak: {} }; let terhenti = false;
  const tolak = (k, n = 1) => { r.ditolak[k] = (r.ditolak[k] || 0) + n; };
  const catatGagal = (w, alasan) => { if (pekerjaan.gagal(db, { kunci: kunci(w), tugas: 'susun', alasan, versi }, now).menyerah) r.buntu = (r.buntu || 0) + 1; };
  const lamaHilang = entri.some((w) => pekerjaan.lihat(db, kunci(w))?.alasan === 'isi-lama-hilang');                 // leburan sebelumnya membuang isi lama: kali ini tulis catatan baru saja
  for (const [i, baru] of kelompok.entries()) {
    const x = await call('/susun', { uid, baru, lama: i || lamaHilang ? [] : pilihLama(db, all, potong) });
    if (!x.ok && x.tunda) { if (x.dicoba) for (const w of entri) pekerjaan.tunda(db, { kunci: kunci(w), tugas: 'susun', alasan: x.kode, pulihMs: x.pulihMs }, now); if (perluCatat(x.kode, 'tunda:susun')) log('meow.tunda', { tahap: 'susun', kode: x.kode }); return { ran: false, tunda: true, kode: x.kode, semua: x.semua !== false }; }
    if (!x.ok) { for (const w of entri) catatGagal(w, x.kode); tolak(x.kode || 'galat'); return r; }                       // hanya entri ini yang dihitung; akun dan pekerjaan lain jalan terus (A4)
    for (const [k, v] of Object.entries(x.body.ditolak || {})) tolak(k, v); hasil.push(...(x.body.catatan || []).map((c) => ({ ...c, versi: x.body.versi, model: x.body.model }))); if (x.body.bentuk_asing) r.bentuk = x.body.bentuk_asing; if (x.body.perbaikan) r.perbaikan = x.body.perbaikan; terhenti ||= !!x.body.terhenti;
  }
  // Saring: sumber harus potongan yang dikirim; leburan tidak boleh kehilangan isi lama; entri yang baru sebagian masuk belum dianggap selesai.
  const byId = new Map(tetap.filter((n) => !n.diubah_manual).map((n) => [n.id, n])); const isi = new Map(potong.map((x) => [x.id, x.teks])); const milik = (id) => id.split('#')[0]; const sebab = new Map(); let terima = [];
  for (const c of hasil) {
    const dari = [...new Set((c.sumber || []).map(String).filter((id) => isi.has(id)))]; if (!dari.length) continue; const old = c.id ? byId.get(c.id) : null; const teks = String(c.teks);
    if (old && kehilangan(old.teks, teks)) { tolak('isi-lama-hilang'); for (const id of dari) sebab.set(milik(id), 'isi-lama-hilang'); continue; }
    terima.push({ old, judul: String(c.judul).slice(0, 120), teks, dari, asal: { tugas: 'susun', versi: c.versi ?? null, model: c.model ?? null } });
  }
  let selesai = new Set();
  for (let n = -1; n !== terima.length;) {
    n = terima.length; const kena = new Map(); for (const c of terima) for (const id of c.dari) kena.set(id, `${kena.get(id) || ''}\n${c.teks}`);
    const kurang = new Set(potong.filter((x) => !kena.has(x.id) || padan(x.teks, kena.get(x.id)) < PAGAR.cakupanRaw).map((x) => { if (kena.has(x.id) && !sebab.has(milik(x.id))) sebab.set(milik(x.id), 'isi-hilang'); return milik(x.id); }));
    selesai = new Set(entri.map((w) => w.id).filter((id) => !kurang.has(id))); terima = terima.filter((c) => c.dari.every((id) => selesai.has(milik(id))));
  }
  const ins = db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?)'); const upd = db.prepare('UPDATE polished_node SET judul = ?, teks = ?, sumber = ?, diubah = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    for (const c of terima) {
      const sumber = [...new Set([...(c.old?.sumber || []), ...c.dari.map(milik)])];
      const id = c.old?.id || 'p' + crypto.randomBytes(6).toString('hex');
      if (c.old) { simpanVersi(db, c.old, 'dilebur', now); upd.run(c.judul, c.teks, JSON.stringify(sumber), now, id); r.ubah++; Object.assign(c.old, { judul: c.judul, teks: c.teks, sumber }); }
      else { ins.run(id, c.judul, c.teks, JSON.stringify(sumber), now, now); r.baru++; }
      catatAsal(db, id, c.asal, now); const h = { ref: id, judul: c.judul, promptVersi: c.asal.versi, model: c.asal.model }; catatHasil(db, { ...h, jenis: 'polished', isi: c.teks }, now);
      if (sumber.length > 1) catatHasil(db, { ...h, jenis: 'hubungan', isi: `${sumber.length} catatan mentah digabung menjadi "${c.judul}".` }, now);   // #102: hubungan antar Raw = daftar sumber satu catatan
    }
    for (const w of entri) {
      if (selesai.has(w.id)) pekerjaan.selesai(db, kunci(w)); else if (terhenti) pekerjaan.tunda(db, { kunci: kunci(w), tugas: 'susun', alasan: 'terhenti' }, now); else { const s = sebab.get(w.id) || 'tak-tercakup'; if (s === 'isi-hilang') tolak(s); catatGagal(w, s); }
    }
    gantiSelesai(db, ganti, now); db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return r;
}

/**
 * Satu putaran untuk satu user. @returns {{rapikan:number, topik:number, soal:number, nilai:number, tunda:boolean, ditolak:object}}
 * @param {{call?:Function, now?:number, log?:Function}} o
 */
// Model atau pemutus milik satu tahap sedang tertutup. Sapuan memakai model dan pemutus sendiri, jadi tahap dan akun lain tetap dikerjakan.
const setahap = (x) => ['penuh', 'pemutus'].includes(x.kode);
export async function putaranUser(uid, { call: ke = panggil, now = Date.now(), log = () => {} } = {}) {
  const db = userDb(uid); const call = terjaga(ke); const r = { rapikan: 0, topik: 0, soal: 0, nilai: 0, rangkuman: 0, tunda: false, ditolak: {} };
  const tunda = (tahap, x = {}) => { r.tunda = true; r.semua = x.semua !== false && !setahap(x); if (perluCatat(x.kode, `tunda:${tahap}`)) log('meow.tunda', { tahap, ...(x.kode ? { kode: x.kode } : {}) }); return r; };
  const tolak = (o) => { for (const [k, v] of Object.entries(o || {})) r.ditolak[k] = (r.ditolak[k] || 0) + v; };
  /** Satu pekerjaan tidak berhasil. true = sebabnya mengenai semua (gateway mati, kunci belum ada, jatah habis): hentikan putaran. Selain itu hanya pekerjaan ini yang diberi jeda. */
  const luput = (x, kunci, tugas, opsi = {}) => {
    if (!x.tunda) { const g = pekerjaan.gagal(db, { kunci, tugas, alasan: x.kode, ...opsi }, now); tolak({ [x.kode || 'galat']: 1 }); return g.menyerah ? 'menyerah' : false; }
    if (x.dicoba) pekerjaan.tunda(db, { kunci, tugas, alasan: x.kode, pulihMs: x.pulihMs }, now); if (x.semua !== false) return true; log('meow.tunda', { tahap: tugas, kode: x.kode }); return false;
  };

  // 0) Izin rangkuman dicabut: rangkuman yang pernah dikirim dihapus dari sisi Cecilia, bukan dibiarkan kedaluwarsa. Dicoba lagi tiap putaran sampai berhasil.
  if (!izinRangkuman(db) && meta(db, 'rangkuman_terakhir') > 0) { const x = await call('/ringkasan', { uid, hapus: true }); if (x.ok) { setMeta(db, 'rangkuman_terakhir', 0); log('meow.rangkuman_dicabut', {}); } }

  // 1) Jawaban yang menunggu hasil didahulukan: pemakainya menunggu, dan jawaban baru boleh menjadi bahan sesudah diperiksa.
  const dijawab = db.prepare(`SELECT s.id, s.pertanyaan, j.kunci, w.teks AS jawaban FROM soal s JOIN jejak j ON j.item_id = s.id JOIN raw w ON w.id = s.jawaban_id
    WHERE s.status = 'dijawab' AND s.tipe = 'essay' AND j.kunci IS NOT NULL AND s.id NOT IN (SELECT soal_id FROM nilai WHERE status = 'ok') ORDER BY s.urutan`).all()
    .filter((s) => pekerjaan.boleh(db, 'nilai:' + s.id, now, versiPrompt('nilai'))).slice(0, RULES.nilaiPerPutaran);
  const simpanNilai = db.prepare(`INSERT INTO nilai(soal_id, nilai, catatan, status, dibuat, hasil, kritik, rinci) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(soal_id) DO UPDATE SET nilai = excluded.nilai, catatan = excluded.catatan, status = excluded.status, dibuat = excluded.dibuat, hasil = excluded.hasil, kritik = excluded.kritik, rinci = excluded.rinci WHERE nilai.status <> 'ok'`);
  for (const s of dijawab) {
    const kunci = 'nilai:' + s.id; let x = await call('/nilai', { uid, soal: s.pertanyaan, jawaban: s.jawaban, kunci: s.kunci });
    if (x.ok && x.body.status !== 'ok') x = { ok: false, tunda: false, kode: x.body.alasan || 'gagal' };
    if (!x.ok) { const h = luput(x, kunci, 'nilai', { versi: versiPrompt('nilai') }); if (h === true) { tunda('nilai', x); if (setahap(x)) break; return r; } if (h === 'menyerah') simpanNilai.run(s.id, null, x.kode ?? null, 'gagal', now, null, null, null); continue; }
    const b = x.body, hasil = hasilDari(b), isi = `${HASIL_JAWAB[hasil]}.${b.catatan ? ` ${b.catatan}` : ''}`; simpanNilai.run(s.id, b.nilai, b.catatan ?? null, 'ok', now, hasil, b.kritik ? JSON.stringify(b.kritik) : null, b.poin ? JSON.stringify(b.poin) : null); ulangEsai(db, s.id, b.nilai, now);
    catatAsal(db, 'nilai:' + s.id, { tugas: 'nilai', versi: b.versi, model: b.model }, now); catatHasil(db, { jenis: 'nilai', ref: s.id, judul: s.pertanyaan, isi, promptVersi: b.versi, model: b.model }, now); pekerjaan.selesai(db, kunci); r.nilai++;
    addInbox(uid, { judul: 'Hasil penilaian', isi: `Soal: ${s.pertanyaan.slice(0, 300)}\nHasil: ${isi}` }, now);
  }

  // 2) Raw -> Polished (putaran 7: gabung/lebur/pecah oleh Cecilia, dengan jeda 5 menit sejak Raw terbaru)
  const su = await susunUser(uid, { call, now, log });
  if (su.tunda && su.semua !== false) { tunda('susun', su); if (!setahap(su)) return r; }
  if (su.ran) { r.rapikan = (su.baru || 0) + (su.ubah || 0) + (su.asli || 0); tolak(su.ditolak); }
  nodeDb(uid);

  // 3) Learning List: beberapa bagian catatan diuji dengan Adiksimba tiap putaran, Raw terbaru dulu (sapuan.js).
  const sa = await sapuUser(uid, { call, now, log, luput }); r.topik = sa.terkirim; r.soal = sa.soal; r.sapuan = { bagian: sa.bagian, kata: sa.kata, usul: sa.usul, soal: sa.soal }; tolak(sa.ditolak); if (sa.henti) return tunda('adiksimba', sa.henti);

  // 4) Soal lain (kuis dan jenis tambahan): tiap bagian catatan diminta soalnya sampai habis (soal.js).
  const so = await isiSoal(uid, { call, now, log, luput }); r.soal = sa.soal + so.soal; r.bank = { mode: so.mode, panggilan: so.panggilan }; tolak(so.ditolak); for (const c of so.contoh) simpanContoh(db, c.tugas, c.isi, now); if (so.henti) return tunda('soal', so.henti);

  // 5) Rangkuman ke Cecilia (satu-satunya yang masih lewat pintu, #106): hanya bila pemakai mengizinkan (pengaturan izin_rangkuman, bawaan mati), paling sering sekali sehari (173 I.4)
  if (izinRangkuman(db) && now - meta(db, 'rangkuman_terakhir') >= RANGKUMAN.jedaMs) {
    const teks = buatRangkuman(db, now);
    if (teks) { const x = await call('/ringkasan', { uid, ringkasan: teks }); if (x.ok) { setMeta(db, 'rangkuman_terakhir', now); r.rangkuman = 1; } }
    else setMeta(db, 'rangkuman_terakhir', now);
  }
  return r;
}

export const izinRangkuman = (db) => { try { return JSON.parse(db.prepare("SELECT v FROM pengaturan WHERE k = 'izin_rangkuman'").get()?.v || 'false') === true; } catch { return false; } };
/** Rangkuman dibuat KODE (tanpa model): topik dan bidang yang dipelajari 7 hari terakhir, maks 3 kalimat; tanpa isi Raw, jawaban, atau nilai. */
export function buatRangkuman(db, now = Date.now()) {
  const dari = now - RANGKUMAN.hariMs;
  const rows = db.prepare(`SELECT DISTINCT t.judul, t.bidang FROM raw w JOIN topik t ON t.id = w.topik_id WHERE w.dihapus IS NULL AND w.jenis = 'hasil_belajar' AND w.diterima >= ? ORDER BY w.diterima DESC`).all(dari);
  if (!rows.length) return '';
  const judul = [...new Set(rows.map((x) => String(x.judul).replace(/^pelajari\s+(tentang\s+)?/i, '').replace(/[.!?]/g, '').trim()))].filter(Boolean).slice(0, RANGKUMAN.topikMaks);
  const hit = new Map(); for (const x of rows) for (const b of JSON.parse(x.bidang || '[]')) hit.set(b, (hit.get(b) || 0) + 1);
  const bidang = [...hit.entries()].sort((a, b) => b[1] - a[1]).slice(0, RANGKUMAN.bidangMaks).map(([b]) => String(b).replace(/[.!?]/g, ''));
  let t = `Seminggu terakhir sedang mempelajari ${judul.join(', ')}.${bidang.length ? ` Bidang yang paling sering: ${bidang.join(', ')}.` : ''}`;
  if (codePoints(t) > 400) t = [...t].slice(0, 399).join('').replace(/[,\s]+\S*$/, '') + '.';
  return t;
}

/** Reset di tengah pekerjaan bukan galat: hasilnya memang harus dibuang. */
const gagal = (e, log, rinci) => (e instanceof DataDireset ? log('meow.dihentikan', { ...rinci, sebab: 'reset' }) : log('meow.gagal', { ...rinci, err: ringkasGalat(e) }));
/** Putaran 7: pemicu cepat (tiap menit) untuk Raw → Polished (jeda 5 menit diatur di susunUser). Putaran 19: juga analisis Input Manual (19.3),
 *  yang tidak menunggu giliran Learning List dan tidak menjalankan pekerjaan lain. o.akun(uid) = label akun anonim untuk log (19.6.5). */
export async function susunSemua(uids, o = {}) {
  const log = o.log || (() => {}); const a = (uid) => (o.akun ? { a: o.akun(uid) } : {});
  for (const uid of uids) {
    try { const v = await susunUser(uid, o); if (v.ran) log('meow.susun', { ...a(uid), baru: v.baru, ubah: v.ubah, asli: v.asli, ditolak: v.ditolak, ...(v.bentuk ? { bentuk: v.bentuk } : {}), ...(v.perbaikan ? { perbaikan: v.perbaikan } : {}) }); }
    catch (e) { gagal(e, log, { ...a(uid), tahap: 'susun' }); }
    try { const m = await manualUser(uid, o); if (m.ran) log('manual.analisis', { ...a(uid), status: m.status, proses: m.proses, topik: m.topik, ditolak: m.ditolak, ms: m.ms }); else if (m.alasan === 'memori') log('manual.tunda_memori', { ...a(uid), ruang: m.ruang, butuh: m.butuh }); if (m.tunda) break; }
    catch (e) { gagal(e, log, { ...a(uid), tahap: 'manual' }); }
  }
}

/** #80: contoh soal yang ditolak disimpan di basis data akunnya sendiri (20 terakhir per tugas, 7 hari; dulu bercampur antar akun di folder bot). Tidak pernah dicatat di log. */
const CONTOH_MAKS = 20;
function simpanContoh(db, tugas, contoh, now) {
  if (!contoh?.length) return; const ins = db.prepare('INSERT INTO ai_contoh(tugas, alasan, data, waktu) VALUES (?, ?, ?, ?)'); for (const c of contoh.slice(0, 5)) { const { alasan, ...data } = c; ins.run(tugas, String(alasan), JSON.stringify(data).slice(0, 4000), now); }
  db.prepare('DELETE FROM ai_contoh WHERE tugas = ? AND no NOT IN (SELECT no FROM ai_contoh WHERE tugas = ? ORDER BY no DESC LIMIT ?)').run(tugas, tugas, CONTOH_MAKS);
}

/** Satu putaran untuk semua akun, bergilir. Hanya sebab yang mengenai semua akun (gateway mati, tanpa kunci, jatah habis) yang menghentikannya. */
let giliran = 0;
export async function putaran(uids, o = {}) {
  const log = o.log || (() => {}); const out = {}; const mulai = uids.length ? giliran++ % uids.length : 0;   // akun digilir: jatah harian tidak selalu habis di akun pertama
  for (const uid of [...uids.slice(mulai), ...uids.slice(0, mulai)]) {
    try { out[uid] = await putaranUser(uid, o); const v = out[uid]; log('meow.putaran', { ...(o.akun ? { a: o.akun(uid) } : {}), rapikan: v.rapikan, topik: v.topik, soal: v.soal, nilai: v.nilai, rangkuman: v.rangkuman, tunda: v.tunda, ditolak: v.ditolak, ...(v.sapuan?.bagian ? { sapuan: v.sapuan } : {}), ...(v.bank ? { bank: v.bank } : {}) }); if (v.tunda && v.semua !== false) break; }
    catch (e) { gagal(e, log, o.akun ? { a: o.akun(uid) } : {}); }
  }
  return out;
}
