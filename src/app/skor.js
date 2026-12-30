// Pintu sempit untuk layanan lain di mesin ini: ringkasan skor satu akun, angka saja. Soketnya di folder kotak keluar bersama, tidak pernah lewat alamat yang menghadap internet.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as acc from './accounts.js';
import * as sync from './sync.js';
import * as bacaan from './bacaan.js';
import { outboxDir } from './outbox.js';
import { ringkasGalat } from './ai/catat.js';

export const skorSock = () => path.join(outboxDir(), 'skor.sock');
const BANYAK = 10;
/** Hasil Belajar tidak dinilai lagi, jadi enam halnya selalu kosong; namanya tetap dikirim supaya penerimanya tidak perlu ikut berubah. */
const HAL = ['pemahaman', 'kejelasan', 'artikulasi', 'konsistensi', 'kritis', 'kreatif'];
const jumlahHari = (per, akhir, dari, sampai) => per.filter((x) => { const n = Math.round((Date.parse(akhir) - Date.parse(x.hari)) / 86400_000); return n >= dari && n < sampai; }).reduce((a, x) => a + x.detik, 0);

/** Ringkasan satu akun: jumlah tulisan dan lama membaca. */
export function skorAkun(uid, now = Date.now()) {
  const p = sync.penilaian(uid).body; const m = bacaan.lamaMembaca(uid, now);
  return { tulisan: p.entri.length, banyak: BANYAK, hal: HAL.map((id) => ({ id, rata: null, n: 0, lalu: null })), topik: { kuat: 0, berkembang: 0, mulai: 0 }, membaca: { hari_ini: jumlahHari(m.per_hari, m.hari_ini, 0, 1), minggu: jumlahHari(m.per_hari, m.hari_ini, 0, 7), lalu: jumlahHari(m.per_hari, m.hari_ini, 7, 14), total: m.total } };
}

const kirim = (res, s, b) => { const t = JSON.stringify(b); res.writeHead(s, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(t) }); res.end(t); };
export function createSkor({ log = () => {}, now = () => Date.now() } = {}) {
  return http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/skor') { req.resume(); return kirim(res, 404, { galat: 'tidak_ditemukan' }); }
    let t = ''; req.setEncoding('utf8'); req.on('data', (c) => { if (t.length < 1000) t += c; }); req.on('error', () => res.destroy());
    req.on('end', () => {
      try { let nomor = null; try { nomor = JSON.parse(t).nomor; } catch { /* dijawab tanpa akun */ } const a = typeof nomor === 'string' ? acc.byNomor(nomor) : null; if (!a) return kirim(res, 404, { galat: 'tanpa_akun' }); kirim(res, 200, skorAkun(a.uid, now())); } catch (e) { log('skor.gagal', { err: ringkasGalat(e) }); if (!res.headersSent) kirim(res, 500, { galat: 'gagal' }); }
    });
  });
}
export function dengarkanSkor(server, file = skorSock()) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); try { fs.unlinkSync(file); } catch { /* belum ada */ }
  return new Promise((ok, gagal) => { server.once('error', gagal); server.listen(file, () => { try { fs.chmodSync(file, 0o600); } catch { /* opsional */ } ok(file); }); });
}
