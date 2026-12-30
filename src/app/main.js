// Titik masuk layanan API aplikasi (unit systemd meowdiscens, dulu wa-agent-app). Hanya mendengar di 127.0.0.1 sampai HTTPS diputuskan.
import { createServer } from './server.js';
import { JALUR } from '../bersama/config.js';
import { snapshotAuth, pruneAuth, authDb } from './auth.js';
import { snapshotUsers, pruneUser, userDb, userDbFile, buangTerhapus } from './sync.js';
import { listAccounts, daftarRusak, semuaAkun, namaiAkun } from './accounts.js';
import { buatSamaNama } from './tanya-cecilia.js';
import { putaran, susunSemua } from './kerja.js';
import { akun, pasangLog, ringkasGalat } from './ai/catat.js';
import { pastikanSetelan } from './ai/tugas.js';
import { kabari as kabariAi } from './ai/gerbang.js';
import { terbitkanUlangan } from './latihan.js';
import { tulisGraf } from './graf-ringkas.js';
import { createKelola, dengarkanKelola } from './kelola.js';
import { createSkor, dengarkanSkor } from './skor.js';
import { saklar, pastikanSaklar } from './saklar.js';
import { tinjauMalam } from './ai/tinjau.js';
import { sapuBatal } from './reset.js';
import { JEDA, PERTAMA, mulaiKerja, tandaiNyala } from './jadwal.js';
import * as bacaan from './bacaan.js';
import * as audio from './audio.js';
import fs from 'node:fs';
import path from 'node:path';

const host = process.env.APP_HOST || '127.0.0.1';
const port = JALUR.port.meowdiscens();   // putaran 18 (177.P2)
// Putaran 19 (RANCANGAN 179, 19.6): log JSON juga ke meowdiscens/data/logs/app-<tanggal>.log (putar harian, simpan 14 hari), supaya `periksa`
// dan /rancang membacanya. Isi tetap hanya nama, angka, dan status. Akun ditulis sebagai label anonim `a` (HMAC uid dengan garam lokal), bukan uid.
const DATA = path.dirname(path.resolve(process.env.USERS_DIR || 'data/users'));
const LOG_DIR = process.env.APP_LOG_DIR || path.join(DATA, 'logs');
const LOG_SIMPAN_HARI = 14;
function tulisBerkas(line, t) { try { fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 }); fs.appendFileSync(path.join(LOG_DIR, `app-${t.slice(0, 10)}.log`), line + '\n', { mode: 0o600 }); } catch { /* log berkas tidak boleh menjatuhkan layanan */ } }
const log = (ev, f = {}) => { const t = new Date().toISOString(); const line = JSON.stringify({ t, ev, ...f }); console.log(line); tulisBerkas(line, t); };
pasangLog(log);   // #123: log AI (`ai.*`) lewat log yang sama; label akun `a` dari ai/catat.js (garam yang sama)
function bersihLog(now) {
  try { for (const n of fs.readdirSync(LOG_DIR)) { const m = n.match(/^app-(\d{4}-\d{2}-\d{2})\.log$/); if (m && now - Date.parse(m[1] + 'T00:00:00Z') > (LOG_SIMPAN_HARI + 1) * 86400_000) fs.rmSync(path.join(LOG_DIR, n), { force: true }); } } catch { /* belum ada folder */ }
}

if (!['127.0.0.1', '::1', 'localhost'].includes(host) && process.env.APP_ALLOW_PUBLIC !== '1') {
  log('app.refuse_public', { host }); process.exit(1);                    // tanpa TLS, token perangkat tak boleh lewat jaringan terbuka
}

function housekeeping() {
  const now = Date.now(); if (daftarRusak()) log('app.daftar_akun_rusak', {});
  try { authDb(); pruneAuth(now); } catch (e) { log('app.prune_failed', { err: ringkasGalat(e) }); }
  for (const a of listAccounts()) {
    try {
      const db = userDb(a.uid); pruneUser(a.uid, now);
      if (saklar('buang_raw')) { const b = buangTerhapus(a.uid, now); if (b.raw || b.versi) log('app.buang_terhapus', { a: akun(a.uid), ...b }); }
      const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;                  // 19.10: ukur pertumbuhan (tanpa memangkas lebih dari aturan 90 hari yang ada)
      let mb = null; try { mb = Number((fs.statSync(userDbFile(a.uid)).size / 1048576).toFixed(1)); } catch { /* belum ada */ }
      // putaran 20 (180.K3; lintas-tag kecil dari konsol): stok Polished (simpul graf) dan butir Learning List buatan Cecilia, untuk tab meowdiscens konsol
      const polished = (() => { try { return n('polished_node'); } catch { return null; } })();
      const butir = (() => { try { return db.prepare("SELECT COUNT(*) AS n FROM topik WHERE sumber = 'cecilia'").get().n; } catch { return null; } })();
      log('app.ukuran', { a: akun(a.uid), kirim: n('kirim'), peristiwa: n('peristiwa'), soal: n('soal'), topik: n('topik'), raw: n('raw'), polished, butir, mb });
    } catch (e) { log('app.prune_failed', { err: ringkasGalat(e) }); }
  }
  bersihLog(now); try { const h = sapuBatal(now); if (h) log('reset.salinan_dibuang', { n: h }); } catch (e) { log('reset.sapu_gagal', { err: ringkasGalat(e) }); }
  try { if (pastikanSaklar()) log('app.saklar_dibuat', {}); } catch { /* opsional */ }
  try { const t0 = Date.now(); const n = tulisGraf(listAccounts().map((a) => a.uid), { now, log }); log('graf.ditulis', { n, ms: Date.now() - t0 }); } catch (e) { log('graf.gagal', { err: ringkasGalat(e) }); }
  try { if (pastikanSetelan()) log('ai.setelan_dibuat', {}); } catch { /* opsional */ }
  try { kabariAi(); } catch { /* opsional */ }
  try { snapshotAuth(); const n = snapshotUsers().length; log('app.snapshot', { users: n }); } catch (e) { log('app.snapshot_failed', { err: ringkasGalat(e) }); }
}

