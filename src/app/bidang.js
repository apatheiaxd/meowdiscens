// Bidang satu akun (#140): ganti nama (atau gabung ke nama yang sudah ada), hapus, pulihkan. Bidang bukan tabel sendiri: ia label pada topik dan soal,
// jadi mengganti satu nama menyentuh semua topiknya sekaligus. Topik dan soalnya sendiri tidak pernah ikut terhapus.
//   bidang_nama  : nama lama → nama baru, atau NULL bila dihapus; dipakai saat topik atau soal baru datang, supaya nama yang sudah diganti atau dihapus tidak muncul lagi
//   bidang_isi   : deskripsi yang ditulis pemakai sendiri (diketik, disalin dari Raw, atau jawabannya atas "Apa itu <bidang>?"). AI tidak pernah mengisinya.
//                  Sebuah bidang baru ada bila punya deskripsi di sini; nama lain disimpan sebagai calon (kolom `bidang_calon`) dan ditanyakan dulu di Learning List
//   bidang_arsip : bidang yang dihapus beserta topik dan soal yang memakainya, untuk Pulihkan
import { judulKey, normBidang } from './rules.js';
import { tanpaPemicuTopik } from './cari.js';
import { layakSoal } from './ai/pagar.js';

export const SKEMA_BIDANG = `
CREATE TABLE IF NOT EXISTS bidang_nama(kunci TEXT PRIMARY KEY, jadi TEXT, waktu INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bidang_isi(kunci TEXT PRIMARY KEY, nama TEXT NOT NULL, teks TEXT NOT NULL DEFAULT '', dibuat INTEGER NOT NULL, dihapus INTEGER);
CREATE TABLE IF NOT EXISTS bidang_arsip(id TEXT PRIMARY KEY, kunci TEXT NOT NULL, nama TEXT NOT NULL, topik TEXT NOT NULL, soal TEXT NOT NULL, fokus INTEGER NOT NULL, waktu INTEGER NOT NULL);`;
export const BIDANG = Object.freeze({ maksPerTopik: 20, maksFokus: 20, arsipTampil: 100, massal: 50, artiMaks: 200, artiHuruf: 2000 });
const J = (s, d) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : d; } catch { return d; } };
const kunci = judulKey;

