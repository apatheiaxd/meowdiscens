#!/usr/bin/env node
// Daftarkan satu nomor yang boleh masuk. Pakai: node scripts/tambah-akun.mjs <nomor>
import { upsertAccount, semuaAkun, byNomor } from '../src/app/accounts.js';

const nomor = process.argv[2];
if (!nomor) { console.error('Pakai: node scripts/tambah-akun.mjs <nomor>'); process.exit(1); }
try {
  upsertAccount({ nomor, uid: byNomor(nomor)?.uid || `u${String(semuaAkun().length + 1).padStart(3, '0')}` });
  console.log('Terdaftar. Jalankan "npm run kode" lalu masuk lewat web.');
} catch (e) { console.error('Gagal:', e.message); process.exit(1); }