// RANCANGAN 120, #123: pekerja latar Raw -> Polished, learning list, soal, penilaian (AI Meowdiscens sendiri lewat gateway). APP_KERJA=0 mematikan.
let kerjaJalan = false;
async function kerjaLatar() {
  if (kerjaJalan || process.env.APP_KERJA === '0') return; kerjaJalan = true; mulaiKerja('putaran');
  try { const uids = listAccounts().map((a) => a.uid); await putaran(uids, { log, akun }); await tinjauMalam({ uids }); } catch (e) { log('meow.gagal', { err: ringkasGalat(e) }); }
  finally { kerjaJalan = false; }
}
tandaiNyala(); const kerjaTimer = setInterval(kerjaLatar, JEDA.putaran); kerjaTimer.unref();
// Putaran 7: Raw → Polished dipicu Raw baru (diperiksa tiap menit; susunUser menunggu 5 menit sejak Raw terbaru)
async function susunLatar() {
  if (kerjaJalan || process.env.APP_KERJA === '0') return; kerjaJalan = true; mulaiKerja('susun');
  try { await susunSemua(listAccounts().map((a) => a.uid), { log, akun }); } finally { kerjaJalan = false; }
}
const susunTimer = setInterval(susunLatar, JEDA.susun); susunTimer.unref();
setTimeout(kerjaLatar, PERTAMA.putaran).unref();
// #47: soal yang jatuh tempo terbit lagi (kode saja, tanpa AI).
function ulangLatar() { mulaiKerja('ulang'); for (const a of listAccounts()) { try { const n = terbitkanUlangan(a.uid); if (n) log('ulang.terbit', { a: akun(a.uid), n }); } catch (e) { log('ulang.gagal', { a: akun(a.uid), err: ringkasGalat(e) }); } } }
const ulangTimer = setInterval(ulangLatar, JEDA.ulang); ulangTimer.unref(); setTimeout(ulangLatar, PERTAMA.ulang).unref();
// Bacaan: ambil hasil ubah ke PDF dari bot, lalu periksa isinya dengan AI. Tanpa pekerjaan, tidak ada berkas yang dibuka.
bacaan.pasang(listAccounts); audio.pasang(listAccounts);
const bacaanTimer = setInterval(() => { if (process.env.APP_KERJA === '0') return; try { bacaan.urusUbah(); } catch (e) { log('bacaan.galat', { err: ringkasGalat(e) }); } audio.urus().catch((e) => log('audio.galat', { err: ringkasGalat(e) })); bacaan.periksaSemua().catch((e) => log('bacaan.galat', { err: ringkasGalat(e) })); }, 5_000); bacaanTimer.unref();
// #51/#97: jalur kelola akun di soket sendiri; menolak semua tindakan sampai saklar `kelola` dinyalakan.
const kelola = createKelola({ log }); dengarkanKelola(kelola).then(() => log('kelola.dengar', { nyala: saklar('kelola') })).catch((e) => log('kelola.gagal', { err: ringkasGalat(e) }));

const samaNama = buatSamaNama({ daftar: () => semuaAkun().map((a) => ({ nomor: a.nomor, nama: a.nama || null })), terima: namaiAkun });
const namaTimer = setInterval(() => samaNama().catch((e) => log('nama.gagal', { err: ringkasGalat(e) })), 30_000); namaTimer.unref();

const server = createServer({ log });
server.listen(port, host, () => { log('app.start', { host, port, node: process.version }); housekeeping(); });
const timer = setInterval(housekeeping, 6 * 3600_000); timer.unref();     // salinan konsisten untuk cadangan malam + pemangkasan
const skor = createSkor({ log }); dengarkanSkor(skor).catch((e) => log('skor.gagal', { err: ringkasGalat(e) }));
const stop = () => { clearInterval(timer); clearInterval(kerjaTimer); clearInterval(susunTimer); clearInterval(ulangTimer); clearInterval(bacaanTimer); clearInterval(namaTimer); kelola.close(); skor.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.on('unhandledRejection', (e) => { log('app.unhandled', { err: ringkasGalat(e) }); });   // satu janji yang gagal tidak boleh mematikan layanan untuk semua orang
process.on('uncaughtException', (e) => { log('app.uncaught', { err: ringkasGalat(e) }); process.exit(1); });
