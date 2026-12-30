// Saklar fitur yang menunggu persetujuan pemilik (23 Des): kodenya terpasang, perilakunya mati sampai dinyalakan di satu berkas
// `meowdiscens/data/state/saklar.json` (berlaku tanpa restart). Berkas hilang, rusak, atau nilai selain `true` = mati.
//   kelola       #51/#97: menambah, mencabut, memulihkan, menautkan akun lewat soket kelola
//   masuk_ketat  audit O9, O10, O28: batas laju per IP di rute masuk, jawaban sama untuk nomor asing, token hangus sesudah 180 hari tak dipakai
//   buang_raw    audit O25: Raw yang dihapus pengguna dibuang permanen sesudah 30 hari
import fs from 'node:fs';
import path from 'node:path';

export const SAKLAR = Object.freeze({ kelola: false, masuk_ketat: false, buang_raw: false });
export const saklarFile = () => path.resolve(process.env.APP_SAKLAR_FILE || path.join(path.resolve(process.env.APP_STATE_DIR || path.join(path.dirname(path.resolve(process.env.USERS_DIR || 'data/users')), 'state')), 'saklar.json'));
let cache = null, kunci = '';
export function saklar(nama) {
  const f = saklarFile(); let k = f; try { const s = fs.statSync(f); k += `|${s.mtimeMs}|${s.size}|${s.ino}`; } catch { k += '|-'; }
  if (k !== kunci) { let j = null; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* belum ada atau rusak = semua mati */ } cache = j && typeof j === 'object' ? j : {}; kunci = k; }
  return Object.hasOwn(SAKLAR, nama) && cache[nama] === true;
}
/** Tulis berkasnya sekali (semua mati) supaya pemilik tahu apa yang bisa dinyalakan. */
export function pastikanSaklar() {
  const f = saklarFile(); if (fs.existsSync(f)) return false;
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.writeFileSync(f, JSON.stringify({ catatan: 'true = nyala. Berlaku tanpa restart. Arti tiap saklar: src/app/saklar.js.', ...SAKLAR }, null, 1), { mode: 0o600 });
  return true;
}
