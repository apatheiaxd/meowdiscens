// Pembuat soal Assessment. Dua sumber:
//   Adiksimba : pertanyaan sapuan yang ternyata SUDAH terjawab di catatan (sapuan.js); jawabannya menjadi kunci, jadi tidak ada panggilan AI tambahan.
//   lainnya   : tiap bagian catatan diminta soalnya sampai tidak ada lagi yang baru, lalu berhenti sampai catatannya berubah. Jumlah soal tidak dibatasi.
// Hal yang sama tidak ditanyakan dua kali: tiap soal baru dibandingkan dengan semua soal yang pernah ada, termasuk yang sudah dijawab atau dilaporkan.
import { userDb, addSoalCecilia, catatAsal } from './sync.js';
import { semuaBagian, kunciBagian, kerabat } from './bagian.js';
import { daftarJenis } from './jenis-soal.js';
import { acakPilihan } from './bank.js';
import { pengenalFokus, bakukan } from './bidang.js';
import { versiPrompt } from './ai/prompt.js';
import { intiTanya, soalSama, kutipanSah, normal, padanAkar, pokokUraian, uraianSama } from './ai/pagar.js';
import * as pekerjaan from './ai/pekerjaan.js';

/** `kosongMaks` = panggilan berturut-turut tanpa soal baru sebelum sebuah bagian dianggap habis: satu saja bisa kebetulan. */
export const SOAL = Object.freeze({ perPutaran: 2, jumlah: 3, sudahMaks: 60, kosongMaks: 2 });
const SKEMA = `CREATE TABLE IF NOT EXISTS soal_cek(ref TEXT NOT NULL, bagian INTEGER NOT NULL, jenis TEXT NOT NULL, sidik TEXT NOT NULL, dicek INTEGER NOT NULL, ke INTEGER NOT NULL DEFAULT 1,
  dibuat INTEGER NOT NULL DEFAULT 0, kosong INTEGER NOT NULL DEFAULT 0, tuntas INTEGER, PRIMARY KEY(ref, bagian, jenis));`;
const siap = new WeakSet();
export function soalDb(uid) { const db = userDb(uid); if (!siap.has(db)) { db.exec(SKEMA); siap.add(db); } return db; }
const J = (t, d) => { try { return JSON.parse(t) ?? d; } catch { return d; } };
const rapat = (s) => normal(s).trim();

/** Penyaring soal kembar satu akun. Soal yang lolos ikut diingat, jadi satu putaran tidak membuat dua yang sama. */
export function penyaring(db) {
  const inti = db.prepare('SELECT pertanyaan FROM soal WHERE asal IS NULL').all().map((s) => intiTanya(s.pertanyaan)); const kuis = new Map();
  for (const s of db.prepare("SELECT s.pilihan, j.kunci, j.sumber FROM soal s JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.tipe = 'kuis' AND s.asal IS NULL").all()) { const p = J(s.pilihan, {}); if (p[s.kunci]) for (const id of J(s.sumber, [])) kuis.set(`${id}|${rapat(p[s.kunci])}`, true); }
  const uraian = db.prepare("SELECT s.pertanyaan, j.kunci FROM soal s JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.tipe = 'essay' AND s.asal IS NULL AND j.kunci IS NOT NULL").all().map((s) => pokokUraian(s.pertanyaan, s.kunci));
  return {
    sama: (teks) => { const x = intiTanya(teks); return inti.some((y) => soalSama(x, y)); },
    /** Jawaban yang sama dari catatan yang sama = hal yang sama, walau kalimat tanyanya lain. */
    samaJawaban: (ids, benar) => [...ids].some((id) => kuis.has(`${id}|${rapat(benar)}`)),
    samaUraian: (teks, kunci) => { const x = pokokUraian(teks, kunci); return uraian.some((y) => uraianSama(x, y)); }, ingatUraian: (teks, kunci) => uraian.push(pokokUraian(teks, kunci)),
    ingat: (teks, ids = [], benar = null) => { inti.push(intiTanya(teks)); if (benar !== null) for (const id of ids) kuis.set(`${id}|${rapat(benar)}`, true); },
  };
}

