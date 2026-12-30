#!/usr/bin/env node
// #48 (/datatunning): periksa data Meowdiscens satu akun, dan perbaiki SATU masalah bila diminta. Bawaan hanya membaca.
//   Laporan:            node scripts/meow-tuning.mjs --uid u001 [--isi] [--json]
//   Lihat akibatnya:    node scripts/meow-tuning.mjs --uid u001 --perbaiki <kode>
//   Kerjakan:           node scripts/meow-tuning.mjs --uid u001 --perbaiki <kode> --ya
// --isi menampilkan potongan catatan dan HANYA berlaku untuk akun pemilik; akun lain selalu hitungan saja.
// Salinan utuh dibuat sebelum memperbaiki, di backup/meowdiscens/tuning (tiga terakhir per akun). Mengembalikan: hentikan layanan, salin balik ke app.db.
import fs from 'node:fs';
import path from 'node:path';
import { uidSah } from '../src/app/rules.js';
import { JALUR } from '../src/bersama/config.js';

const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; }; const ada = (k) => a.includes(k);
const gagal = (m) => { console.error('GAGAL: ' + m); process.exit(1); };
process.env.USERS_DIR = path.resolve(opt('--users-dir') || process.env.USERS_DIR || path.resolve(import.meta.dirname, '..', 'data', 'users'));
const uid = opt('--uid'); if (!uidSah(uid)) gagal('--uid wajib (mis. u001)');
/** Akun pemilik menurut daftar orang Cecilia (hanya satu kata dibaca). Tidak terbaca = dianggap bukan pemilik. */
const pemilik = (() => { try { return JSON.parse(fs.readFileSync(opt('--registri') || path.join(JALUR.cecilia(), 'data', 'users', 'registry.json'), 'utf8')).master || null; } catch { return null; } })();
const milikSendiri = pemilik !== null && uid === pemilik; if (ada('--isi') && !milikSendiri) gagal('--isi hanya untuk akun pemilik; akun lain hanya hitungan');
const { periksa, teksLaporan } = await import('../src/app/periksa-data.js');
const kode = opt('--perbaiki');
if (!kode) { const r = periksa(uid, { isi: ada('--isi') }); if (r && !milikSendiri) for (const t of r.temuan) delete t.id; console.log(ada('--json') ? JSON.stringify(r) : teksLaporan(r, milikSendiri ? 'akunmu' : 'akun ini')); process.exit(0); }
const { perbaiki } = await import('../src/app/rawat-data.js'); const { _closeUsers } = await import('../src/app/sync.js');
const r = perbaiki(uid, kode, { ya: ada('--ya'), salinanDir: opt('--salinan') || path.join(JALUR.induk(), 'backup', 'meowdiscens', 'tuning') }); _closeUsers();
if (!r.ok) gagal(r.pesan);
console.log(ada('--json') ? JSON.stringify(r) : !r.jumlah ? 'Tidak ada yang perlu diperbaiki.' : r.dikerjakan === undefined ? `${r.jumlah} temuan akan ${r.akan}. Belum ada yang berubah; tambahkan --ya untuk mengerjakan.` : `${r.dikerjakan} dikerjakan (${r.akan}). Salinan sebelum diubah: ${r.salinan}.`);
