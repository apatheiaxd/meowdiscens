// Masuk dengan nomor WhatsApp + OTP (dikirim Cecilia), token perangkat berumur panjang yang bisa dicabut (kontrak v0.2).
// Basis data bersama layanan: data/state/app-auth.db. Kode OTP dan token hanya disimpan sebagai hash.
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb, snapshot } from './db.js';
import { byNomor, byAkunId } from './accounts.js';
import { normNomor, isUuid, ZONA } from './rules.js';
import { enqueue } from './outbox.js';
import { saklar } from './saklar.js';

export const RULES = Object.freeze({ otpMs: 10 * 60_000, perDeviceMs: 10 * 60_000, perNomorHour: 3, globalHour: 20, maxTries: 5, touchMs: 5 * 60_000,
  // Di balik saklar `masuk_ketat` (bawaan mati): laju per IP di rute masuk (server.js) dan umur token yang tidak dipakai.
  ipMenit: 10, ipMaks: 30, hangusMs: 180 * 86400_000 });
const SCHEMA = `
CREATE TABLE IF NOT EXISTS otp(nomor TEXT NOT NULL, device_id TEXT NOT NULL, hash TEXT NOT NULL, garam TEXT NOT NULL, nama TEXT,
  dibuat INTEGER NOT NULL, kedaluwarsa INTEGER NOT NULL, percobaan INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(nomor, device_id));
CREATE TABLE IF NOT EXISTS minta(id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, nomor TEXT NOT NULL, at INTEGER NOT NULL, dikirim INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS minta_dev ON minta(device_id, at);
CREATE INDEX IF NOT EXISTS minta_nomor ON minta(nomor, at);
CREATE TABLE IF NOT EXISTS perangkat(id TEXT PRIMARY KEY, akun_id TEXT NOT NULL, device_id TEXT NOT NULL, nama TEXT, token_hash TEXT NOT NULL UNIQUE,
  dibuat INTEGER NOT NULL, terakhir INTEGER NOT NULL, dicabut INTEGER);
CREATE INDEX IF NOT EXISTS perangkat_akun ON perangkat(akun_id);`;

export const authFile = () => path.resolve(process.env.APP_AUTH_DB || path.join(process.env.STATE_DIR || 'data/state', 'app-auth.db'));
let db = null, dbFile = null;
export function authDb() { const f = authFile(); if (!db || dbFile !== f) { db = openDb(f, SCHEMA); dbFile = f; } return db; }
export const snapshotAuth = () => snapshot(authDb(), authFile());
export function _closeAuth() { try { db?.close(); } catch { /* abaikan */ } db = null; dbFile = null; }

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (garam, kode) => crypto.createHmac('sha256', garam).update(String(kode)).digest('hex');
const fail = (http, kode, pesan, rinci = {}) => ({ error: { http, kode, pesan, rinci } });

