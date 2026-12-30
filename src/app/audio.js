// Halaman Audio: berkas suara milik akun, dari perangkat atau dari tautan. Berkas di data/audio/<akun>/, keterangannya di basis data akun.
// Layanan ini tidak punya internet: tautan dititipkan ke bot, dan hasilnya diambil dari folder titipan yang sama dengan Bacaan.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { userDb } from './sync.js';
import { titipDir, rapikan, sidik } from './bacaan.js';
import { iso } from './rules.js';
import { kirimSebagian, bacaMentah } from './kirim-berkas.js';
import { catat, akun as label } from './ai/catat.js';

const MB = 1024 * 1024;
export const AUDIO = Object.freeze({ maksBerkas: 200 * MB, maksAkun: 3 * 1024 * MB, sisaDisk: 6 * 1024 * MB, potong: MB, maksJumlah: 2000, unduhBareng: 5, unggahMs: 24 * 3600_000, unduhMs: 2 * 3600_000, kunciMs: 6 * 3600_000, maksKunci: 500 });
const MIME = Object.freeze({ mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm' });
const AKHIRAN = Object.freeze({ mp3: 'mp3', m4a: 'm4a', m4b: 'm4a', mp4: 'm4a', aac: 'aac', ogg: 'ogg', oga: 'ogg', opus: 'ogg', wav: 'wav', flac: 'flac', weba: 'webm', webm: 'webm' });
const ERR = (http, kode, pesan, rinci = {}) => ({ error: { http, kode, pesan, rinci } });
const TIDAK_ADA = () => ERR(404, 'tidak_ditemukan', 'Audio ini sudah tidak ada.');
const SKEMA = `CREATE TABLE IF NOT EXISTS audio (id TEXT PRIMARY KEY, judul TEXT NOT NULL, pembuat TEXT, asal TEXT, tautan TEXT, jenis TEXT, ukuran INTEGER NOT NULL DEFAULT 0, sha TEXT UNIQUE, diterima INTEGER NOT NULL DEFAULT 0,
  keadaan TEXT NOT NULL, sebab TEXT, detik REAL, letak REAL NOT NULL DEFAULT 0, selesai TEXT, didengar TEXT, dibuat TEXT NOT NULL)`;
const siap = new WeakSet();
function db(uid) { const d = userDb(uid); if (!siap.has(d)) { d.exec(SKEMA); siap.add(d); } return d; }

export const audioDir = () => path.resolve(process.env.AUDIO_DIR || path.join(path.resolve(process.env.USERS_DIR || 'data/users'), '..', 'audio'));
const folder = (akun) => { if (!/^[\w-]{8,64}$/.test(akun.akun_id)) throw new Error('akun tidak sah'); return path.join(audioDir(), akun.akun_id); };
const berkas = (akun, id) => path.join(folder(akun), id);
const titipan = (akun, id) => path.join(titipDir(), `${akun.akun_id}.${id}`);
const buang = (f) => { try { fs.rmSync(f, { force: true }); } catch { /* sudah tidak ada */ } };
const buangTitipan = (akun, id) => { for (const e of ['tautan', 'audio', 'json', 'gagal']) buang(`${titipan(akun, id)}.${e}`); };

/** Jenis suara dari isi awalnya, bukan dari namanya. null = bukan suara yang bisa diputar. */
export function jenisIsi(b) {
  const t = (a, n) => b.toString('latin1', a, a + n);
  if (t(0, 4) === 'OggS') return 'ogg'; if (t(0, 4) === 'fLaC') return 'flac'; if (t(0, 4) === 'RIFF' && t(8, 4) === 'WAVE') return 'wav'; if (t(4, 4) === 'ftyp') return 'm4a';
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return 'webm'; if (t(0, 3) === 'ID3') return 'mp3';
  if (b.length > 1 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac'; if (b.length > 1 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return 'mp3';
  return null;
}
const awalBerkas = (f) => { const b = Buffer.alloc(16); const fd = fs.openSync(f, 'r'); try { fs.readSync(fd, b, 0, 16, 0); } finally { fs.closeSync(fd); } return b; };
/** Tautan yang boleh dititipkan; pemeriksaan alamat yang sebenarnya dilakukan bot, yang punya internet. */
export function tautanSah(s) {
  const t = String(s ?? '').trim().match(/https?:\/\/\S+/i)?.[0]; if (!t || t.length > 2000 || !URL.canParse(t)) return null;
  const u = new URL(t); if (u.username || u.password || u.port || !u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname) || u.hostname.startsWith('[')) return null;
  u.hash = ''; return u.toString();
}
const situs = (t) => { try { return new URL(t).hostname.replace(/^(www|m|vt|vm)\./, ''); } catch { return null; } };

const keluar = (r) => ({ id: r.id, judul: r.judul, pembuat: r.pembuat, asal: r.tautan ? situs(r.tautan) : null, tautan: r.tautan, jenis: r.jenis, ukuran: r.ukuran, keadaan: r.keadaan, sebab: r.sebab, detik: r.detik, letak: r.letak, selesai: r.selesai, didengar: r.didengar, dibuat: r.dibuat });
const baris = (uid, id) => db(uid).prepare('SELECT * FROM audio WHERE id = ?').get(id) || null;
const satu = (uid, id, status = 200) => ({ status, body: { audio: keluar(baris(uid, id)) } });
export function daftar(uid) {
  const b = db(uid).prepare("SELECT * FROM audio WHERE keadaan <> 'unggah' ORDER BY dibuat DESC, rowid DESC").all().map(keluar);
  return { status: 200, body: { audio: b, terpakai: b.reduce((n, x) => n + x.ukuran, 0), batas: { berkas: AUDIO.maksBerkas, akun: AUDIO.maksAkun, potong: AUDIO.potong } } };
}
/** Masih muat? @returns {null|object} galat bila tidak */
function muat(akun, tambah) {
  const t = db(akun.uid).prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ukuran), 0) AS b FROM audio').get();
  if (t.n >= AUDIO.maksJumlah || t.b + tambah > AUDIO.maksAkun) return ERR(409, 'tempat_penuh', 'Tempat audiomu penuh. Hapus dulu yang tidak dipakai.');
  fs.mkdirSync(folder(akun), { recursive: true, mode: 0o700 }); const s = fs.statfsSync(folder(akun));
  return s.bavail * s.bsize - tambah < AUDIO.sisaDisk ? ERR(507, 'server_penuh', 'Penyimpanan server hampir penuh.') : null;
}
const idBaru = () => 'a' + crypto.randomBytes(6).toString('hex');
const sudahAda = (r) => ERR(409, 'sudah_ada', 'Audio ini sudah ada.', { id: r.id, nama: r.judul });

