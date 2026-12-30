// Pembuka SQLite (node:sqlite bawaan Node) untuk layanan API aplikasi, plus salinan konsisten untuk cadangan.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

let DatabaseSync = null;
function driver() {
  if (DatabaseSync) return DatabaseSync;
  const orig = process.emitWarning;                       // node:sqlite berlabel eksperimental: jangan penuhi log
  process.emitWarning = (w, ...a) => (String(w?.message ?? w).includes('SQLite') ? undefined : orig.call(process, w, ...a));
  try { ({ DatabaseSync } = createRequire(import.meta.url)('node:sqlite')); } finally { process.emitWarning = orig; }
  return DatabaseSync;
}

/** Buka (atau buat) basis data di `file` dan jalankan skema. Folder dibuat dengan izin 700, berkas 600. */
export function openDb(file, schema) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const D = driver(); const db = new D(file);
  try { fs.chmodSync(file, 0o600); } catch { /* opsional */ }
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000; PRAGMA foreign_keys=ON; PRAGMA cache_size=-1000;');
  db.exec(schema);
  return db;
}

/** Salinan konsisten (VACUUM INTO) di samping berkas: <nama>.snapshot.db. Arsip cadangan malam menyalin berkas ini, bukan WAL yang sedang ditulis. */
export function snapshot(db, file) {
  const out = file.replace(/\.db$/, '') + '.snapshot.db', tmp = out + '.tmp';
  try { fs.rmSync(tmp, { force: true }); } catch { /* abaikan */ }
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  try { fs.chmodSync(tmp, 0o600); } catch { /* opsional */ }
  fs.renameSync(tmp, out);
  return out;
}

/** Jalankan fn di dalam transaksi. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sudah gagal */ } throw e; }
}