/** POST /auth/otp/minta. Selalu 202 seragam (tak membocorkan nomor terdaftar); 429 hanya untuk batas per perangkat. */
export function requestOtp(body, now = Date.now()) {
  const nomor = normNomor(body?.nomor); const device = body?.device_id;
  if (!nomor || !isUuid(device)) return fail(422, 'validasi_gagal', 'Nomor atau ID perangkat tidak valid.');
  const nama = typeof body?.nama_perangkat === 'string' ? body.nama_perangkat.normalize('NFC').slice(0, 60) : null;
  const d = authDb();
  const last = d.prepare('SELECT MAX(at) AS at FROM minta WHERE device_id = ?').get(device)?.at;
  if (last && now - last < RULES.perDeviceMs) {
    const sisa = Math.ceil((RULES.perDeviceMs - (now - last)) / 1000);
    return fail(429, 'terlalu_sering', 'Tunggu sebentar sebelum meminta kode lagi.', { ulang_setelah_detik: sisa });
  }
  const row = d.prepare('INSERT INTO minta(device_id, nomor, at) VALUES (?, ?, ?)').run(device, nomor, now);
  const akun = byNomor(nomor); let terkirim = false;
  if (akun) {                                                                          // batas per nomor dan global: diam-diam
    const hourAgo = now - 3600_000;
    const perNomor = d.prepare('SELECT COUNT(*) AS n FROM minta WHERE nomor = ? AND dikirim = 1 AND at > ?').get(nomor, hourAgo).n;
    const global = d.prepare('SELECT COUNT(*) AS n FROM minta WHERE dikirim = 1 AND at > ?').get(hourAgo).n;
    if (perNomor < RULES.perNomorHour && global < RULES.globalHour) {
      const kode = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'); const garam = crypto.randomBytes(16).toString('hex');
      d.prepare(`INSERT INTO otp(nomor, device_id, hash, garam, nama, dibuat, kedaluwarsa, percobaan) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(nomor, device_id) DO UPDATE SET hash = excluded.hash, garam = excluded.garam, nama = excluded.nama, dibuat = excluded.dibuat, kedaluwarsa = excluded.kedaluwarsa, percobaan = 0`)
        .run(nomor, device, hmac(garam, kode), garam, nama, now, now + RULES.otpMs);
      d.prepare('UPDATE minta SET dikirim = 1 WHERE id = ?').run(row.lastInsertRowid);
      enqueue('otp', { nomor, kode, exp: now + RULES.otpMs }, now); terkirim = true;
    }
  }
  // Audit O10: nomor asing (atau yang jatahnya habis) mendapat baris kode yang tidak mungkin benar, supaya jawaban periksa sama dengan nomor terdaftar.
  if (!terkirim && saklar('masuk_ketat')) {
    d.prepare('DELETE FROM otp WHERE kedaluwarsa < ?').run(now);
    d.prepare(`INSERT INTO otp(nomor, device_id, hash, garam, nama, dibuat, kedaluwarsa, percobaan) VALUES (?, ?, ?, ?, NULL, ?, ?, 0) ON CONFLICT(nomor, device_id) DO NOTHING`)
      .run(nomor, device, crypto.randomBytes(32).toString('hex'), crypto.randomBytes(16).toString('hex'), now, now + RULES.otpMs);
  }
  return { status: 202, body: { berlaku_detik: RULES.otpMs / 1000, ulang_setelah_detik: RULES.perDeviceMs / 1000 }, nomor, terdaftar: Boolean(akun), id: row.lastInsertRowid };
}
/** Permintaan yang kodenya tidak akan sampai tidak memakan jatah, supaya orangnya bisa langsung mencoba lagi sesudah chat dengan Cecilia. */
export const lupakanMinta = (id) => { authDb().prepare('DELETE FROM minta WHERE id = ?').run(id); };