/** Daftarkan satu berkas dari perangkat. Isi yang persis sama ditolak sebelum dikirim; unggahan yang putus dilanjutkan. */
export function mulai(akun, b, now = Date.now()) {
  const nama = rapikan(b.nama, 200), ukuran = b.ukuran, sha = String(b.sha || '').toLowerCase(); const jenis = AKHIRAN[(nama.match(/\.([a-z0-9]{2,4})$/i) || [])[1]?.toLowerCase()];
  if (!nama || !Number.isInteger(ukuran) || ukuran < 1 || !/^[0-9a-f]{64}$/.test(sha)) return ERR(400, 'permintaan_salah', 'Data berkas tidak lengkap.');
  if (!jenis) return ERR(415, 'jenis_ditolak', 'Berkas ini bukan audio yang bisa diputar.');
  if (ukuran > AUDIO.maksBerkas) return ERR(413, 'berkas_terlalu_besar', `Berkas ini lebih dari ${AUDIO.maksBerkas / MB} MB.`);
  const d = db(akun.uid); const ada = d.prepare('SELECT * FROM audio WHERE sha = ?').get(sha);
  if (ada && ada.keadaan !== 'unggah') return sudahAda(ada); if (ada) return { status: 200, body: { id: ada.id, diterima: ada.diterima } };
  const penuh = muat(akun, ukuran); if (penuh) return penuh; const id = idBaru();
  d.prepare("INSERT INTO audio(id, judul, asal, jenis, ukuran, sha, keadaan, dibuat) VALUES (?, ?, ?, ?, ?, ?, 'unggah', ?)").run(id, nama.replace(/\.[a-z0-9]{2,4}$/i, '').trim() || nama, nama, jenis, ukuran, sha, iso(now)); perlu.add(akun.uid);
  return { status: 201, body: { id, diterima: 0 } };
}
export async function potong(akun, id, dari, isi, now = Date.now()) {
  const r = baris(akun.uid, id); if (!r) return TIDAK_ADA();
  if (r.keadaan !== 'unggah' || dari !== r.diterima) return ERR(409, 'urutan_salah', 'Potongannya tidak urut.', { diterima: r.diterima });
  if (!isi.length || r.diterima + isi.length > r.ukuran) return ERR(400, 'permintaan_salah', 'Ukuran potongan tidak cocok.');
  const f = berkas(akun, id); if (dari === 0) { fs.mkdirSync(folder(akun), { recursive: true, mode: 0o700 }); fs.writeFileSync(f, '', { mode: 0o600 }); }
  const fd = fs.openSync(f, 'r+'); try { fs.writeSync(fd, isi, 0, isi.length, dari); } finally { fs.closeSync(fd); }
  const n = r.diterima + isi.length; const d = db(akun.uid); d.prepare('UPDATE audio SET diterima = ? WHERE id = ?').run(n, id); if (n < r.ukuran) return { status: 200, body: { diterima: n } };
  const batal = (kode, pesan) => { d.prepare('DELETE FROM audio WHERE id = ?').run(id); buang(f); return ERR(422, kode, pesan); };
  if ((await sidik(f)) !== r.sha) return batal('berkas_rusak', 'Berkasnya berubah di jalan. Coba tambahkan lagi.');
  const jenis = jenisIsi(awalBerkas(f)); if (!jenis) return batal('jenis_ditolak', 'Isinya bukan audio yang bisa diputar.');
  d.prepare("UPDATE audio SET keadaan = 'siap', jenis = ?, dibuat = ? WHERE id = ?").run(jenis, iso(now), id);
  return { status: 200, body: { diterima: n, audio: keluar(baris(akun.uid, id)) } };
}

