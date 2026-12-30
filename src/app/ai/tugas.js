// Tugas AI Meowdiscens (#123): daftar model berurut, suhu, batas token dan waktu, dan jalur tiap tugas. Bawaan di kode; bisa ditimpa pemilik lewat
// `state/ai.json` tanpa restart (dibaca ulang bila berkasnya berubah). Tidak ada kolam model, uji banding, atau promosi otomatis: pengalihan antar
// penyedia, pendinginan kunci, dan kuota sudah dikerjakan gateway (rujukan di RANCANGAN #123).
import fs from 'node:fs';
import path from 'node:path';
import { stateDir } from './catat.js';

/** sendiri = AI Meowdiscens lewat gateway | pintu = jalan mundur lewat Cecilia, hanya bila dinyalakan tangan
 *  | banding = hasil lama dipakai, hasil baru hanya diukur (juga hanya dengan tangan) | mati = pekerjaan ditunda. */
/** Tugas bantu yang dipakai orang secara langsung atau berjalan sendiri, jadi punya saklar juga. */
export const BANTU_BERSAKLAR = Object.freeze(['bacaan', 'petunjuk', 'tinjau']);
export const JALUR_SAH = Object.freeze(['sendiri', 'pintu', 'banding', 'mati']);
// Urutan dari ujian tetap (`uji.js`) yang dijalankan ke gateway 24 Des (angkanya di RANCANGAN #123): pembuat = yang paling jarang gagal, pemeriksa mulai dari
// yang lain. Nama `claude-*` dan `auto` di gateway kita bisa berarti model mana pun, jadi tidak dipakai untuk catatan belajar sampai pemilik memastikan
// arahnya (`izinkan_alias`) atau membuat rantai bernama (mis. "auto:meowdiscens").
const MODEL = Object.freeze(['gpt-oss-120b', 'qwen3.8-27b', 'llama-4-scout', 'nemotron-3.5-super-vl']);   // yang terakhir lambat, tetapi penyedianya lain dari tiga sebelumnya
const CADANGAN = Object.freeze([...MODEL, 'agnes-2.5-flash']);
// batasMs = satu panggilan; maksMs = satu pertanyaan termasuk model cadangannya; totalMs = satu pekerjaan termasuk perbaikan dan pemeriksanya.
const latar = (o) => Object.freeze({ model: MODEL, suhu: 0.2, maksToken: 2000, batasMs: 75_000, maksMs: 200_000, totalMs: 420_000, orang: false, ...o });
export const TUGAS = Object.freeze({
  susun: latar({ maksToken: 6000, batasMs: 90_000, maksMs: 240_000 }),
  // Learning List: jatahnya sendiri, jadi pengecekan ulang catatan lama tidak pernah menghabiskan jatah soal dan penilaian. Model pertamanya dipilih dari uji pada
  // catatan nyata: putusannya tepat, dua sampai lima kali lebih cepat, dan masih menjawab saat jatah tiga model lain habis.
  adiksimba: latar({ model: Object.freeze(['agnes-2.5-flash', MODEL[0], MODEL[2], 'gemini-3.1-flash-lite']), suhu: 0.2, maksToken: 4500, jatah: 'perAdiksimba' }),
  'periksa-adiksimba': latar({ model: Object.freeze(['agnes-2.5-flash', MODEL[0], MODEL[2], MODEL[3]]), suhu: 0, maksToken: 4000, bantu: true, jatah: 'perAdiksimba' }),
  // Soal dan penilaian punya cadangan kelima dari penyedia lain: jatah empat model pertama bisa habis bersamaan, dan jawaban yang menunggu tidak boleh ikut berhenti.
  kuis: latar({ model: CADANGAN, suhu: 0.4, maksToken: 2500 }),
  esai: latar({ model: CADANGAN, suhu: 0.4, maksToken: 2500 }),
  nilai: latar({ model: CADANGAN, suhu: 0.1, maksToken: 1600 }),
  manual: latar({ maksToken: 3000 }),
  // Tugas bantu: dipanggil di dalam tugas lain, tanpa saklar sendiri. Pemeriksa memakai urutan model lain daripada pembuatnya, supaya tidak memeriksa dirinya sendiri.
  periksa: latar({ model: Object.freeze([MODEL[1], MODEL[0], ...CADANGAN.slice(2)]), suhu: 0, maksToken: 1500, bantu: true }),
  tinjau: latar({ suhu: 0.3, maksToken: 3000, bantu: true }),
  // Membaca gambar halaman: hanya model yang bisa melihat (diuji 26 Des; model teks di atas menolaknya).
  bacaan: latar({ model: Object.freeze(['gemini-3.1-flash-lite', 'agnes-2.5-flash', 'qwen2.5-vl-72b', 'qwen3.8-27b']), suhu: 0, maksToken: 700, batasMs: 60_000, maksMs: 130_000, totalMs: 130_000, bantu: true, jatah: 'perBacaan' }),   // jatah = batas harian sendiri, terpisah dari tugas lain
  // Asisten: ditunggu orang, jawabannya pendek. Lima model dari penyedia berbeda, karena jatah per menit dua yang pertama cepat habis.
  petunjuk: Object.freeze({ model: Object.freeze(['gpt-oss-120b', 'qwen3.8-27b', 'gemini-3.1-flash-lite', 'agnes-2.5-flash', 'nemotron-3.5-super-vl']), suhu: 0.3, maksToken: 1200, batasMs: 20_000, maksMs: 45_000, totalMs: 80_000, orang: true, bantu: true }),
  debat: Object.freeze({ model: Object.freeze(MODEL.slice(0, 2)), suhu: 0.7, maksToken: 900, batasMs: 40_000, maksMs: 85_000, totalMs: 85_000, orang: true }),   // orang menunggu: antrean sendiri
});
export const NAMA_TUGAS = Object.freeze(Object.keys(TUGAS).filter((t) => !TUGAS[t].bantu));
export const BATAS = Object.freeze({ perMenit: 30, perHari: 240, perAkun: 120, perBacaan: 300, perAdiksimba: 150 });   // gateway: 120 per menit untuk seluruh server, dipakai bersama bot