/** POST /auth/otp/periksa. Benar: token perangkat baru (kembalian `akun` dan `lain` hanya untuk server). */
export function verifyOtp(body, now = Date.now()) {
  const nomor = normNomor(body?.nomor); const device = body?.device_id; const kode = String(body?.kode ?? '');
  if (!nomor || !isUuid(device) || !/^\d{6}$/.test(kode)) return fail(422, 'validasi_gagal', 'Nomor, ID perangkat, atau kode tidak valid.');
  const d = authDb();
  const o = d.prepare('SELECT * FROM otp WHERE nomor = ? AND device_id = ?').get(nomor, device);
  if (!o || o.kedaluwarsa <= now) {
    if (o) d.prepare('DELETE FROM otp WHERE nomor = ? AND device_id = ?').run(nomor, device);
    return fail(410, 'kode_kedaluwarsa', 'Kode sudah tidak berlaku. Minta kode baru.');
  }
  const ok = crypto.timingSafeEqual(Buffer.from(hmac(o.garam, kode), 'hex'), Buffer.from(o.hash, 'hex'));
  if (!ok) {
    const tries = o.percobaan + 1;
    if (tries >= RULES.maxTries) d.prepare('DELETE FROM otp WHERE nomor = ? AND device_id = ?').run(nomor, device);
    else d.prepare('UPDATE otp SET percobaan = ? WHERE nomor = ? AND device_id = ?').run(tries, nomor, device);
    return fail(400, 'kode_salah', 'Kode salah.', { sisa_percobaan: Math.max(0, RULES.maxTries - tries) });
  }
  d.prepare('DELETE FROM otp WHERE nomor = ? AND device_id = ?').run(nomor, device);
  const akun = byNomor(nomor); if (!akun) return fail(410, 'kode_kedaluwarsa', 'Kode sudah tidak berlaku. Minta kode baru.');
  const token = crypto.randomBytes(32).toString('base64url'); const id = crypto.randomBytes(8).toString('hex');
  d.prepare('UPDATE perangkat SET dicabut = ? WHERE akun_id = ? AND device_id = ? AND dicabut IS NULL').run(now, akun.akun_id, device);   // masuk ulang di perangkat yang sama
  d.prepare('INSERT INTO perangkat(id, akun_id, device_id, nama, token_hash, dibuat, terakhir) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, akun.akun_id, device, o.nama, sha(token), now, now);
  const lain = d.prepare('SELECT COUNT(*) AS n FROM perangkat WHERE akun_id = ? AND dicabut IS NULL AND id <> ?').get(akun.akun_id, id).n;
  return { status: 200, body: { token_perangkat: token, akun_id: akun.akun_id, zona_waktu: ZONA }, akun, perangkat: { id, nama: o.nama }, lain };
}

/** Token Bearer -> {akun, perangkat} atau galat 401. */
export function authenticate(header, now = Date.now()) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(String(header || ''));
  if (!m) return fail(401, 'token_tidak_valid', 'Sesi tidak valid. Masuk lagi.');
  const d = authDb(); const p = d.prepare('SELECT * FROM perangkat WHERE token_hash = ?').get(sha(m[1]));
  if (!p) return fail(401, 'token_tidak_valid', 'Sesi tidak valid. Masuk lagi.');
  if (p.dicabut) return fail(401, 'perangkat_dicabut', 'Perangkat ini sudah dikeluarkan. Masuk lagi.');
  const akun = byAkunId(p.akun_id); if (!akun) return fail(401, 'token_tidak_valid', 'Sesi tidak valid. Masuk lagi.');
  if (saklar('masuk_ketat') && now - p.terakhir > RULES.hangusMs) { d.prepare('UPDATE perangkat SET dicabut = ? WHERE id = ?').run(now, p.id); return fail(401, 'token_tidak_valid', 'Sudah lama tidak dipakai. Masuk lagi.'); }
  if (now - p.terakhir > RULES.touchMs) d.prepare('UPDATE perangkat SET terakhir = ? WHERE id = ?').run(now, p.id);
  return { akun, perangkat: p };
}
export function logout(perangkatId, now = Date.now()) { authDb().prepare('UPDATE perangkat SET dicabut = ? WHERE id = ? AND dicabut IS NULL').run(now, perangkatId); }
export function listDevices(akunId, currentId) {
  return authDb().prepare('SELECT id, nama, dibuat, terakhir FROM perangkat WHERE akun_id = ? AND dicabut IS NULL ORDER BY dibuat').all(akunId)
    .map((p) => ({ id: p.id, nama_perangkat: p.nama, dibuat: new Date(p.dibuat).toISOString(), terakhir_dilihat: new Date(p.terakhir).toISOString(), ini: p.id === currentId }));
}
export function revokeDevice(akunId, id, now = Date.now()) {
  const r = authDb().prepare('UPDATE perangkat SET dicabut = ? WHERE id = ? AND akun_id = ? AND dicabut IS NULL').run(now, String(id), akunId);
  return r.changes > 0;
}
/** #51: cabut semua token satu akun (saat aksesnya dicabut). @returns {number} jumlah perangkat yang dikeluarkan */
export const cabutSemua = (akunId, now = Date.now()) => authDb().prepare('UPDATE perangkat SET dicabut = ? WHERE akun_id = ? AND dicabut IS NULL').run(now, String(akunId)).changes;
/** Perangkat aktif dan kapan terakhir dipakai (untuk daftar akun; tanpa nama perangkat). */
export function pemakaian(akunId) { const r = authDb().prepare('SELECT COUNT(*) AS n, MAX(terakhir) AS t FROM perangkat WHERE akun_id = ? AND dicabut IS NULL').get(String(akunId)); return { perangkat: r.n, terakhir: r.t ? new Date(r.t).toISOString() : null }; }
/** Buang semua jejak masuk satu akun: perangkat, kode, dan permintaan kodenya. */
export function hapusJejak(akunId, nomor) { const d = authDb(); d.prepare('DELETE FROM perangkat WHERE akun_id = ?').run(String(akunId)); for (const n of nomor) { d.prepare('DELETE FROM otp WHERE nomor = ?').run(n); d.prepare('DELETE FROM minta WHERE nomor = ?').run(n); } }
/** Bersih-bersih: permintaan > 1 hari, OTP kedaluwarsa, perangkat dicabut > 90 hari. */
export function pruneAuth(now = Date.now()) {
  const d = authDb();
  d.prepare('DELETE FROM minta WHERE at < ?').run(now - 86400_000);
  d.prepare('DELETE FROM otp WHERE kedaluwarsa < ?').run(now);
  d.prepare('DELETE FROM perangkat WHERE dicabut IS NOT NULL AND dicabut < ?').run(now - 90 * 86400_000);
}