/** Titipkan satu tautan ke bot. Tautan yang pernah gagal dicoba lagi di baris yang sama. */
export function mintaUnduh(akun, tautan, now = Date.now()) {
  const t = tautanSah(tautan); if (!t) return ERR(400, 'tautan_salah', 'Tautannya tidak bisa dibaca.');
  const d = db(akun.uid); const ada = d.prepare('SELECT * FROM audio WHERE tautan = ?').get(t); if (ada && ada.keadaan !== 'gagal') return sudahAda(ada);
  if (d.prepare("SELECT COUNT(*) AS n FROM audio WHERE keadaan = 'unduh'").get().n >= AUDIO.unduhBareng) return ERR(429, 'terlalu_sering', `Masih ada ${AUDIO.unduhBareng} unduhan berjalan. Tunggu salah satunya selesai.`);
  const penuh = muat(akun, 0); if (penuh) return penuh; const id = ada?.id || idBaru();
  fs.mkdirSync(titipDir(), { recursive: true, mode: 0o700 }); buangTitipan(akun, id);
  const f = `${titipan(akun, id)}.tautan`; fs.writeFileSync(`${f}.tmp`, JSON.stringify({ tautan: t }), { mode: 0o600 }); fs.renameSync(`${f}.tmp`, f);
  if (ada) d.prepare("UPDATE audio SET keadaan = 'unduh', sebab = NULL, dibuat = ? WHERE id = ?").run(iso(now), id); else d.prepare("INSERT INTO audio(id, judul, tautan, keadaan, dibuat) VALUES (?, ?, ?, 'unduh', ?)").run(id, situs(t), t, iso(now));
  perlu.add(akun.uid); return satu(akun.uid, id, 202);
}
export function ubah(akun, id, b) {
  const r = baris(akun.uid, id); if (!r || r.keadaan === 'unggah') return TIDAK_ADA(); const judul = rapikan(b.judul, 200); if (!judul) return ERR(400, 'permintaan_salah', 'Judulnya kosong.');
  db(akun.uid).prepare('UPDATE audio SET judul = ? WHERE id = ?').run(judul, id); return satu(akun.uid, id);
}
/** Sampai mana didengar. Hampir di ujung = selesai, dan berikutnya mulai dari awal. */
export function letak(akun, id, b, now = Date.now()) {
  const r = baris(akun.uid, id); if (!r || r.keadaan !== 'siap') return TIDAK_ADA(); const angka = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e6;
  if (!angka(b.letak) || (b.detik !== undefined && !angka(b.detik))) return ERR(400, 'permintaan_salah', 'Letaknya tidak sah.');
  const detik = b.detik || r.detik; const habis = detik > 0 && b.letak >= detik - Math.min(10, detik * 0.05);
  db(akun.uid).prepare('UPDATE audio SET letak = ?, detik = ?, selesai = COALESCE(?, selesai), didengar = ? WHERE id = ?').run(habis ? 0 : b.letak, detik ?? null, habis ? iso(now) : null, iso(now), id); return satu(akun.uid, id);
}
export function hapus(akun, id) {
  if (!baris(akun.uid, id)) return TIDAK_ADA(); db(akun.uid).prepare('DELETE FROM audio WHERE id = ?').run(id); buang(berkas(akun, id)); buangTitipan(akun, id);
  for (const [k, v] of kunci) if (v.id === id && v.akun.akun_id === akun.akun_id) kunci.delete(k); return { status: 204 };
}