const BAWAAN_GATEWAY = /^auto(:(smart|smartest|fast|fastest|speed|cheap|cheapest|budget|reliable|balanced|intelligence|active|default))?$/i;
/** Nama model boleh dipakai untuk bahan pribadi? Rantai bernama buatan pemilik ("auto:meowdiscens") boleh; pilihan bebas gateway dan alias tidak. */
export function modelSah(nama, { alias = false } = {}) {
  if (typeof nama !== 'string' || !/^[A-Za-z0-9][\w.:/@+-]{0,99}$/.test(nama)) return false;
  if (/^(fusion|free-router)$/i.test(nama)) return false;
  return alias || !(BAWAAN_GATEWAY.test(nama) || /^claude-/i.test(nama));
}

export const setelanFile = () => path.join(stateDir(), 'ai.json');
let cache = { teks: null, nilai: null };
const objek = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** Setelan pemilik yang sah; isian yang tidak sah diabaikan (bawaan berlaku). Berkas kecil, dibaca tiap kali: perubahan langsung berlaku. */
export function setelan() {
  let teks = ''; try { teks = fs.readFileSync(setelanFile(), 'utf8'); } catch { /* belum ada */ }
  if (cache.teks !== teks) cache = { teks, nilai: uraiSetelan(teks) }; return cache.nilai;
}
/** Isi berkas setelan → setelan yang berlaku. Murni. */
export function uraiSetelan(teks) {
  let j = {}; try { j = objek(JSON.parse(teks)); } catch { /* belum ada atau rusak: bawaan */ }
  const alias = j.izinkan_alias === true; const n = { jalur: {}, model: {}, batas: { ...BATAS }, alias, terap: j.terap_prompt === true };
  for (const [k, v] of Object.entries(objek(j.jalur))) if ((k === 'semua' || TUGAS[k]) && JALUR_SAH.includes(v)) n.jalur[k] = v;
  for (const [k, v] of Object.entries(objek(j.model))) if ((k === 'semua' || TUGAS[k]) && Array.isArray(v)) { const a = v.filter((m) => modelSah(m, { alias })).slice(0, 4); if (a.length) n.model[k] = a; }
  for (const k of Object.keys(BATAS)) if (Number.isInteger(objek(j.batas)[k]) && j.batas[k] >= 0) n.batas[k] = j.batas[k];
  return n;
}
export const jalurTugas = (t) => setelan().jalur[t] || setelan().jalur.semua || 'sendiri';
export const modelTugas = (t) => setelan().model[t] || setelan().model.semua || TUGAS[t].model;
/** Berkas setelan dibuat sekali supaya pemilik bisa mengubah saklar dan batas tanpa kode. */
export function pastikanSetelan() {
  const f = setelanFile(); if (fs.existsSync(f)) return false;
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.writeFileSync(f, JSON.stringify({ catatan: 'AI Meowdiscens (RANCANGAN #123). Berlaku tanpa restart. jalur: sendiri | pintu | banding | mati, per tugas atau "semua". model: {"kuis": ["nama", "cadangan"]}. Nama claude-* dan auto hanya dipakai bila izinkan_alias true. terap_prompt: true = versi prompt yang lulus ujian langsung dipakai; false = hanya dicatat (bayangan).',
    jalur: { semua: 'sendiri' }, model: {}, izinkan_alias: false, terap_prompt: false, batas: { ...BATAS } }, null, 1), { mode: 0o600 });
  return true;
}
