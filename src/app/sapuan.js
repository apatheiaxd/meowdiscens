// Sapuan Adiksimba: catatan Raw dan Polished satu akun diuji bergiliran dengan enam pertanyaan dasar; yang belum terjawab menjadi butir Learning List, yang sudah
// terjawab menjadi soal Assessment (soal.js).
// Raw terbaru selalu di depan, lalu Polished yang baru atau berubah, lalu pengecekan ulang catatan lama. Hasilnya dikumpulkan di `adiksimba_usul` dan dikirim
// sebagai paket lewat Inbox; paket yang belum dibaca menahan pengiriman, bukan pengecekan.
import { userDb, catatAsal, artiDariCatatan } from './sync.js';
import { topikTerlapor } from './hasil.js';
import { kirimPaket, barisPaket } from './paket.js';
import { versiPrompt } from './ai/prompt.js';
import { soalSama } from './ai/pagar.js';
import * as pekerjaan from './ai/pekerjaan.js';
import { semuaBagian, kunciBagian } from './bagian.js';
import { simpanTerjawab } from './soal.js';
import { bakukan, daftarArti, namaDipakai, pengenalFokus, calonBidang, pilahBidang, tanyaBidang } from './bidang.js';

/** `versi` naik = semua catatan disapu ulang dari awal, karena hasil yang disimpan sapuan berubah. `bidangPaket` = pertanyaan bidang baru paling banyak per paket. */
export const SAPUAN = Object.freeze({ perPutaran: 3, ulangMs: 7 * 86400_000, ulangPerHari: 12, usulPaket: 20, bidangPaket: 5, paketJedaMs: 3600_000, versi: 2 });
const SKEMA = `CREATE TABLE IF NOT EXISTS adiksimba_cek(ref TEXT NOT NULL, bagian INTEGER NOT NULL, ruang TEXT NOT NULL, sidik TEXT NOT NULL, kata INTEGER NOT NULL, dicek INTEGER NOT NULL, ke INTEGER NOT NULL DEFAULT 1, hasil TEXT, PRIMARY KEY(ref, bagian));
CREATE TABLE IF NOT EXISTS adiksimba_usul(no INTEGER PRIMARY KEY AUTOINCREMENT, tanya TEXT NOT NULL, istilah TEXT NOT NULL, kata TEXT NOT NULL, bidang TEXT NOT NULL DEFAULT '[]', bukti TEXT, baru INTEGER NOT NULL DEFAULT 0, ruang TEXT NOT NULL, ref TEXT NOT NULL, bagian INTEGER NOT NULL, versi TEXT, model TEXT, dibuat INTEGER NOT NULL, paket TEXT, dikirim INTEGER);`;
const siap = new WeakSet();
export function sapuDb(uid) {
  const db = userDb(uid); if (siap.has(db)) return db; db.exec(SKEMA);
  if (!db.prepare('PRAGMA table_info(adiksimba_cek)').all().some((c) => c.name === 'versi')) db.exec('ALTER TABLE adiksimba_cek ADD COLUMN versi INTEGER');
  siap.add(db); return db;
}