// ---------- alamat putar sementara ----------
const kunci = new Map();   // kunci acak → { akun, id, sampai }; hilang saat layanan dimulai ulang, lalu pemutarnya meminta yang baru
export function alamatPutar(akun, id, now = Date.now()) {
  const r = baris(akun.uid, id); if (!r || r.keadaan !== 'siap') return TIDAK_ADA();
  for (const [k, v] of kunci) if (v.sampai <= now || kunci.size >= AUDIO.maksKunci) kunci.delete(k);
  const k = crypto.randomBytes(24).toString('base64url'); kunci.set(k, { akun, id, sampai: now + AUDIO.kunciMs });
  return { status: 200, body: { alamat: `/v1/audio/${id}/putar?k=${k}` } };
}
function putar(req, res, id, k, now) {
  const v = kunci.get(String(k || '')); if (!v || v.id !== id || v.sampai <= now) return ERR(403, 'kunci_salah', 'Alamat putarnya sudah tidak berlaku.');
  const r = baris(v.akun.uid, id); if (!r || r.keadaan !== 'siap') return TIDAK_ADA();
  const s = kirimSebagian(req, res, berkas(v.akun, id), { 'Content-Type': MIME[r.jenis] || 'application/octet-stream' }); return s === null ? TIDAK_ADA() : { status: s, langsung: true };
}

export const JALUR_AUDIO = /^\/v1\/audio(?:\/(a[0-9a-f]{12})(?:\/(isi|letak|putar))?)?$/;
/** Semua rute /v1/audio. @returns {Promise<{status:number, body?:object, langsung?:true}|{error:object}>} langsung = jawabannya sudah dikirim */
export async function layani({ req, res, url, m, cocok, akun, badan, now = Date.now(), log = () => {} }) {
  const [, id, aksi] = cocok; const cat = (a, r) => { log('app.audio', { aksi: a, s: r.status || r.error.kode }); return r; };
  if (aksi === 'putar' && m === 'GET') return putar(req, res, id, url.searchParams.get('k'), now);
  if (!id) {
    if (m === 'GET') return daftar(akun.uid);
    if (m === 'POST') { const b = await badan(8 * 1024); if (b.error) return b; return b.body.tautan !== undefined ? cat('tautan', mintaUnduh(akun, b.body.tautan, now)) : cat('mulai', mulai(akun, b.body, now)); }
  } else if (aksi === 'isi' && m === 'PUT') {
    const isi = await bacaMentah(req, AUDIO.potong); if (!isi) return ERR(413, 'badan_terlalu_besar', 'Potongannya terlalu besar.');
    const r = await potong(akun, id, Number(url.searchParams.get('dari') ?? NaN), isi, now); return r.error || r.body.audio ? cat('masuk', r) : r;
  } else if (m === 'POST') {
    if (aksi === 'putar') return alamatPutar(akun, id, now); const b = await badan(2048); if (b.error) return b;
    return aksi === 'letak' ? letak(akun, id, b.body, now) : ubah(akun, id, b.body);
  } else if (!aksi && m === 'DELETE') return cat('hapus', hapus(akun, id));
  return ERR(405, 'cara_salah', 'Cara memanggilnya salah.');
}

