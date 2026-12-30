// Gerbang AI Meowdiscens (#123): jatah harian dan per menit, antrean (satu pekerjaan latar, satu yang ditunggu orang), pemutus gateway, dan pendinginan
// model. Jatah dipotong SEBELUM mengirim: dulu panggilan yang habis waktu tidak pernah terhitung (temuan A7). Keadaan di `state/ai-pakai.json`:
// hanya angka, nama model, dan label akun anonim.
import path from 'node:path';
import { atomicWrite, readJson } from '../../bersama/fsx.js';
import { wibDay } from '../rules.js';
import { stateDir, akun as label, catat, waktu } from './catat.js';
import { TUGAS, BANTU_BERSAKLAR, setelan, jalurTugas, modelTugas, NAMA_TUGAS } from './tugas.js';
import { createRem } from '../../bersama/rem.js';
import { kunciGateway } from './kunci.js';

/** Galat AI tanpa isi. kelas: lihat `golongkan` di klien.js, ditambah tanpa-kunci, pemutus, jatah, jatah-akun, rem, bentuk, batal. dicoba = sempat memanggil model. */
export class GalatAI extends Error {
  constructor(kelas, { pulihMs = 0, model = null, dicoba = false } = {}) { super(kelas); this.name = 'GalatAI'; this.kelas = kelas; this.pulihMs = pulihMs; this.model = model; this.dicoba = dicoba; }
}
const mnt = (n) => n * 60_000;
export const GERBANG = Object.freeze({ ambang: 3, tanggaMs: Object.freeze([2, 5, 15, 30].map(mnt)), kunciMs: mnt(30), modelMs: Object.freeze([2, 10, 60].map(mnt)), hilangMs: mnt(360), bentukMs: mnt(60),
  gagalDalamMs: mnt(10), tungguModelMs: mnt(1) });

const berkas = () => path.join(stateDir(), 'ai-pakai.json');
const terpisah = (tugas) => Boolean(TUGAS[tugas]?.jatah);
const PEMUTUS = () => ({ gagal: 0, tangga: 0, sampai: 0, sebab: null });
let S = null, milik = null; const menit = [];
function muat(now = waktu.kini()) {
  const f = berkas();
  if (!S || milik !== f) { const j = readJson(f, null); S = { hari: '', n: 0, akun: {}, tugas: {}, kelas: {}, model: {}, banding: {}, ...(j && typeof j === 'object' ? j : {}) }; S.pemutus = { ...PEMUTUS(), ...(S.pemutus || {}) }; S.pemutusSendiri ||= {}; milik = f; }
  const hari = wibDay(now); if (S.hari !== hari) Object.assign(S, { hari, n: 0, akun: {}, tugas: {}, kelas: {} });
  return S;
}
const simpan = () => { try { atomicWrite(berkas(), JSON.stringify(S)); } catch { /* hitungan di memori tetap berlaku */ } };
export const _muatUlang = () => { S = null; menit.length = 0; };
export const pemakaian = (now) => structuredClone(muat(now));

const rantai = new Map();
/** Satu pekerjaan sekali per jenis antrean, berurutan. Debat ("orang") tidak menunggu pekerjaan latar. */
export function antre(jenis, fn, signal) {
  const p = (rantai.get(jenis) || Promise.resolve()).then(() => { if (signal?.aborted) throw new GalatAI('batal'); return fn(); });
  rantai.set(jenis, p.catch(() => {})); return p;
}

// ---------- rem dari konsol (#131) ----------
// Pemilik bisa menahan AI dari Kendali. "Hemat" atau kerja latar dihentikan: merapikan catatan, soal, dan penilaian menunggu; debat tetap jalan karena orangnya
// menunggu. "Henti": tidak ada panggilan sama sekali. Diperiksa sebelum TIAP panggilan, jadi pekerjaan yang sedang berjalan pun berhenti di panggilan berikutnya.
let rem = null; const remKini = () => (rem ||= createRem({ catat: (ev, isi) => catat(ev, isi) }));
export const _remUlang = () => { rem = null; };
/** Boleh memanggil model sekarang? `orang` = ada yang sedang menunggu jawabannya. */
export const bolehKerja = (orang = false) => (orang ? remKini().bolehAi({ ditunggu: true }) : remKini().bolehAi() && remKini().bolehLatar());

