#!/usr/bin/env node
// Daftarkan APK rilis baru meowdiscens (butir 107). Dijalankan HANYA lewat /eksekusi atas perintah pemilik.
// Pakai: node scripts/meow-rilis.mjs <berkas.apk> <versi a.b.c> <versi_kode> [--wajib] [--catatan "teks"] [--dir <folder rilis>]
// Menyalin APK ke folder rilis, menghitung sha256, memperbarui versi.json, menyimpan 2 rilis terbaru (APK lebih lama dihapus).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const wajib = args.includes('--wajib'); if (wajib) args.splice(args.indexOf('--wajib'), 1);
const catatan = opt('--catatan') ?? null;
const dir = path.resolve(opt('--dir') || process.env.APP_RILIS_DIR || path.resolve(import.meta.dirname, '..', 'data', 'rilis'));
const [apk, versi, kodeS] = args;
const kode = Number(kodeS);
const fail = (m) => { console.error('GAGAL: ' + m); process.exit(1); };
if (!apk || !fs.existsSync(apk) || !fs.statSync(apk).isFile()) fail('berkas APK tidak ditemukan');
if (!/^\d+\.\d+\.\d+$/.test(String(versi))) fail('versi harus a.b.c');
if (!Number.isInteger(kode) || kode < 1) fail('versi_kode harus bilangan bulat positif');
const head = Buffer.alloc(4); const fd = fs.openSync(apk, 'r'); fs.readSync(fd, head, 0, 4, 0); fs.closeSync(fd);
if (head.toString('hex') !== '504b0304') fail('bukan berkas APK (ZIP)');

fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const idx = path.join(dir, 'versi.json');
let data = { rilis: [] }; try { data = JSON.parse(fs.readFileSync(idx, 'utf8')); } catch { /* baru */ }
const rilis = (data.rilis || []).filter((r) => r.versi !== versi);
if (rilis.some((r) => r.versi_kode >= kode)) fail('versi_kode harus lebih besar dari rilis yang ada');

const berkas = `meowdiscens-${versi}.apk`; const tujuan = path.join(dir, berkas);
fs.copyFileSync(apk, tujuan + '.tmp'); fs.chmodSync(tujuan + '.tmp', 0o600); fs.renameSync(tujuan + '.tmp', tujuan);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(tujuan)).digest('hex');
rilis.push({ versi, versi_kode: kode, berkas, sha256, ukuran: fs.statSync(tujuan).size, wajib, catatan, dibuat: new Date().toISOString() });
rilis.sort((a, b) => b.versi_kode - a.versi_kode);
const simpan = rilis.slice(0, 2), buang = rilis.slice(2);
fs.writeFileSync(idx + '.tmp', JSON.stringify({ rilis: simpan }, null, 1), { mode: 0o600 }); fs.renameSync(idx + '.tmp', idx);
for (const r of buang) { try { fs.unlinkSync(path.join(dir, path.basename(r.berkas))); } catch { /* sudah tidak ada */ } }
console.log(JSON.stringify({ ok: true, versi, versi_kode: kode, sha256, ukuran: simpan[0].ukuran, disimpan: simpan.map((r) => r.versi), dibuang: buang.map((r) => r.versi) }));