/** Nama bidang yang baru datang → nama yang dipakai akun ini sekarang; yang sudah dihapus dibuang. */
export function namaKini(db, daftar) {
  const cari = db.prepare('SELECT jadi FROM bidang_nama WHERE kunci = ?'); const out = new Map();
  for (const b of daftar) {
    let n = b;
    for (let i = 0; i < 10 && n !== null; i++) { const r = cari.get(kunci(n)); if (!r) break; const sama = r.jadi !== null && kunci(r.jadi) === kunci(n); n = r.jadi; if (sama) break; }
    if (n !== null && !out.has(kunci(n))) out.set(kunci(n), n);
  }
  return [...out.values()];
}
/** Sama untuk satu soal (bentuk kanonik bank): yang dihapus kembali ke `umum`. */
export function bidangSoalKini(db, b) { if (!b || b === 'umum') return b; const n = namaKini(db, [b])[0]; return n === undefined ? 'umum' : n === b ? b : normBidang(n); }
/** Untuk perangkat: bidang yang ditulis pemakai beserta deskripsinya. */
export const daftarArti = (db) => db.prepare('SELECT nama, teks FROM bidang_isi WHERE dihapus IS NULL ORDER BY kunci LIMIT ?').all(BIDANG.artiMaks).map((x) => ({ nama: x.nama, teks: x.teks }));
const arti = (db, k) => db.prepare('SELECT * FROM bidang_isi WHERE kunci = ? AND dihapus IS NULL').get(k);
/** Nama yang datang → yang sudah menjadi bidang (punya deskripsi) dan yang masih calon. Nama yang sudah dihapus pemakai dibuang. @returns {{ada:string[], calon:string[]}} */
export function pilahBidang(db, daftar) {
  const punya = new Map(db.prepare("SELECT nama FROM bidang_isi WHERE dihapus IS NULL AND teks <> ''").all().map((x) => [longgar(x.nama), x.nama])); const ada = new Map(), calon = new Map();
  for (const n of namaKini(db, daftar)) { const k = longgar(n); if (!k || k === 'umum') continue; if (punya.has(k)) ada.set(k, punya.get(k)); else if (!calon.has(k)) calon.set(k, n); }
  return { ada: [...ada.values()], calon: [...calon.values()] };
}
/** Calon di semua topik dan soal yang masih terbuka, ditambah `lain`; yang terbanyak dipakai dulu. */
export function calonBidang(db, lain = []) {
  const hit = new Map(); const semua = [...db.prepare("SELECT bidang_calon AS c FROM topik WHERE bidang_calon IS NOT NULL AND status <> 'ditahan'").all(), ...db.prepare("SELECT bidang_calon AS c FROM soal WHERE bidang_calon IS NOT NULL AND status = 'antre'").all()].flatMap((x) => J(x.c, [])).concat(lain);
  for (const n of semua) { const k = longgar(n); if (!k) continue; const x = hit.get(k) || { nama: n, n: 0 }; x.n++; hit.set(k, x); }
  return pilahBidang(db, [...hit.values()].sort((a, b) => b.n - a.n).map((x) => x.nama)).calon;
}
export const tanyaBidang = (nama) => `Apa itu ${nama}?`;
/** Bidangnya baru saja mendapat deskripsi: semua topik dan soal yang menyimpannya sebagai calon langsung memakainya. */
function hidupkanCalon(db, nama, a) {
  const k = longgar(nama); const ubah = [];
  for (const t of db.prepare('SELECT id, bidang, bidang_calon AS c FROM topik WHERE bidang_calon IS NOT NULL').all()) {
    const c = J(t.c, []); const sisa = c.filter((x) => longgar(x) !== k); if (sisa.length === c.length) continue;
    db.prepare('UPDATE topik SET bidang_calon = ? WHERE id = ?').run(sisa.length ? JSON.stringify(sisa) : null, t.id); const l = J(t.bidang, []); if (!l.some((x) => longgar(x) === k)) ubah.push([t.id, [...l, nama]]);
  }
  tulisTopik(db, ubah, a); const soal = [];
  for (const s of db.prepare("SELECT id, bidang, bidang_calon AS c FROM soal WHERE bidang_calon IS NOT NULL").all()) {
    const c = J(s.c, []); const sisa = c.filter((x) => longgar(x) !== k); if (sisa.length === c.length) continue;
    db.prepare('UPDATE soal SET bidang_calon = ? WHERE id = ?').run(sisa.length ? JSON.stringify(sisa) : null, s.id); if (!s.bidang || s.bidang === 'umum') soal.push(s.id);
  }
  tulisSoal(db, soal, normBidang(nama), a);
}
/** Jawaban atas "Apa itu <calon bidang>?" menjadi deskripsinya, persis seperti ditulis. @returns {string|null} nama bidang yang baru jadi */
export function artiDariJawaban(db, judul, teks, c, a, lain = []) {
  const m = /^\s*(?:pelajari\s+)?apa\s+itu\s+(.+?)\s*\?*\s*$/i.exec(String(judul ?? '')); if (!m || !layakSoal(teks)) return null;
  const nama = calonBidang(db, lain).find((x) => longgar(x) === longgar(m[1])); if (!nama) return null;
  return tulisArti(db, nama, [...teks.trim()].slice(0, BIDANG.artiHuruf).join(''), c, a) === 'ok' ? nama : null;
}
/** Tulis deskripsi satu bidang; bidangnya dibuat bila belum ada. Tanpa deskripsi tidak ada bidang. @returns {'ok'|'usang'|'penuh'|'kosong'} */
export function tulisArti(db, nama, teks, c, a) {
  if (!teks) return 'kosong'; const k = kunci(nama); const lama = arti(db, k); if (lama && c.dibuat < lama.dibuat) return 'usang';
  if (!lama && db.prepare('SELECT COUNT(*) AS n FROM bidang_isi WHERE dihapus IS NULL').get().n >= BIDANG.artiMaks) return 'penuh';
  db.prepare('INSERT INTO bidang_isi(kunci, nama, teks, dibuat) VALUES (?, ?, ?, ?) ON CONFLICT(kunci) DO UPDATE SET nama = excluded.nama, teks = excluded.teks, dibuat = excluded.dibuat, dihapus = NULL').run(k, nama, teks, c.dibuat);
  db.prepare('DELETE FROM bidang_nama WHERE kunci = ?').run(k); hidupkanCalon(db, nama, a); a.pancar('pengaturan', a.pengaturan()); return 'ok';   // namanya hidup lagi
}
/** Deskripsi ikut pindah saat bidang diganti nama; saat bergabung, tulisan keduanya dipertahankan. */
function pindahArti(db, k, jadi, now) {
  const x = arti(db, k); if (!x) return; const kj = kunci(jadi); const y = kj === k ? null : arti(db, kj); const teks = y && y.teks && x.teks && y.teks !== x.teks ? `${y.teks}\n\n${x.teks}` : y?.teks || x.teks;
  db.prepare('DELETE FROM bidang_isi WHERE kunci IN (?, ?)').run(k, kj); db.prepare('INSERT INTO bidang_isi(kunci, nama, teks, dibuat) VALUES (?, ?, ?, ?)').run(kj, jadi, teks, Math.max(x.dibuat, y?.dibuat || 0, now));
}
/** Nama yang dipakai akun ini sekarang (ditambah `lain`), yang terbanyak dulu: ditunjukkan ke pembuat Learning List supaya bidang yang sama tidak bernama dua. */
export function namaDipakai(db, lain = [], maks = 30) {
  const hit = new Map(); const tambah = (nama, n) => { const k = longgar(nama); if (!k) return; const x = hit.get(k) || { nama, n: 0 }; x.n += n; hit.set(k, x); };
  for (const f of bacaFokus(db)) tambah(f, 1000); for (const x of daftarArti(db)) tambah(x.nama, 100); for (const t of db.prepare("SELECT bidang, bidang_calon AS c FROM topik WHERE status IN ('antre', 'selesai')").all()) for (const b of [...J(t.bidang, []), ...J(t.c, [])]) tambah(b, 1); for (const b of lain) tambah(b, 1);
  return [...hit.values()].sort((a, b) => b.n - a.n).slice(0, maks).map((x) => x.nama);
}
/** Kunci longgar: "Statistik" dan "statistika" adalah bidang yang sama. */
const longgar = (s) => normBidang(s).replace(/ika\b/g, 'ik');
/** Ejaan pemakai untuk nama yang disimpan soal dalam huruf kecil. */
export function namaTampil(db) { const m = new Map(db.prepare('SELECT nama FROM bidang_isi WHERE dihapus IS NULL').all().map((x) => [longgar(x.nama), x.nama])); return (n) => m.get(longgar(n)) || n; }
/** Bidang dari AI → nama yang sudah dipakai bila sama, selain itu huruf kecil. Tidak pernah kosong: tanpa bidang, butirnya tidak terbaca Focus Mode. */
export function bakukan(daftar, ada) {
  const per = new Map(ada.map((n) => [longgar(n), n])); const out = new Map();
  for (const b of Array.isArray(daftar) ? daftar : []) { const k = longgar(b); if (k && !out.has(k)) out.set(k, per.get(k) ?? String(b).replace(/\s+/g, ' ').trim().toLowerCase()); }
  return out.size ? [...out.values()] : ['umum'];
}
/** Bidang yang sedang diutamakan: hanya saat Focus Mode menyala. @returns {(daftar:string[]) => boolean} */
export function pengenalFokus(db) {
  const nyala = db.prepare("SELECT v FROM pengaturan WHERE k = 'mode_fokus'").get()?.v === 'true'; const f = new Set(nyala ? bacaFokus(db).map(kunci) : []);
  return (daftar) => f.size > 0 && daftar.some((b) => f.has(kunci(b)));
}
/** Untuk perangkat, terbaru dulu. */
export const daftarArsip = (db) => db.prepare('SELECT nama, topik, waktu FROM bidang_arsip ORDER BY waktu DESC, id LIMIT ?').all(BIDANG.arsipTampil).map((x) => ({ nama: x.nama, topik: J(x.topik, []).length, waktu: new Date(x.waktu).toISOString() }));