/** Panggilan hari ini di luar tugas yang jatahnya sendiri. */
const umum = (s) => s.n - Object.keys(s.tugas).filter(terpisah).reduce((n, t) => n + s.tugas[t], 0);
const sampaiBesok = (now) => 86_400_000 - ((now + 7 * 3_600_000) % 86_400_000);
/** Potong jatah satu panggilan; menunggu bila batas per menit tercapai. */
export async function slot(tugas, uid) {
  if (!bolehKerja(TUGAS[tugas]?.orang) || (BANTU_BERSAKLAR.includes(tugas) && jalurTugas(tugas) === 'mati')) throw new GalatAI('rem');
  const now = waktu.kini(); const s = muat(now); const b = setelan().batas; const sendiri = TUGAS[tugas]?.jatah; const a = uid && !sendiri ? label(uid) : null;
  if (sendiri) { if ((s.tugas[tugas] || 0) >= b[sendiri]) throw new GalatAI('jatah', { pulihMs: sampaiBesok(now) }); }
  else if (umum(s) >= b.perHari) throw new GalatAI('jatah');
  if (a && (s.akun[a] || 0) >= b.perAkun) throw new GalatAI('jatah-akun');
  for (;;) {
    const t = Date.now(); while (menit.length && t - menit[0] >= 60_000) menit.shift();
    if (menit.length < Math.max(1, b.perMenit)) { menit.push(t); break; }
    await new Promise((r) => setTimeout(r, 60_000 - (t - menit[0]) + 20));
  }
  s.n++; s.tugas[tugas] = (s.tugas[tugas] || 0) + 1; if (a) s.akun[a] = (s.akun[a] || 0) + 1; simpan();
}

// ---------- pemutus: seluruh gateway dianggap satu tujuan ----------
// Tugas yang jatahnya sendiri memakai model lain, jadi pemutusnya juga sendiri: gangguan di sana tidak menghentikan soal, penilaian, dan debat.
const pemutusnya = (s, tugas) => (terpisah(tugas) ? (s.pemutusSendiri[tugas] ||= PEMUTUS()) : s.pemutus);
export function cekPemutus(tugas, now = waktu.kini()) { const p = pemutusnya(muat(now), tugas); if (p.sampai > now) throw new GalatAI('pemutus', { pulihMs: p.sampai - now }); }
/** Satu pekerjaan gagal di semua model. Tiga kali beruntun = jeda 2, 5, 15, 30 menit dengan satu percobaan pembuka; kunci ditolak = 30 menit. */
export function gagalGateway(tugas, { kelas, pulihMs = 0 }, now = waktu.kini()) {
  const p = pemutusnya(muat(now), tugas);
  if (kelas === 'batas-gateway') p.sampai = now + (pulihMs || 60_000);                                   // batas per menit milik gateway: tunggu saja, bukan tanda rusak
  else if (kelas === 'kunci') Object.assign(p, { gagal: Math.max(p.gagal + 1, GERBANG.ambang), sampai: now + GERBANG.kunciMs, sebab: 'kunci' });
  else if (++p.gagal >= GERBANG.ambang) { p.sampai = now + Math.max(GERBANG.tanggaMs[Math.min(p.tangga, GERBANG.tanggaMs.length - 1)], Math.min(pulihMs, mnt(60))); p.tangga++; p.sebab = kelas; }
  simpan(); kabari(now);
}

// ---------- pendinginan model (hanya model yang ada di daftar tugas) ----------
const M = (s, m) => (s.model[m] ||= { dingin: 0, tangga: 0, gagalAt: 0 });
export const sifat = (model) => muat().model[model] || {};
export function ingat(model, o) { Object.assign(M(muat(), model), o); simpan(); }
const dinginSampai = (s, tugas, m) => Math.max(s.model[m]?.dingin || 0, s.model[m]?.tugas?.[tugas]?.dingin || 0);
/** Berapa lama lagi sampai salah satu model tugas ini siap; 0 = sudah ada yang siap. */
export const siapLagiMs = (tugas, daftar, now = waktu.kini()) => { const s = muat(now); return Math.max(0, Math.min(...daftar.map((m) => dinginSampai(s, tugas, m))) - now); };
/** Model yang siap untuk tugas ini, berurutan. Semua dingin: yang pulih ≤ 1 menit lagi dipakai; selain itu gagal cepat tanpa memanggil. */
export function calon(tugas, daftar, now = waktu.kini()) {
  const s = muat(now); const sampai = (m) => dinginSampai(s, tugas, m);
  const siap = daftar.filter((m) => sampai(m) <= now); if (siap.length) return siap;
  const cepat = [...daftar].sort((a, b) => sampai(a) - sampai(b))[0]; const sisa = sampai(cepat) - now;
  if (sisa <= GERBANG.tungguModelMs) return [cepat]; throw new GalatAI('penuh', { pulihMs: sisa });
}
export function berhasil(model, tugas, now = waktu.kini()) {
  const s = muat(now); Object.assign(M(s, model), { dingin: 0, tangga: 0, gagalAt: 0 }); const b = s.model[model].tugas?.[tugas]; if (b) b.akhir = [...b.akhir, 0].slice(-10);
  Object.assign(pemutusnya(s, tugas), PEMUTUS()); simpan(); kabari(now);
}
export function gagalModel(model, tugas, { kelas, pulihMs = 0 }, now = waktu.kini()) {
  const s = muat(now); s.kelas[kelas] = (s.kelas[kelas] || 0) + 1; const m = M(s, model); const naik = () => { const ms = GERBANG.modelMs[Math.min(m.tangga, GERBANG.modelMs.length - 1)]; m.tangga++; return ms; };
  if (kelas === 'penuh') m.dingin = now + Math.max(naik(), pulihMs);
  else if (kelas === 'hilang') m.dingin = now + GERBANG.hilangMs;
  else if (['gangguan', 'waktu', 'habis-berpikir'].includes(kelas)) { if (now - m.gagalAt < GERBANG.gagalDalamMs) m.dingin = now + naik(); m.gagalAt = now; }   // sekali gagal belum didinginkan
  else if (kelas === 'bentuk') { const b = ((m.tugas ||= {})[tugas] ||= { akhir: [], dingin: 0 }); b.akhir = [...b.akhir, 1].slice(-10); if (b.akhir.reduce((x, y) => x + y, 0) >= 3) Object.assign(b, { dingin: now + GERBANG.bentukMs, akhir: [] }); }
  simpan();
}