/** Simpan pertanyaan Adiksimba yang jawabannya ada di catatan. `terjawab`: {teks, bidang, kutipan, poin}. @returns {number} soal baru */
export function simpanTerjawab(uid, bagian, terjawab, { versi = null, model = null, nama = [] } = {}, now = Date.now()) {
  if (!terjawab?.length) return 0; const db = soalDb(uid); const p = penyaring(db); let n = 0; let semua = null;
  for (const t of terjawab) {
    if (!t.poin?.length || p.sama(t.teks)) continue; const isi = t.poin.map((x) => `- ${x}`).join('\n'); if (p.samaUraian(t.teks, isi)) continue; let ref = bagian.ref;
    if (!kutipanSah(t.kutipan, `${bagian.judul}\n${bagian.teks}`)) { semua ||= semuaBagian(db); ref = semua.find((b) => kutipanSah(t.kutipan, b.teks))?.ref || ref; }   // jawabannya ada di catatan lain: soalnya ikut catatan itu, juga saat catatan itu dihapus
    const id = addSoalCecilia(uid, { jenis: 'adiksimba', pertanyaan: t.teks, kunci: isi, jejak: [ref], tipe: 'essay', bidang: bakukan(t.bidang, nama) }, now);
    catatAsal(db, id, { tugas: 'adiksimba', versi, model, bukti: t.kutipan }, now); p.ingat(t.teks); p.ingatUraian(t.teks, isi); n++;
  }
  return n;
}

/** Bidang tiap hal di satu bagian, menurut sapuan yang sudah membacanya. */
const halBagian = (cek) => J(cek?.hasil, []).filter((h) => h?.nama);
/**
 * Antrean pembuatan soal: `baru` = bagian yang belum pernah diminta soal jenis itu atau isinya berubah, bidang yang difokuskan dulu; `lanjut` = masih menghasilkan soal
 * baru saat terakhir diminta. Bagian yang belum disapu menunggu, karena bidang soalnya berasal dari sapuan.
 */
export function antreanSoal(db, jenis = daftarJenis()) {
  const buat = jenis.filter((j) => j.id !== 'adiksimba'); const ada = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'adiksimba_cek'").get();
  const sapu = new Map(ada ? db.prepare('SELECT ref, bagian, sidik, hasil FROM adiksimba_cek').all().map((x) => [kunciBagian(x), x]) : []); const cek = new Map(db.prepare('SELECT * FROM soal_cek').all().map((x) => [`${kunciBagian(x)}|${x.jenis}`, x]));
  const baru = [], lanjut = [], menunggu = [], hidup = new Set(); let selesai = 0; const fokus = pengenalFokus(db);
  for (const b of semuaBagian(db)) {
    const s = sapu.get(kunciBagian(b)); const tersapu = s?.sidik === b.sidik || pekerjaan.lihat(db, `adiksimba:${kunciBagian(b)}`)?.status === 'menyerah'; const hal = s?.sidik === b.sidik ? halBagian(s) : [];
    for (const j of buat) {
      const k = `${kunciBagian(b)}|${j.id}`; const c = cek.get(k); hidup.add(k); const g = { ...b, jenis: j, hal, cek: c?.sidik === b.sidik ? c : null };
      if (g.cek?.tuntas) selesai++; else if (!tersapu) menunggu.push(g); else (g.cek ? lanjut : baru).push(g);
    }
  }
  for (const [k, c] of cek) if (!hidup.has(k) && buat.some((j) => j.id === c.jenis)) db.prepare('DELETE FROM soal_cek WHERE ref = ? AND bagian = ? AND jenis = ?').run(c.ref, c.bagian, c.jenis);
  const utama = (g) => Number(fokus(g.hal.flatMap((h) => h.bidang || []))); baru.sort((x, y) => utama(y) - utama(x)); lanjut.sort((x, y) => x.cek.dicek - y.cek.dicek);
  return { baru, lanjut, menunggu, selesai };
}
/** Pertanyaan yang pernah dibuat dari catatan ini atau kerabatnya, terbaru dulu: ditunjukkan ke pembuat supaya ia mencari hal lain. */
function sudahDitanya(db, ids) {
  const out = []; for (const s of db.prepare("SELECT s.pertanyaan, j.sumber FROM soal s JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.asal IS NULL ORDER BY s.dibuat DESC").all()) { if (out.length >= SOAL.sudahMaks) break; if (J(s.sumber, []).some((x) => ids.has(String(x)))) out.push(s.pertanyaan); }
  return out;
}
/** Bidang soal = bidang hal yang ditanyakannya; bila tidak jelas, bidang hal pertama di bagian itu. */
function bidangSoal(hal, teks) { const cocok = hal.map((h) => [padanAkar(h.nama, teks), h]).sort((a, b) => b[0] - a[0])[0]; return (cocok && cocok[0] >= 0.5 ? cocok[1].bidang : null) || hal.find((h) => h.bidang?.length)?.bidang || []; }

