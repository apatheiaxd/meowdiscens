// Putaran 4 (RANCANGAN 131–132, kontrak dari sesi laptop): sesi Debat pengguna melawan Cecilia, sisi server aplikasi.
// TERISOLASI: transkrip dan ringkasan hanya disimpan di tabel debat milik pengguna itu;
// tidak pernah menjadi Raw atau Polished. Menang/kalah dinilai kode: menyerah, dua giliran terlewat berturut-turut, atau 12 giliran per pihak habis.
// Lawannya AI biasa milik Meowdiscens sejak 23 Des (#123; arahan pemilik: AI biasa dipisah dari Cecilia); telat atau gagal = gilirannya terlewat.
// Nama `cecilia` di kontrak (lawan, pihak, sebab, kode galat) dan di nama fungsi dibiarkan supaya APK 0.1.10 tetap jalan.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { userDb, terjaga } from './sync.js';
import { panggil, lawanSiap } from './ai/jalur.js';
import { ringkasGalat } from './ai/catat.js';
import { cleanText, codePoints, wibDay, iso } from './rules.js';
import { atomicWrite } from '../bersama/fsx.js';

export const DEBAT = Object.freeze({ formats: { pro_kontra: ['pro', 'kontra'], parlemen: ['pemerintah', 'oposisi'] }, pendukung: ['pro', 'pemerintah'],
  durasi: [0, 60, 120, 180, 300], giliranPerPihak: 12, sesiPerHari: 3, mosiChars: 300, teksChars: 3000, terlewatKalah: 2,
  ceciliaTanpaBatasMs: 90_000, ceciliaMaksSinkronMs: 85_000, cobaUlangMs: 5_000, kedaluwarsaMs: 24 * 3600_000, kuotaAwal: 60, daftarMaks: 20 });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS debat(id TEXT PRIMARY KEY, mosi TEXT NOT NULL, format TEXT NOT NULL, peran_pengguna TEXT NOT NULL, peran_lawan TEXT NOT NULL,
  durasi_detik INTEGER NOT NULL, status TEXT NOT NULL, pemenang TEXT, sebab TEXT, ringkasan TEXT, giliran_sekarang TEXT NOT NULL, batas_waktu INTEGER,
  dibuat INTEGER NOT NULL, diubah INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS debat_dibuat ON debat(dibuat);
CREATE TABLE IF NOT EXISTS debat_giliran(sesi_id TEXT NOT NULL, no INTEGER NOT NULL, pihak TEXT NOT NULL, teks TEXT, waktu INTEGER NOT NULL, terlewat INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(sesi_id, no));`;
const ready = new WeakSet();
function db(uid) { const d = userDb(uid); if (!ready.has(d)) { d.exec(SCHEMA); ready.add(d); } return d; }

const ERR = (http, kode, pesan) => ({ error: { http, kode, pesan, rinci: {} } });

// ---------- kuota global giliran Cecilia per hari (132 C.4b; bisa diubah tanpa kode: ubah "batas" di berkas) ----------
const kuotaFile = () => path.resolve(process.env.APP_DEBAT_KUOTA_FILE || path.join(path.dirname(path.resolve(process.env.USERS_DIR || 'data/users')), 'state', 'debat-kuota.json'));
function kuotaBaca(now) {
  let k = {}; try { k = JSON.parse(fs.readFileSync(kuotaFile(), 'utf8')); } catch { /* belum ada */ }
  const hari = wibDay(now); const batas = Number.isInteger(k.batas) && k.batas >= 0 ? k.batas : DEBAT.kuotaAwal;
  return k.hari === hari ? { hari, n: Number(k.n) || 0, batas } : { hari, n: 0, batas };
}
function kuotaTambah(now) { const k = kuotaBaca(now); k.n++; try { fs.mkdirSync(path.dirname(kuotaFile()), { recursive: true, mode: 0o700 }); atomicWrite(kuotaFile(), JSON.stringify(k)); } catch { /* tidak kritis */ } return k; }
export const kuota = (now = Date.now()) => kuotaBaca(now);

// ---------- bentuk keluar (kontrak HP) ----------
function sesiOut(d, s) {
  const g = d.prepare('SELECT no, pihak, teks, waktu, terlewat FROM debat_giliran WHERE sesi_id = ? ORDER BY no').all(s.id);
  return { id: s.id, mosi: s.mosi, format: s.format, peran_pengguna: s.peran_pengguna, peran_lawan: s.peran_lawan, durasi_detik: s.durasi_detik, status: s.status,
    pemenang: s.pemenang ?? null, sebab: s.sebab ?? null, ringkasan: s.ringkasan ?? null, giliran_sekarang: s.giliran_sekarang,
    batas_waktu: s.batas_waktu ? iso(s.batas_waktu) : null,
    giliran: g.map((x) => ({ no: x.no, pihak: x.pihak, teks: x.terlewat ? null : x.teks, waktu: iso(x.waktu), terlewat: !!x.terlewat })) };
}
const getSesi = (d, id) => d.prepare('SELECT * FROM debat WHERE id = ?').get(id);
const turns = (d, id) => d.prepare('SELECT no, pihak, teks, terlewat FROM debat_giliran WHERE sesi_id = ? ORDER BY no').all(id);

/** Batas waktu giliran berikutnya. Pengguna: durasi atau tanpa batas; Cecilia: durasi atau batas pengaman 90 dtk. */
export function batasGiliran(durasi, pihak, now) {
  if (durasi > 0) return now + durasi * 1000;
  return pihak === 'cecilia' ? now + DEBAT.ceciliaTanpaBatasMs : null;
}

/** Aturan murni: sesudah giliran ditambahkan, apakah debat berakhir? @returns {{status, pemenang, sebab}|null} */
export function nilaiAkhir(g, { pihakTerakhir, menyerah = false } = {}) {
  if (menyerah) return { status: 'selesai', pemenang: pihakTerakhir === 'cecilia' ? 'pengguna' : 'cecilia', sebab: pihakTerakhir === 'cecilia' ? 'cecilia_menyerah' : 'pengguna_menyerah' };
  const milik = g.filter((x) => x.pihak === pihakTerakhir);
  const dua = milik.slice(-DEBAT.terlewatKalah);
  if (dua.length === DEBAT.terlewatKalah && dua.every((x) => x.terlewat)) return { status: 'selesai', pemenang: pihakTerakhir === 'cecilia' ? 'pengguna' : 'cecilia', sebab: pihakTerakhir === 'cecilia' ? 'cecilia_terlambat' : 'pengguna_terlambat' };
  const n = (p) => g.filter((x) => x.pihak === p).length;
  if (n('pengguna') >= DEBAT.giliranPerPihak && n('cecilia') >= DEBAT.giliranPerPihak) return { status: 'tidak_selesai', pemenang: null, sebab: 'giliran_habis' };
  return null;
}

/** Validasi POST /v1/debat. */
export function validasiBaru(b) {
  const x = b && typeof b === 'object' ? b : {};
  if (x.lawan !== 'cecilia') return ERR(422, 'validasi_gagal', 'Lawan hanya "cecilia".');
  const peran = DEBAT.formats[x.format]; if (!peran) return ERR(422, 'validasi_gagal', 'Format harus pro_kontra atau parlemen.');
  if (!peran.includes(x.peran)) return ERR(422, 'validasi_gagal', `Peran harus salah satu: ${peran.join(', ')}.`);
  if (!DEBAT.durasi.includes(x.durasi_detik)) return ERR(422, 'validasi_gagal', `durasi_detik harus salah satu: ${DEBAT.durasi.join(', ')}.`);
  const m = cleanText(x.mosi)?.trim(); if (!m) return ERR(422, 'validasi_gagal', 'Mosi wajib diisi.');
  if (codePoints(m) > DEBAT.mosiChars) return ERR(422, 'validasi_gagal', `Mosi maksimal ${DEBAT.mosiChars} karakter.`);
  return { ok: { mosi: m, format: x.format, peran: x.peran, lawan: peran.find((p) => p !== x.peran), durasi: x.durasi_detik } };
}

/**
 * Pengelola debat. `call` = pemanggil AI (suntik untuk tes), `now` = jam.
 * Giliran Cecilia berjalan sekali per sesi (`jalan`); hasilnya tersimpan walau HP berhenti menunggu.
 */
export function createDebat({ call: ke = panggil, now = () => Date.now(), log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ceciliaAda = lawanSiap } = {}) {
  const call = terjaga(ke);
  const jalan = new Map();   // id sesi -> Promise giliran Cecilia

  function tambah(d, s, pihak, teks, terlewat, t) {
    const no = (d.prepare('SELECT MAX(no) AS n FROM debat_giliran WHERE sesi_id = ?').get(s.id).n || 0) + 1;
    d.prepare('INSERT INTO debat_giliran(sesi_id, no, pihak, teks, waktu, terlewat) VALUES (?, ?, ?, ?, ?, ?)').run(s.id, no, pihak, terlewat ? null : teks, t, terlewat ? 1 : 0);
    return no;
  }
  function akhiri(uid, d, s, a, t) {
    d.prepare('UPDATE debat SET status = ?, pemenang = ?, sebab = ?, batas_waktu = NULL, diubah = ? WHERE id = ?').run(a.status, a.pemenang, a.sebab, t, s.id);
    log('debat.akhir', { status: a.status, pemenang: a.pemenang, sebab: a.sebab, n: turns(d, s.id).length });
    ringkas(uid, s.id, a).catch(() => {});
  }
  async function ringkas(uid, id, a) {
    const d = db(uid); const s = getSesi(d, id); const g = turns(d, id);
    const hasil = a.pemenang ? `pemenang ${a.pemenang} (${a.sebab})` : `tidak selesai (${a.sebab})`;
    let teks = `Debat berakhir: ${hasil}. ${g.filter((x) => !x.terlewat).length} giliran tercatat.`;
    if (g.some((x) => !x.terlewat) && ceciliaAda()) {
      const r = await call('/debat/ringkasan', { uid, mosi: s.mosi, format: s.format, peran_cecilia: s.peran_lawan, durasi_detik: s.durasi_detik, hasil, giliran: g.map((x) => ({ pihak: x.pihak, teks: x.teks || '', terlewat: !!x.terlewat })) }, { timeoutMs: 60_000 });
      if (r.ok && r.body?.ringkasan) teks = String(r.body.ringkasan).slice(0, 1500);
    }
    d.prepare('UPDATE debat SET ringkasan = ? WHERE id = ?').run(teks, id);
  }

  /** Giliran Cecilia sampai batas waktunya; gagal/telat = terlewat. */
  async function giliranCecilia(uid, id) {
    const d = db(uid); let s = getSesi(d, id); if (!s || s.status !== 'berjalan' || s.giliran_sekarang !== 'cecilia') return;
    const batas = s.batas_waktu || (now() + DEBAT.ceciliaTanpaBatasMs);
    let hasil = null; kuotaTambah(now());   // satu giliran = satu jatah kuota (percobaan ulang karena sibuk tidak dihitung lagi)
    while (!hasil && now() < batas) {
      const sisa = batas - now();
      const r = await call('/debat/giliran', { uid, mosi: s.mosi, format: s.format, peran_cecilia: s.peran_lawan, durasi_detik: s.durasi_detik,
        giliran: turns(d, id).map((x) => ({ pihak: x.pihak, teks: x.teks || '', terlewat: !!x.terlewat })) }, { timeoutMs: Math.max(1000, sisa) });
      if (r.ok && typeof r.body?.teks === 'string' && r.body.teks.trim()) { hasil = r.body; break; }
      if (now() + DEBAT.cobaUlangMs >= batas) break;
      await sleep(DEBAT.cobaUlangMs);
    }
    s = getSesi(d, id); if (!s || s.status !== 'berjalan' || s.giliran_sekarang !== 'cecilia') return;   // sudah diakhiri (mis. pengguna menyerah)
    const t = now(); const telat = !hasil || t > batas;
    tambah(d, s, 'cecilia', telat ? null : String(hasil.teks).slice(0, DEBAT.teksChars), telat, t);
    log('debat.cecilia', { terlewat: telat, menyerah: !telat && !!hasil.menyerah });
    const a = nilaiAkhir(turns(d, id), { pihakTerakhir: 'cecilia', menyerah: !telat && !!hasil.menyerah });
    if (a) return akhiri(uid, d, s, a, t);
    d.prepare('UPDATE debat SET giliran_sekarang = ?, batas_waktu = ?, diubah = ? WHERE id = ?').run('pengguna', batasGiliran(s.durasi_detik, 'pengguna', t), t, id);
  }
  function mulaiCecilia(uid, id) {
    if (jalan.has(id)) return jalan.get(id);
    const p = giliranCecilia(uid, id).catch((e) => log('debat.gagal', { err: ringkasGalat(e) })).finally(() => jalan.delete(id));
    jalan.set(id, p); return p;
  }

  /** Waktu pengguna habis / sesi basi / giliran Cecilia yang tertinggal (mis. sesudah restart). */
  function rapikan(uid, d, s) {
    const t = now();
    if (s.status !== 'berjalan') return s;
    if (t - s.diubah > DEBAT.kedaluwarsaMs) { akhiri(uid, d, s, { status: 'tidak_selesai', pemenang: null, sebab: 'kedaluwarsa' }, t); return getSesi(d, s.id); }
    if (s.giliran_sekarang === 'pengguna' && s.batas_waktu && t > s.batas_waktu) {
      tambah(d, s, 'pengguna', null, true, s.batas_waktu);
      const a = nilaiAkhir(turns(d, s.id), { pihakTerakhir: 'pengguna' });
      if (a) { akhiri(uid, d, s, a, t); return getSesi(d, s.id); }
      d.prepare('UPDATE debat SET giliran_sekarang = ?, batas_waktu = ?, diubah = ? WHERE id = ?').run('cecilia', batasGiliran(s.durasi_detik, 'cecilia', t), t, s.id);
      mulaiCecilia(uid, s.id); return getSesi(d, s.id);
    }
    if (s.giliran_sekarang === 'cecilia' && !jalan.has(s.id)) mulaiCecilia(uid, s.id);   // giliran tertinggal (mis. sesudah restart); bila batasnya lewat, dinilai terlewat
    return getSesi(d, s.id);
  }

  return {
    _jalan: jalan,
    buat(uid, body) {
      const v = validasiBaru(body); if (v.error) return v;
      const d = db(uid); const t = now();
      for (const s of d.prepare("SELECT * FROM debat WHERE status = 'berjalan'").all()) rapikan(uid, d, s);
      if (d.prepare("SELECT COUNT(*) AS n FROM debat WHERE status = 'berjalan'").get().n) return ERR(409, 'sesi_berjalan', 'Masih ada debat yang berjalan.');
      const hari = wibDay(t); const hariIni = d.prepare('SELECT dibuat FROM debat ORDER BY dibuat DESC LIMIT 50').all().filter((x) => wibDay(x.dibuat) === hari).length;
      if (hariIni >= DEBAT.sesiPerHari) return ERR(429, 'batas_harian', `Maksimal ${DEBAT.sesiPerHari} debat per hari.`);
      const k = kuotaBaca(t); if (k.n >= k.batas) return ERR(429, 'kuota_cecilia_harian', 'Batas debat dengan AI hari ini sudah tercapai. Coba lagi besok.');
      if (!ceciliaAda()) return ERR(503, 'cecilia_tidak_tersedia', 'AI sedang istirahat, jadi debat belum bisa dimulai. Coba lagi nanti.');
      const id = crypto.randomUUID(); const o = v.ok;
      const pembuka = DEBAT.pendukung.includes(o.peran) ? 'pengguna' : 'cecilia';
      d.prepare('INSERT INTO debat(id, mosi, format, peran_pengguna, peran_lawan, durasi_detik, status, giliran_sekarang, batas_waktu, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, o.mosi, o.format, o.peran, o.lawan, o.durasi, 'berjalan', pembuka, batasGiliran(o.durasi, pembuka, t), t, t);
      log('debat.buat', { format: o.format, durasi: o.durasi, pembuka });
      if (pembuka === 'cecilia') mulaiCecilia(uid, id);   // HP polling GET tiap 3 dtk sampai giliran pengguna
      return { status: 201, body: sesiOut(d, getSesi(d, id)) };
    },
    async giliran(uid, id, body) {
      const d = db(uid); let s = getSesi(d, id); if (!s) return ERR(404, 'tidak_ditemukan', 'Debat tidak ditemukan.');
      s = rapikan(uid, d, s);
      if (s.status !== 'berjalan') return { status: 200, body: sesiOut(d, s) };
      if (s.giliran_sekarang !== 'pengguna') return ERR(409, 'bukan_giliranmu', 'Sekarang giliran AI.');
      const lewati = body?.lewati === true; let teks = null;
      if (!lewati) {
        teks = cleanText(body?.teks)?.trim();
        if (!teks) return ERR(422, 'validasi_gagal', 'Teks giliran wajib diisi, atau kirim {"lewati": true}.');
        if (codePoints(teks) > DEBAT.teksChars) return ERR(422, 'validasi_gagal', `Teks giliran maksimal ${DEBAT.teksChars} karakter.`);
      }
      const t = now(); tambah(d, s, 'pengguna', teks, lewati, t);
      const a = nilaiAkhir(turns(d, id), { pihakTerakhir: 'pengguna' });
      if (a) { akhiri(uid, d, s, a, t); return { status: 200, body: sesiOut(d, getSesi(d, id)) }; }
      const batasC = batasGiliran(s.durasi_detik, 'cecilia', t);
      d.prepare('UPDATE debat SET giliran_sekarang = ?, batas_waktu = ?, diubah = ? WHERE id = ?').run('cecilia', batasC, t, id);
      const p = mulaiCecilia(uid, id);
      await Promise.race([p, sleep(Math.min(DEBAT.ceciliaMaksSinkronMs, Math.max(0, batasC - t)))]);   // HP menunggu sampai 90 dtk
      return { status: 200, body: sesiOut(d, getSesi(d, id)) };
    },
    menyerah(uid, id) {
      const d = db(uid); let s = getSesi(d, id); if (!s) return ERR(404, 'tidak_ditemukan', 'Debat tidak ditemukan.');
      s = rapikan(uid, d, s);
      if (s.status === 'berjalan') akhiri(uid, d, s, { status: 'selesai', pemenang: 'cecilia', sebab: 'pengguna_menyerah' }, now());
      return { status: 200, body: sesiOut(d, getSesi(d, id)) };
    },
    lihat(uid, id) {
      const d = db(uid); let s = getSesi(d, id); if (!s) return ERR(404, 'tidak_ditemukan', 'Debat tidak ditemukan.');
      s = rapikan(uid, d, s); return { status: 200, body: sesiOut(d, s) };
    },
    daftar(uid) {
      const d = db(uid);
      const rows = d.prepare('SELECT * FROM debat ORDER BY dibuat DESC LIMIT ?').all(DEBAT.daftarMaks).map((s) => rapikan(uid, d, s));
      return { status: 200, body: { sesi: rows.map((s) => sesiOut(d, s)) } };
    },
  };
}