/** Tulis bidang topik yang berubah lalu pancarkan. Perubahan massal melewati pemicu pencarian (3 ms per topik) dan menyusun indeksnya sekali. */
function tulisTopik(db, ubah, a) {
  if (!ubah.length) return;
  const tulis = () => { const s = db.prepare('UPDATE topik SET bidang = ? WHERE id = ?'); for (const [id, b] of ubah) s.run(JSON.stringify(b), id); };
  if (ubah.length > BIDANG.massal) tanpaPemicuTopik(db, tulis); else tulis();
  const baca = db.prepare('SELECT * FROM topik WHERE id = ?'); for (const [id] of ubah) a.pancar('topik', a.bentuk.topik(baca.get(id)));
}
function tulisSoal(db, ids, bidang, a) {
  const s = db.prepare('UPDATE soal SET bidang = ? WHERE id = ?'); const baca = db.prepare('SELECT * FROM soal WHERE id = ?');
  for (const id of ids) { s.run(bidang, id); const r = baca.get(id); if (r.status === 'antre') a.pancar('soal', a.bentuk.soal(r)); }
}
const soalBerbidang = (db, nama) => { const n = normBidang(nama); return n === 'umum' ? [] : db.prepare("SELECT id, bidang FROM soal WHERE bidang IS NOT NULL AND bidang <> 'umum'").all().filter((s) => normBidang(s.bidang) === n).map((s) => s.id); };
const bacaFokus = (db) => J(db.prepare("SELECT v FROM pengaturan WHERE k = 'fokus_bidang'").get()?.v ?? '[]', []);
const tulisFokus = (db, v, dibuat) => db.prepare("INSERT INTO pengaturan(k, v, dibuat) VALUES ('fokus_bidang', ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, dibuat = MAX(dibuat, excluded.dibuat)").run(JSON.stringify(v), dibuat);
const tanpaKembar = (l) => { const ada = new Set(); return l.filter((x) => !ada.has(kunci(x)) && ada.add(kunci(x))); };