/** Satu giliran pembuatan soal untuk satu akun. `luput` = aturan percobaan milik pekerja. @returns {Promise<{soal:number, panggilan:number, ditolak:object, henti:object|null, mode:string, contoh:object[]}>} */
export async function isiSoal(uid, { call, now = Date.now(), log = () => {}, luput }) {
  const db = soalDb(uid); const r = { soal: 0, panggilan: 0, ditolak: {}, henti: null, mode: 'tunggu', contoh: [] }; const tolak = (k, n = 1) => { r.ditolak[k] = (r.ditolak[k] || 0) + n; };
  const q = antreanSoal(db); const kunci = (g) => `soal:${kunciBagian(g)}:${g.jenis.id}`; const versi = (g) => versiPrompt(g.jenis.cara === 'memilih' ? 'kuis' : 'esai');
  const giliran = [...q.baru, ...q.lanjut].filter((g) => pekerjaan.boleh(db, kunci(g), now, versi(g))).slice(0, SOAL.perPutaran); if (!giliran.length) return r; r.mode = 'isi'; const p = penyaring(db);
  for (const g of giliran) {
    const ids = kerabat(db, g.ref); const tipe = g.jenis.cara === 'memilih' ? 'kuis' : 'essay'; const arti = `${g.jenis.petunjuk}${g.jenis.contoh ? `; contoh bentuknya, bukan isinya: "${g.jenis.contoh}"` : ''}`;
    const x = await call('/butir', { uid, tujuan: 'soal', tipe, jenis: g.jenis.nama, arti, kutipan: [{ id: g.ref, judul: g.judul, teks: g.teks }], jumlah: SOAL.jumlah, sudah: sudahDitanya(db, ids) }); r.panggilan++;
    if (!x.ok) { if (luput(x, kunci(g), 'soal', { versi: versi(g) }) === true) { r.henti = x; break; } continue; }
    let n = 0;
    for (const b of x.body.butir || []) {
      if (p.sama(b.teks) || (tipe === 'kuis' ? p.samaJawaban(ids, b.benar) : p.samaUraian(b.teks, b.kunci))) { tolak('mirip'); continue; }
      const dasar = { jenis: g.jenis.id, pertanyaan: b.teks, jejak: [g.ref], tipe, bidang: bidangSoal(g.hal, `${b.teks} ${b.benar || ''} ${b.bukti || ''}`) }; let id;
      if (tipe === 'kuis') { if (typeof b.benar !== 'string' || b.pengecoh?.length !== 3) { tolak('bukan-kuis'); continue; } id = addSoalCecilia(uid, { ...dasar, ...acakPilihan(b.benar, b.pengecoh) }, now); }
      else { if (!b.kunci) { tolak('tanpa-kunci'); continue; } id = addSoalCecilia(uid, { ...dasar, kunci: b.kunci }, now); }
      catatAsal(db, id, { tugas: tipe === 'kuis' ? 'kuis' : 'esai', versi: x.body.versi, model: x.body.model, bukti: b.bukti }, now); p.ingat(b.teks, ids, tipe === 'kuis' ? b.benar : null); if (tipe !== 'kuis') p.ingatUraian(b.teks, b.kunci); n++;
    }
    for (const [k, v] of Object.entries(x.body.ditolak || {})) tolak(k, v); if (x.body.contoh?.length) r.contoh.push({ tugas: tipe === 'kuis' ? 'kuis' : 'esai', isi: x.body.contoh });
    const kosong = n ? 0 : (g.cek?.kosong || 0) + 1; const tuntas = kosong >= SOAL.kosongMaks ? now : null;
    db.prepare('INSERT INTO soal_cek(ref, bagian, jenis, sidik, dicek, ke, dibuat, kosong, tuntas) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(ref, bagian, jenis) DO UPDATE SET sidik = excluded.sidik, dicek = excluded.dicek, ke = CASE WHEN soal_cek.sidik = excluded.sidik THEN soal_cek.ke + 1 ELSE 1 END, dibuat = CASE WHEN soal_cek.sidik = excluded.sidik THEN soal_cek.dibuat + excluded.dibuat ELSE excluded.dibuat END, kosong = excluded.kosong, tuntas = excluded.tuntas')
      .run(g.ref, g.bagian, g.jenis.id, g.sidik, now, n, kosong, tuntas);
    pekerjaan.selesai(db, kunci(g)); r.soal += n; log('meow.soal', { jenis: g.jenis.id, ruang: g.ruang, ke: (g.cek?.ke || 0) + 1, soal: n, tuntas: !!tuntas });
  }
  return r;
}
