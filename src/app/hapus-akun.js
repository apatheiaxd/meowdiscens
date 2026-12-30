// Menghapus seluruh data satu akun dari Meowdiscens. Tidak bisa dibatalkan, jadi pemanggilnya (kelola.js) menghitung dulu lewat `isiAkun`.
// Tempat baru yang menyimpan sesuatu per akun wajib ditambahkan di sini.
import fs from 'node:fs';
import path from 'node:path';
import * as acc from './accounts.js';
import * as auth from './auth.js';
import { panggil } from './ai/jalur.js';
import { akun as label } from './ai/catat.js';
import { bacaanDir, titipDir } from './bacaan.js';
import { audioDir } from './audio.js';
import { grafDir } from './graf-ringkas.js';
import { buangSemuaBatal } from './reset.js';
import { bolehBuka, tutupUser, userDb, userDbFile } from './sync.js';

const berkas = (dir, cocok) => { try { return fs.readdirSync(dir).filter(cocok).map((f) => path.join(dir, f)); } catch { return []; } };
const cari = (nomor) => acc.semuaAkun().find((a) => a.nomor === nomor || a.alias?.includes(nomor)) || null;

/** Berapa yang akan hilang. @returns {{catatan:number, topik:number, soal:number, bacaan:number, perangkat:number}} */
export function isiAkun(a) {
  const n = { catatan: 0, topik: 0, soal: 0, bacaan: 0, perangkat: auth.pemakaian(a.akun_id).perangkat };
  if (fs.existsSync(userDbFile(a.uid))) { const d = userDb(a.uid); for (const [k, t] of [['catatan', 'raw'], ['topik', 'topik'], ['soal', 'soal'], ['bacaan', 'bacaan']]) try { n[k] = d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { /* tabelnya belum pernah dibuat */ } }
  return n;
}
/**
 * @param {string} nomor sudah berbentuk baku
 * @returns {Promise<{ok:true, akun:object, akibat:object}|{ok:false, kode:string, pesan:string}>}
 */
export async function hapusAkun(nomor, { kering = false, call = panggil, now = Date.now() } = {}) {
  const a = cari(nomor); if (!a) return { ok: false, kode: 'tidak_ditemukan', pesan: 'Nomor ini tidak terdaftar.' };
  if (acc.daftarRusak()) return { ok: false, kode: 'daftar_rusak', pesan: 'Berkas daftar akun rusak. Betulkan dulu.' };
  const akibat = { ...isiAkun(a), data_dihapus: true }; if (kering) return { ok: true, kering: true, akun: a, akibat };
  const x = await call('/ringkasan', { uid: a.uid, hapus: true }); if (!x?.ok) return { ok: false, kode: 'cecilia_mati', pesan: 'Cecilia belum menjawab, jadi ringkasan orang ini di sana belum bisa dihapus. Belum ada yang dihapus.' };
  auth.cabutSemua(a.akun_id, now); acc.removeAccount(a.nomor);                      // aksesnya dulu: tidak ada yang bisa menulis lagi sesudah ini
  tutupUser(a.uid); const app = path.dirname(userDbFile(a.uid)); fs.rmSync(app, { recursive: true, force: true }); try { fs.rmdirSync(path.dirname(app)); } catch { /* masih ada isi lain */ }
  if (/^[\w-]{8,64}$/.test(a.akun_id)) for (const d of [bacaanDir(), audioDir()]) fs.rmSync(path.join(d, a.akun_id), { recursive: true, force: true });
  for (const f of [...berkas(titipDir(), (f) => f.startsWith(`${a.akun_id}.`)), ...berkas(grafDir(), (f) => f.startsWith(`${label(a.uid)}-`))]) fs.rmSync(f, { force: true });
  buangSemuaBatal(a.uid); auth.hapusJejak(a.akun_id, [a.nomor, ...(a.alias || [])]);
  return { ok: true, akun: a, akibat };
}
/** Orang yang didaftarkan lagi sesudah dihapus mulai dari kosong. */
export const daftarLagi = (uid) => bolehBuka(uid);
