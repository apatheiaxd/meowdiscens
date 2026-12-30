// #51/#97: jalur kelola akun Meowdiscens. HTTP di soket Unix (izin 600, folder sendiri supaya bisa dipasang ke ruang tertutup layanan lain),
// terpisah dari alamat yang menghadap internet; pola headscale (pengelola lewat soket lokal, penghapusan didahului uji kering).
// Pemanggil: bot (/akunapp) dan konsol (#97), yang juga mengurus jenis soal lewat sini. Aturan jumlah dijaga di accounts.js. Mati sampai saklar `kelola` dinyalakan.
// Jawaban memuat nomor (pemanggilnya pemilik), tidak pernah uid atau akun_id. Isi data seseorang hanya keluar lewat /isi, dan hanya bila ia mengizinkannya.
// Log hanya nama tindakan dan hasilnya.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as acc from './accounts.js';
import * as auth from './auth.js';
import { daftarLagi, hapusAkun } from './hapus-akun.js';
import { normNomor } from './rules.js';
import { saklar } from './saklar.js';
import { ringkasGalat } from './ai/catat.js';
import { ringkas, tindakanSoal } from './soal-kelola.js';
import { isi, pantau } from './pantau.js';
import { ringkasAi, tindakanAi } from './ai-kelola.js';

export const kelolaSock = () => path.resolve(process.env.MEOW_KELOLA_SOCK || path.join(path.resolve(process.env.APP_STATE_DIR || path.join(path.dirname(path.resolve(process.env.USERS_DIR || 'data/users')), 'state')), 'kelola', 'kelola.sock'));
const MAKS = 4 * 1024;
const kirim = (res, s, b) => { const t = JSON.stringify(b); res.writeHead(s, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(t), 'Cache-Control': 'no-store' }); res.end(t); };
function badan(req) {
  return new Promise((ok) => {
    const c = []; let n = 0; req.on('data', (x) => { n += x.length; if (n <= MAKS) c.push(x); });
    req.on('end', () => { if (n > MAKS) return ok(null); try { const j = JSON.parse(Buffer.concat(c).toString('utf8') || '{}'); ok(j && typeof j === 'object' && !Array.isArray(j) ? j : null); } catch { ok(null); } });
    req.on('error', () => ok(null));
  });
}
/** Satu akun seperti yang boleh dilihat pengelola. */
const bentuk = (a) => ({ nomor: a.nomor, nama: a.nama || null, aktif: !a.dicabut, sejak: a.ditambah || null, dicabut: a.dicabut || null, alias: a.alias || [], ...auth.pemakaian(a.akun_id) });
export const daftar = (now = Date.now()) => ({ akun: acc.semuaAkun().map(bentuk), batas: { maks: acc.AKUN.maks, aktif: acc.listAccounts().length, per_hari: acc.AKUN.perHari, sisa_hari_ini: acc.sisaHariIni(now) }, daftar_rusak: acc.daftarRusak() });