const J = (t, d) => { try { return JSON.parse(t); } catch { return d; } };
const meta = (db, k) => Number(db.prepare('SELECT v FROM meta WHERE k = ?').get(k)?.v || 0);
const setMeta = (db, k, v) => db.prepare('INSERT INTO meta(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));
const awalHari = (now) => now - ((now + 7 * 3600_000) % 86400_000);

/**
 * Antrean akun ini: `baru` (belum pernah dicek atau isinya berubah; Raw terbaru dulu, lalu Polished), `ulang` (sudah lewat seminggu, yang paling lama dulu), dan
 * `segar` (belum perlu). Catatan yang sudah hilang atau berubah ikut dibersihkan bersama usulannya yang belum terkirim.
 */
export function antrean(db, now = Date.now()) {
  const kunci = kunciBagian; const cek = new Map(db.prepare('SELECT ref, bagian, sidik, dicek, ke, versi FROM adiksimba_cek').all().map((x) => [kunci(x), x])); const baru = [], ulang = [], segar = []; const ada = new Set();
  for (const b of semuaBagian(db)) {
    const c = cek.get(kunci(b)); const sama = c?.sidik === b.sidik; if (sama) ada.add(kunci(b));
    if (!sama || c.versi !== SAPUAN.versi) baru.push(b); else (now - c.dicek >= SAPUAN.ulangMs ? ulang : segar).push({ ...b, dicek: c.dicek, ke: c.ke });
  }
  for (const [k, c] of cek) if (!ada.has(k)) { db.prepare('DELETE FROM adiksimba_cek WHERE ref = ? AND bagian = ?').run(c.ref, c.bagian); db.prepare('DELETE FROM adiksimba_usul WHERE ref = ? AND bagian = ? AND dikirim IS NULL').run(c.ref, c.bagian); }
  ulang.sort((a, b) => a.dicek - b.dicek); return { baru, ulang, segar };
}
/** Judul butir tanpa awalan bentuk lama. */
const inti = (t) => String(t).replace(/^\s*pelajari\s+(?:tentang\s+)?/i, '');
/** Yang sudah pernah ditanyakan: isi Learning List berstatus apa pun, usulan yang dilaporkan, dan usulan yang menunggu dikirim. `selesai` = sudah dijawab pemakai, jadi masih boleh diuji untuk Assessment. */
export const sudahDitanya = (db) => [...db.prepare("SELECT judul, status = 'selesai' AS selesai FROM topik").all(), ...topikTerlapor(db)].map((t) => ({ teks: inti(t.judul), ...(t.selesai ? { selesai: true } : {}) })).concat(db.prepare('SELECT tanya AS teks, istilah, kata, dikirim FROM adiksimba_usul').all().map(({ dikirim, ...u }) => (dikirim && db.prepare("SELECT 1 FROM topik WHERE judul = ? AND status = 'selesai'").get(u.teks) ? { ...u, selesai: true } : u)));
const alasan = (u) => u.ruang === 'bidang' ? 'Bidang baru: jawabanmu menjadi deskripsinya.' : `${u.baru ? 'Istilah yang cocok untuk bagian ini' : 'Belum terjawab di catatanmu'}: “${String(u.bukti || '').slice(0, 160)}”`;

/**
 * Nama bidang dari AI yang belum punya deskripsi ditanyakan dulu ("Apa itu <bidang>?"); sesudah dijawab, bidangnya jadi beserta deskripsi itu. Calon yang pertanyaannya
 * sudah pernah dijawab langsung memakai jawaban lamanya.
 */
function tanyakanBidang(uid, db, now) {
  const usul = db.prepare('SELECT bidang FROM adiksimba_usul WHERE dikirim IS NULL').all().flatMap((u) => J(u.bidang, [])); const menunggu = db.prepare("SELECT COUNT(*) AS n FROM adiksimba_usul WHERE dikirim IS NULL AND ruang = 'bidang'").get().n; let sisa = SAPUAN.bidangPaket - menunggu;
  const sudah = sudahDitanya(db); const ins = db.prepare("INSERT INTO adiksimba_usul(tanya, istilah, kata, bidang, bukti, baru, ruang, ref, bagian, dibuat) VALUES (?, ?, 'apa', '[]', NULL, 0, 'bidang', '', 0, ?)");
  for (const nama of calonBidang(db, usul)) { if (artiDariCatatan(uid, nama, now) || sisa <= 0) continue; const tanya = tanyaBidang(nama); if (sudah.some((y) => soalSama(y.teks, tanya))) continue; ins.run(tanya, nama, now); sudah.push({ teks: tanya }); sisa--; }
}
/** Kirim usulan yang menunggu sebagai satu paket, pertanyaan bidang dan yang bidangnya difokuskan dulu: hanya bila paket sebelumnya sudah dibaca, dan sudah terkumpul satu paket penuh atau tidak ada catatan baru yang masih antre. */
export function kirimUsul(uid, { now = Date.now(), masihBaru = false } = {}) {
  const db = sapuDb(uid); tanyakanBidang(uid, db, now); const sudah = db.prepare('SELECT judul FROM topik').all().map((t) => inti(t.judul)); const a = [];
  for (const u of db.prepare('SELECT * FROM adiksimba_usul WHERE dikirim IS NULL ORDER BY no').all()) { if (sudah.some((t) => soalSama(t, u.tanya))) db.prepare('DELETE FROM adiksimba_usul WHERE no = ?').run(u.no); else a.push(u); }   // ditambahkan sendiri selagi menunggu
  if (!a.length || (masihBaru && a.length < SAPUAN.usulPaket) || now - meta(db, 'll_terakhir') < SAPUAN.paketJedaMs) return 0;
  if (db.prepare("SELECT 1 FROM inbox WHERE paket IS NOT NULL AND dibaca IS NULL AND judul LIKE 'Learning List%'").get()) return 0;
  const fokus = pengenalFokus(db); const utama = (u) => (u.ruang === 'bidang' ? 2 : Number(fokus(J(u.bidang, [])))); a.sort((x, y) => utama(y) - utama(x));
  const p = a.slice(0, SAPUAN.usulPaket); const berkas = p.map((u, i) => barisPaket(i + 1, { judul: u.tanya, bidang: pilahBidang(db, J(u.bidang, [])).ada })).join('\n') + '\n';
  const k = kirimPaket(uid, { judul: `Learning List: ${p.length} pertanyaan baru`, isi: p.map((u) => `• ${u.tanya}`).join('\n') + '\nKetuk konfirmasi untuk menambahkan semuanya ke Learning List.', data: berkas, hasil: p.map((u) => ({ judul: u.tanya, isi: alasan(u), promptVersi: u.versi, model: u.model })) }, now); if (!k) return 0;
  const set = db.prepare('UPDATE adiksimba_usul SET paket = ?, dikirim = ? WHERE no = ?'); for (const u of p) set.run(k.paket.id, now, u.no);
  catatAsal(db, k.paket.id, { tugas: 'adiksimba', versi: p[0].versi, model: p[0].model }, now); setMeta(db, 'll_terakhir', now); return p.length;
}

/**
 * Satu giliran sapuan untuk satu akun. `luput(x, kunci, tugas)` = aturan percobaan milik pekerja: true bila sebabnya mengenai semua, jadi putaran berhenti.
 * @returns {Promise<{bagian:number, kata:number, usul:number, soal:number, terkirim:number, ditolak:object, henti:object|null}>}
 */
export async function sapuUser(uid, { call, now = Date.now(), log = () => {}, luput }) {
  const db = sapuDb(uid); const r = { bagian: 0, kata: 0, usul: 0, soal: 0, terkirim: 0, ditolak: {}, henti: null }; const versi = versiPrompt('adiksimba'); const q = antrean(db, now); let sisaBaru = q.baru.length;
  const sisaUlang = Math.max(0, SAPUAN.ulangPerHari - db.prepare('SELECT COUNT(*) AS n FROM adiksimba_cek WHERE ke > 1 AND dicek >= ?').get(awalHari(now)).n);
  const boleh = (b) => pekerjaan.boleh(db, `adiksimba:${b.ref}#${b.bagian}`, now, versi); const giliran = [...q.baru.filter(boleh), ...q.ulang.filter(boleh).slice(0, sisaUlang)].slice(0, SAPUAN.perPutaran);
  const dihapus = giliran.length ? db.prepare("SELECT judul, bidang, hapus_sebab AS sebab, hapus_alasan AS alasan FROM topik WHERE status = 'ditahan' AND dihapus IS NOT NULL ORDER BY dihapus DESC LIMIT 20").all().map((t) => ({ ...t, bidang: J(t.bidang, []) })) : [];
  const arti = new Map(daftarArti(db).map((x) => [x.nama, x.teks]));
  for (const b of giliran) {
    const kunci = `adiksimba:${b.ref}#${b.bagian}`; const sudah = sudahDitanya(db); const nama = namaDipakai(db, db.prepare('SELECT bidang FROM adiksimba_usul WHERE dikirim IS NULL').all().flatMap((u) => J(u.bidang, []))); const x = await call('/adiksimba', { uid, teks: b.teks, judul: b.judul, sudah, soal: db.prepare("SELECT pertanyaan FROM soal WHERE jenis_assessment = 'adiksimba' AND asal IS NULL").all().map((s) => s.pertanyaan), ...(nama.length ? { bidang: nama.map((n) => ({ nama: n, ...(arti.get(n) ? { arti: arti.get(n) } : {}) })) } : {}), ...(dihapus.length ? { dihapus } : {}) });
    if (!x.ok) { if (luput(x, kunci, 'adiksimba', { versi }) === true) { r.henti = x; break; } continue; }
    const uji = { terjawab: 0, belum: 0, tidak_cocok: 0 }; for (const h of x.body.hal || []) for (const v of Object.values(h.uji || {})) if (v in uji) uji[v]++;
    const ins = db.prepare('INSERT INTO adiksimba_usul(tanya, istilah, kata, bidang, bukti, baru, ruang, ref, bagian, versi, model, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'); const butir = (x.body.butir || []).filter((u) => !sudah.some((y) => soalSama(y.teks, u.teks)));
    for (const u of butir) ins.run(u.teks, u.istilah, u.kata, JSON.stringify(bakukan(u.bidang, nama)), u.bukti || null, u.baru ? 1 : 0, b.ruang, b.ref, b.bagian, x.body.versi ?? null, x.body.model ?? null, now);
    const soal = simpanTerjawab(uid, b, x.body.terjawab, { versi: x.body.versi ?? null, model: x.body.model ?? null, nama }, now); const hal = (x.body.hal || []).map((h) => ({ ...h, bidang: bakukan(h.bidang, nama) }));
    db.prepare('INSERT INTO adiksimba_cek(ref, bagian, ruang, sidik, kata, dicek, ke, hasil, versi) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(ref, bagian) DO UPDATE SET ruang = excluded.ruang, sidik = excluded.sidik, kata = excluded.kata, dicek = excluded.dicek, ke = CASE WHEN adiksimba_cek.sidik = excluded.sidik AND adiksimba_cek.versi = excluded.versi THEN adiksimba_cek.ke + 1 ELSE 1 END, hasil = excluded.hasil, versi = excluded.versi')
      .run(b.ref, b.bagian, b.ruang, b.sidik, b.kata, now, JSON.stringify(hal), SAPUAN.versi);
    pekerjaan.selesai(db, kunci); r.bagian++; r.kata += b.kata; r.usul += butir.length; r.soal += soal; if (!b.dicek) sisaBaru--; for (const [k, n] of Object.entries(x.body.ditolak || {})) r.ditolak[k] = (r.ditolak[k] || 0) + n;
    log('meow.adiksimba', { ruang: b.ruang, ulang: !!b.dicek, kata: b.kata, usul: butir.length, soal, uji });
  }
  r.terkirim = kirimUsul(uid, { now, masihBaru: sisaBaru > 0 }); return r;
}
/** Keadaan sapuan satu akun, hitungan saja: kata yang sudah dan yang belum disapu, serta usulan yang menunggu dikirim. */
export function keadaanSapuan(uid, now = Date.now()) {
  const db = sapuDb(uid); const q = antrean(db, now); const jum = (a) => ({ bagian: a.length, kata: a.reduce((n, x) => n + x.kata, 0) });
  return { baru: jum(q.baru), ulang: jum(q.ulang), segar: jum(q.segar), usul: db.prepare('SELECT COUNT(*) AS n FROM adiksimba_usul WHERE dikirim IS NULL').get().n, terakhir: db.prepare('SELECT MAX(dicek) AS t FROM adiksimba_cek').get().t ?? null };
}