// ---------- pekerjaan latar: ambil hasil unduhan dari bot ----------
const perlu = new Set();   // akun yang punya unduhan atau unggahan setengah jalan
let akunDari = () => [];
export function pasang(daftarAkun) { akunDari = daftarAkun; for (const a of daftarAkun()) perlu.add(a.uid); }
let sedang = false;
export async function urus(now = Date.now()) { if (sedang) return 0; sedang = true; try { return await ambilHasil(now); } finally { sedang = false; } }
async function ambilHasil(now) {
  let jadi = 0;
  for (const uid of [...perlu]) {
    const akun = akunDari().find((a) => a.uid === uid); if (!akun) { perlu.delete(uid); continue; } const d = db(uid);
    for (const r of d.prepare("SELECT id FROM audio WHERE keadaan = 'unggah' AND dibuat < ?").all(iso(now - AUDIO.unggahMs))) hapus(akun, r.id);
    for (const r of d.prepare("SELECT * FROM audio WHERE keadaan = 'unduh'").all()) {
      const t = titipan(akun, r.id); const gagal = (sebab) => { d.prepare("UPDATE audio SET keadaan = 'gagal', sebab = ? WHERE id = ?").run(sebab, r.id); buangTitipan(akun, r.id); buang(berkas(akun, r.id)); catat('audio.gagal', { a: label(uid), sebab }); };
      if (fs.existsSync(`${t}.gagal`)) { const s = fs.readFileSync(`${t}.gagal`, 'utf8').trim(); gagal(/^[a-z_]{3,20}$/.test(s) ? s : 'galat'); continue; }
      if (!fs.existsSync(`${t}.json`)) { if (now - Date.parse(r.dibuat) > AUDIO.unduhMs) gagal('lama'); continue; }                         // keterangannya ditulis paling akhir: ada = berkasnya lengkap
      let k; try { k = JSON.parse(fs.readFileSync(`${t}.json`, 'utf8')); } catch { k = {}; }
      let st, jenis; try { st = fs.statSync(`${t}.audio`); jenis = jenisIsi(awalBerkas(`${t}.audio`)); } catch { gagal('galat'); continue; }
      if (!jenis || st.size > AUDIO.maksBerkas) { gagal(jenis ? 'besar' : 'bukan_audio'); continue; } if (muat(akun, st.size)) { gagal('penuh'); continue; }
      const sha = await sidik(`${t}.audio`); if (d.prepare('SELECT 1 FROM audio WHERE sha = ?').get(sha)) { gagal('sudah_ada'); continue; }
      await fs.promises.copyFile(`${t}.audio`, berkas(akun, r.id)); fs.chmodSync(berkas(akun, r.id), 0o600);
      if (!baris(uid, r.id)) { buang(berkas(akun, r.id)); continue; }                                                                       // dihapus pemiliknya selagi disalin
      const detik = Number(k.detik); d.prepare("UPDATE audio SET keadaan = 'siap', judul = ?, pembuat = ?, jenis = ?, ukuran = ?, sha = ?, detik = ? WHERE id = ?").run(rapikan(k.judul, 200) || r.judul, rapikan(k.pembuat, 120) || null, jenis, st.size, sha, detik > 0 && detik < 1e6 ? detik : null, r.id);
      buangTitipan(akun, r.id); jadi++; catat('audio.jadi', { a: label(uid), jenis });
    }
    if (!d.prepare("SELECT 1 FROM audio WHERE keadaan IN ('unduh', 'unggah') LIMIT 1").get()) perlu.delete(uid);
  }
  return jadi;
}