// ---------- mutu per versi prompt (#103): hanya hitungan hasil yang jadi dan alasan yang ditolak ----------
export const mutu = (versi) => { const m = muat().mutu?.[versi]; return { hasil: m?.hasil || 0, ditolak: { ...(m?.ditolak || {}) } }; };
export function catatMutu(versi, hasil, ditolak = {}) {
  const s = muat(); s.mutu ||= {}; const m = (s.mutu[versi] ||= { hasil: 0, ditolak: {} }); m.hasil += hasil; for (const [k, v] of Object.entries(ditolak)) m.ditolak[k] = (m.ditolak[k] || 0) + (Number(v) || 0);
  const nama = versi.split('@')[0]; const lama = Object.keys(s.mutu).filter((k) => k.split('@')[0] === nama).sort((a, b) => Number(a.split('@')[1]) - Number(b.split('@')[1])); for (const k of lama.slice(0, -5)) delete s.mutu[k]; simpan();
}
/** Hitungan dimulai lagi sesudah dipakai menyusun usulan: usulan berikutnya butuh bukti baru. */
export function kosongkanMutu(versi) { const s = muat(); if (s.mutu?.[versi]) { delete s.mutu[versi]; simpan(); } }

/** Contoh `banding` yang sudah diukur untuk satu tugas (batas dipegang jalur.js). */
export const sudahBanding = (tugas) => muat().banding[tugas] || 0;
export function catatBanding(tugas) { const s = muat(); s.banding[tugas] = (s.banding[tugas] || 0) + 1; simpan(); }

/** Yang sedang menahan satu tugas latar, seperti yang akan ditemuinya bila memanggil sekarang. @returns {{sebab:string, sampai:number|null}|null} */
export function penahan(tugas, uid = null, now = waktu.kini()) {
  const j = jalurTugas(tugas); if (j === 'mati') return { sebab: 'dimatikan', sampai: null }; if (!bolehKerja(false)) return { sebab: 'rem', sampai: null }; if (j !== 'pintu' && !kunciGateway()) return { sebab: 'tanpa_kunci', sampai: null };
  const s = muat(now); const p = pemutusnya(s, tugas); if (p.sampai > now) return { sebab: p.sebab === 'kunci' ? 'tanpa_kunci' : 'gateway', sampai: p.sampai }; const b = setelan().batas; const sendiri = TUGAS[tugas].jatah;
  if (sendiri ? (s.tugas[tugas] || 0) >= b[sendiri] : umum(s) >= b.perHari || (uid && (s.akun[label(uid)] || 0) >= b.perAkun)) return { sebab: 'jatah', sampai: now + sampaiBesok(now) };
  const sisa = siapLagiMs(tugas, modelTugas(tugas), now); return sisa > 0 ? { sebab: 'penuh', sampai: now + sisa } : null;
}

// ---------- keadaan untuk /v1/health dan log ----------
/** siap | tanpa_kunci | gateway_mati | jatah_habis | dimatikan | jalan_lama (semua tugas lewat pintu). Tanpa rincian: rute ini publik. */
export function keadaan(now = waktu.kini()) {
  const j = NAMA_TUGAS.map(jalurTugas); if (j.every((x) => x === 'mati') || remKini().kini().ai === 'henti') return 'dimatikan'; if (j.every((x) => x === 'pintu')) return 'jalan_lama';
  if (!kunciGateway()) return 'tanpa_kunci';
  const s = muat(now); if (s.pemutus.gagal >= GERBANG.ambang) return s.pemutus.sebab === 'kunci' ? 'tanpa_kunci' : 'gateway_mati';
  return umum(s) >= setelan().batas.perHari ? 'jatah_habis' : 'siap';
}
let terakhir = null;
/** Catat keadaan hanya saat berubah. */
export function kabari(now = waktu.kini()) { const k = keadaan(now); if (k === terakhir) return k; terakhir = k; const p = muat(now).pemutus; catat('ai.keadaan', { keadaan: k, sebab: p.sebab, menit: p.sampai > now ? Math.ceil((p.sampai - now) / 60_000) : 0, n: S.n }); return k; }