/** Ganti nama di semua topik, soal, dan fokus. Bila `jadi` sudah ada, keduanya bergabung. @returns {number|null} topik yang berubah; null = bidangnya tidak ada */
export function gantiNama(db, dari, jadi, c, a) {
  const k = kunci(dari); const ubah = [];
  for (const t of db.prepare('SELECT id, bidang FROM topik').all()) { const l = J(t.bidang, []); if (l.some((x) => kunci(x) === k)) ubah.push([t.id, tanpaKembar(l.map((x) => (kunci(x) === k ? jadi : x)))]); }
  const soal = soalBerbidang(db, dari); const f = bacaFokus(db); const adaFokus = f.some((x) => kunci(x) === k); const adaArti = !!arti(db, k);
  if (!ubah.length && !soal.length && !adaFokus && !adaArti) return null; if (adaArti) pindahArti(db, k, jadi, c.dibuat);
  tulisTopik(db, ubah, a); if (normBidang(jadi) !== normBidang(dari)) tulisSoal(db, soal, normBidang(jadi), a);
  if (adaFokus) tulisFokus(db, tanpaKembar(f.map((x) => (kunci(x) === k ? jadi : x))), c.dibuat);
  const hitung = db.prepare("SELECT bidang, n FROM penghitung WHERE bidang <> ''").all().filter((x) => kunci(x.bidang) === k && x.bidang !== jadi);
  for (const x of hitung) { db.prepare('DELETE FROM penghitung WHERE bidang = ?').run(x.bidang); db.prepare('INSERT INTO penghitung(bidang, n) VALUES (?, ?) ON CONFLICT(bidang) DO UPDATE SET n = n + excluded.n').run(jadi, x.n); }
  if (hitung.length) a.pancar('penghitung', a.penghitung());
  if (kunci(jadi) !== k) db.prepare('DELETE FROM bidang_nama WHERE kunci = ?').run(kunci(jadi));   // nama tujuannya hidup lagi
  db.prepare('INSERT INTO bidang_nama(kunci, jadi, waktu) VALUES (?, ?, ?) ON CONFLICT(kunci) DO UPDATE SET jadi = excluded.jadi, waktu = excluded.waktu').run(k, jadi, c.now);
  if (adaFokus || adaArti) a.pancar('pengaturan', a.pengaturan());
  return ubah.length;
}
/** Lepaskan bidang dari semua topik, soal, dan fokus; catat siapa saja yang memakainya. @returns {number|null} */
export function hapusBidang(db, nama, c, a, id) {
  const k = kunci(nama); const ubah = []; const letak = [];
  for (const t of db.prepare('SELECT id, bidang FROM topik').all()) { const l = J(t.bidang, []); const i = l.findIndex((x) => kunci(x) === k); if (i >= 0) { ubah.push([t.id, l.filter((x) => kunci(x) !== k)]); letak.push([t.id, i]); } }
  const soal = soalBerbidang(db, nama); const f = bacaFokus(db); const adaFokus = f.some((x) => kunci(x) === k); const adaArti = !!arti(db, k);
  if (!ubah.length && !soal.length && !adaFokus && !adaArti) return null; if (adaArti) db.prepare('UPDATE bidang_isi SET dihapus = ? WHERE kunci = ?').run(c.now, k);
  tulisTopik(db, ubah, a); tulisSoal(db, soal, 'umum', a);
  if (adaFokus) tulisFokus(db, f.filter((x) => kunci(x) !== k), c.dibuat);
  db.prepare('INSERT INTO bidang_arsip(id, kunci, nama, topik, soal, fokus, waktu) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, k, nama, JSON.stringify(letak), JSON.stringify(soal), adaFokus ? 1 : 0, c.now);
  db.prepare('INSERT INTO bidang_nama(kunci, jadi, waktu) VALUES (?, NULL, ?) ON CONFLICT(kunci) DO UPDATE SET jadi = NULL, waktu = excluded.waktu').run(k, c.now);
  a.pancar('pengaturan', a.pengaturan());
  return ubah.length;
}
/** Kembalikan bidang yang dihapus ke topik dan soal yang dulu memakainya, di urutan semula. @returns {number|null} */
export function pulihkanBidang(db, nama, c, a) {
  const k = kunci(nama); const baris = db.prepare('SELECT * FROM bidang_arsip WHERE kunci = ? ORDER BY waktu').all(k); if (!baris.length) return null;
  const letak = new Map(); const soal = new Set(); let fokus = false; const tulisan = baris.at(-1).nama;
  for (const b of baris) { for (const [id, i] of J(b.topik, [])) letak.set(id, i); for (const s of J(b.soal, [])) soal.add(s); fokus ||= !!b.fokus; }
  const ubah = []; const baca = db.prepare('SELECT bidang FROM topik WHERE id = ?');
  for (const [id, i] of letak) { const t = baca.get(id); if (!t) continue; const l = J(t.bidang, []); if (l.length >= BIDANG.maksPerTopik || l.some((x) => kunci(x) === k)) continue; l.splice(Math.min(i, l.length), 0, tulisan); ubah.push([id, l]); }
  tulisTopik(db, ubah, a); const masih = db.prepare("SELECT id FROM soal WHERE id = ? AND COALESCE(bidang, 'umum') = 'umum'"); tulisSoal(db, [...soal].filter((id) => masih.get(id)), normBidang(tulisan), a);
  const f = bacaFokus(db); if (fokus && f.length < BIDANG.maksFokus && !f.some((x) => kunci(x) === k)) tulisFokus(db, [...f, tulisan], c.dibuat);
  db.prepare('DELETE FROM bidang_arsip WHERE kunci = ?').run(k); db.prepare('DELETE FROM bidang_nama WHERE kunci = ? AND jadi IS NULL').run(k); db.prepare('UPDATE bidang_isi SET dihapus = NULL WHERE kunci = ?').run(k);
  a.pancar('pengaturan', a.pengaturan());
  return ubah.length;
}