/** @param {{call?:Function}} [o] `call` = penghubung ke Cecilia, diganti saat uji */
export function tindakan(op, b, now = Date.now(), { call } = {}) {
  if (op === 'tambah') { const r = acc.tambahAkun(b, now); if (r.ok) daftarLagi(r.akun.uid); return r; }
  if (op === 'hapus') return hapusAkun(normNomor(b.nomor), { kering: b.kering === true, now, call });
  if (op === 'pulihkan') return acc.pulihkanAkun(b.nomor);
  if (op === 'tautkan') return acc.tautkanNomor(b.lama, b.baru);
  if (op === 'cabut') {
    if (b.kering === true) { const a = acc.byNomor(b.nomor); return a ? { ok: true, kering: true, akun: a, akibat: { perangkat_keluar: auth.pemakaian(a.akun_id).perangkat, data_dihapus: false } } : { ok: false, kode: 'tidak_ditemukan', pesan: 'Nomor ini tidak terdaftar atau sudah dicabut.' }; }
    const r = acc.cabutAkun(b.nomor, now); if (r.ok) r.akibat = { perangkat_keluar: auth.cabutSemua(r.akun.akun_id, now), data_dihapus: false };
    return r;
  }
  return null;
}
export function createKelola({ log = () => {}, now = () => Date.now(), call } = {}) {
  return http.createServer(async (req, res) => {
    const p = String(req.url || '').split('?')[0];
    try {
      if (req.method === 'GET' && p === '/sehat') return kirim(res, 200, { ok: true, nyala: saklar('kelola') });
      if (!saklar('kelola')) return kirim(res, 403, { galat: 'dimatikan', pesan: 'Pengelolaan akun belum dinyalakan.' });
      if (req.method === 'GET' && p === '/akun') return kirim(res, 200, daftar(now()));
      if (req.method === 'GET' && p === '/soal') return kirim(res, 200, ringkas());
      if (req.method === 'GET' && p === '/ai') return kirim(res, 200, ringkasAi(now()));
      const ai = req.method === 'POST' ? /^\/ai\/(saklar|batas|model)$/.exec(p)?.[1] : null;
      if (ai) { const b = await badan(req); if (!b) return kirim(res, 400, { galat: 'permintaan_salah', pesan: 'Isi permintaan tidak sah.' }); const r = tindakanAi(ai, b); log('ai.kelola', { op: ai, ok: r.ok, ...(r.ok ? {} : { kode: r.kode }) }); return r.ok ? kirim(res, 200, r) : kirim(res, 422, { galat: r.kode, pesan: r.pesan }); }
      if (req.method === 'GET' && p === '/pantau') return kirim(res, 200, pantau(now()));
      if (req.method === 'GET' && p === '/isi') {
        const q = new URL(String(req.url), 'http://x').searchParams; const r = isi({ tanda: q.get('tanda'), bagian: q.get('bagian'), mulai: q.get('mulai') || 0 }); log('pantau.isi', { bagian: r.ok ? r.bagian : null, ok: r.ok, ...(r.ok ? {} : { kode: r.kode }) });
        return r.ok ? kirim(res, 200, r) : kirim(res, r.kode === 'tanpa_izin' ? 403 : r.kode === 'isian' ? 422 : 404, { galat: r.kode, pesan: r.pesan });
      }
      const jenis = req.method === 'POST' ? /^\/soal\/jenis\/(tambah|hapus)$/.exec(p)?.[1] : null;
      if (jenis) { const b = await badan(req); if (!b) return kirim(res, 400, { galat: 'permintaan_salah', pesan: 'Isi permintaan tidak sah.' }); const r = tindakanSoal(jenis, b, now()); log('soal.kelola', { op: jenis, ok: r.ok, ...(r.ok ? {} : { kode: r.kode }) }); return kirim(res, r.ok ? 200 : 422, r.ok ? r : { galat: r.kode, pesan: r.pesan }); }
      const op = req.method === 'POST' ? /^\/akun\/(tambah|cabut|pulihkan|tautkan|hapus)$/.exec(p)?.[1] : null;
      if (!op) return kirim(res, 404, { galat: 'tidak_ditemukan', pesan: 'Tidak ada.' });
      const b = await badan(req); if (!b) return kirim(res, 400, { galat: 'permintaan_salah', pesan: 'Isi permintaan tidak sah.' });
      const r = await tindakan(op, b, now(), { call }); log('akun.kelola', { op, ok: r.ok, ...(r.ok ? {} : { kode: r.kode }), ...(r.kering ? { kering: true } : {}) });
      return kirim(res, r.ok ? 200 : 422, r.ok ? { ok: true, akun: bentuk(r.akun), ...(r.kering ? { kering: true } : {}), ...(r.akibat ? { akibat: r.akibat } : {}) } : { galat: r.kode, pesan: r.pesan });
    } catch (e) { log('akun.kelola_gagal', { err: ringkasGalat(e) }); if (!res.headersSent) kirim(res, 500, { galat: 'gagal', pesan: 'Gagal. Tidak ada yang berubah atau lihat daftarnya lagi.' }); }
  });
}
export function dengarkanKelola(server, file = kelolaSock()) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); try { fs.unlinkSync(file); } catch { /* belum ada */ }
  return new Promise((ok, gagal) => { server.once('error', gagal); server.listen(file, () => { try { fs.chmodSync(file, 0o600); } catch { /* opsional */ } ok(file); }); });
}
