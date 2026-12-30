// Tinjauan malam (#103, #73): AI Meowdiscens menilai hasil kerjanya sendiri dan, bila cukup alasan, mengusulkan versi prompt baru. Satu tugas per malam, bergilir:
// Learning List, soal, Polished. Penyusun prompt TIDAK PERNAH melihat isi catatan atau laporan: hanya prompt, jumlah per jenis masalah, dan hasil ujian.
// Asas dari GEPA dan OPRO (belajar dari sebab kegagalan, melihat versi sebelumnya); pencarian otomatis penuh ditolak: butuh ratusan contoh dan panggilan.
import path from 'node:path';
import { atomicWrite, readJson } from '../../bersama/fsx.js';
import { wibDay } from '../rules.js';
import { userDb } from '../sync.js';
import { MASALAH, ALASAN_HAPUS, HAPUS_MUTU } from '../masalah.js';
import { stateDir, catat, ringkasGalat } from './catat.js';
import { mintaJson } from './keluaran.js';
import { keadaan, bolehKerja, mutu, kosongkanMutu } from './gerbang.js';
import { setelan, jalurTugas } from './tugas.js';
import * as P from './prompt.js';
import * as K from './kerja.js';
import { normal, faktaKelas } from './pagar.js';
import { UJIAN } from './uji.js';

export const TINJAU = Object.freeze({ mulaiMenit: 150, akhirMenit: 360, laporanMin: 5, tolakMin: 40, tolakBagian: 0.3, panjangMaks: 1.5, panjangMin: 0.4, berurutan: 5, totalMs: 40 * 60_000 });
const GILIRAN = [['adiksimba'], ['kuis', 'esai'], ['susun']]; const NAMA = { adiksimba: 'Learning List', kuis: 'soal pilihan ganda', esai: 'soal uraian', susun: 'catatan Polished' };
const JENIS = { adiksimba: ['topik', 'soal'], kuis: ['soal'], esai: ['soal'], susun: ['polished', 'hubungan'] }; const FUNGSI = { adiksimba: K.adiksimba, kuis: K.kuis, esai: K.esai, susun: K.susun };
const berkas = () => path.join(stateDir(), 'ai-tinjau.json'); const T = (maks) => ({ t: 'teks', maks });

/** Laporan tanpa jenis masalah dikelompokkan dari alasannya; satu panggilan per akun dan jenis, pilihan tetap. Tanpa alasan, di luar pilihan, atau jawaban yang
 *  tidak terbaca = "lainnya": satu akun yang sulit tidak menghentikan tinjauan akun lain. */
export async function kelompokkan(uid, { habis } = {}) {
  const db = userDb(uid); const set = db.prepare('UPDATE laporan SET masalah = ? WHERE jenis = ? AND hasil_id = ? AND masalah IS NULL'); let n = 0;
  for (const l of db.prepare("SELECT jenis, hasil_id FROM laporan WHERE masalah IS NULL AND alasan IS NULL").all()) { set.run('lainnya', l.jenis, l.hasil_id); n++; }
  for (const jenis of Object.keys(MASALAH)) {
    const a = db.prepare('SELECT hasil_id, alasan FROM laporan WHERE masalah IS NULL AND jenis = ? AND dibatalkan IS NULL ORDER BY dibuat LIMIT 20').all(jenis); if (!a.length) continue; const pilihan = Object.entries(MASALAH[jenis]).map(([k, v]) => `${k} (${v})`).join(', ');
    let m = new Map();
    try {
      const r = await mintaJson('tinjau', K.pesanAwal(P.sistem('kelompok', { jenis, pilihan }), K.bungkus(a.map((x, i) => `${i + 1}. ${x.alasan}`).join('\n'))), { t: 'objek', isi: { laporan: { t: 'daftar', maks: 20, butir: { t: 'objek', isi: { no: { t: 'angka', min: 1, maks: 20, bulat: true }, masalah: T(60) } } } } }, { uid, habis, nomor: a.map((x) => x.hasil_id).join() });
      m = new Map(r.nilai.laporan.map((x) => [x.no, x.masalah.trim().split(/[\s(]/)[0]]));
    } catch (e) { if (e?.kelas !== 'bentuk') throw e; }
    a.forEach((x, i) => { const v = m.get(i + 1); set.run(Object.hasOwn(MASALAH[jenis], v) ? v : 'lainnya', jenis, x.hasil_id); n++; });
  }
  return n;
}

// Bukan kesalahan prompt pembuatnya: pemeriksa yang tidak memberi putusan, selera pengguna sendiri, dan pertanyaan Adiksimba yang memang sudah terjawab atau sudah ada.
const BUKAN_PROMPT = new Set(['periksa-kosong', 'seperti-dihapus', 'sudah-dijelaskan', 'kembar']);
/**
 * Hitungan untuk satu prompt: laporan yang belum ditinjau per masalah (semua akun) dan alasan penolakan penjaga sejak usulan terakhir. Hanya angka, dan hanya
 * hasil dari versi yang sedang berlaku: laporan atas soal lama tidak menghukum prompt yang tidak membuatnya. "Kunci salah" pada kuis dihitung terpisah
 * (`pemeriksa`): tiap kuis sudah lolos pemeriksa yang tidak melihat kuncinya, jadi yang lemah pemeriksanya, bukan prompt pembuatnya (#73).
 */
export function hitungan(tugas, uids) {
  const versi = P.versiPrompt(tugas); const masalah = {}, pilih = []; let laporan = 0, pemeriksa = 0;
  for (const uid of uids) for (const j of JENIS[tugas]) for (const l of userDb(uid).prepare('SELECT hasil_id, masalah FROM laporan WHERE jenis = ? AND prompt_versi = ? AND masalah IS NOT NULL AND ditinjau IS NULL AND dibatalkan IS NULL').all(j, versi)) {
    laporan++; pilih.push({ uid, jenis: j, id: l.hasil_id }); if (tugas === 'kuis' && l.masalah === 'kunci_salah') { pemeriksa++; continue; } const m = Object.hasOwn(MASALAH[j], l.masalah) ? l.masalah : 'lainnya'; masalah[m] = (masalah[m] || 0) + 1;
  }
  if (tugas === 'adiksimba') for (const uid of uids) for (const t of userDb(uid).prepare(`SELECT id, hapus_sebab AS s FROM topik WHERE hapus_versi = ? AND hapus_sebab IN (${HAPUS_MUTU.map(() => '?').join(', ')})`).all(versi, ...HAPUS_MUTU)) { laporan++; pilih.push({ uid, jenis: 'hapus', id: t.id }); masalah[t.s] = (masalah[t.s] || 0) + 1; }   // #135: usulan AI yang dihapus karena mutunya
  const q = mutu(versi); return { versi, masalah, laporan, pemeriksa, hasil: q.hasil, ditolak: q.ditolak, total: q.hasil + Object.values(q.ditolak).reduce((a, b) => a + b, 0), pilih };
}
/** Cukup alasan untuk mengubah prompt? ≥ 5 laporan sejenis, atau satu alasan penolakan ≥ 30% dari ≥ 40 hasil. "lainnya" tidak memberi arah, jadi tidak memicu. */
export function cukupAlasan(h) { return Object.entries(h.masalah).some(([k, n]) => k !== 'lainnya' && n >= TINJAU.laporanMin) || (h.total >= TINJAU.tolakMin && Object.entries(h.ditolak).some(([k, n]) => !BUKAN_PROMPT.has(k) && n / h.total >= TINJAU.tolakBagian)); }

const kataNormal = (s) => normal(s).trim().split(' ').filter(Boolean);
/** Versi baru sah? Hanya aturan umum: tanpa potongan catatan atau laporan akun mana pun, tanpa angka panjang, nama, atau alamat; isian wajib dan panjangnya terjaga. null = sah. */
export function periksaPrompt(tugas, teks, uids) {
  const dasar = P.isiPrompt(tugas, 1), t = String(teks || '').trim(); if (t.length > dasar.length * TINJAU.panjangMaks || t.length < dasar.length * TINJAU.panjangMin) return 'panjang';
  if (P.isianWajib(tugas).some((x) => !t.includes(`{{${x}}}`)) || [...t.matchAll(/\{\{(\w+)\}\}/g)].some((m) => !P.isianWajib(tugas).includes(m[1]))) return 'isian';
  if (/\d{4,}|https?:|@|<\/?bahan|cecilia/i.test(t)) return 'terlarang'; const kenal = normal(dasar); if ([...faktaKelas(t)].some(([f, k]) => k === 'nama' && !kenal.includes(` ${f} `))) return 'nama';
  const w = kataNormal(t); const potong = []; for (let i = 0; i + TINJAU.berurutan <= w.length; i++) { const p = ` ${w.slice(i, i + TINJAU.berurutan).join(' ')} `; if (!kenal.includes(p)) potong.push(p); }
  for (const uid of uids) { const db = userDb(uid); for (const q of ['SELECT teks AS t FROM raw', 'SELECT teks AS t FROM polished_node', "SELECT COALESCE(alasan, '') || ' ' || COALESCE(potret, '') AS t FROM laporan", 'SELECT hapus_alasan AS t FROM topik WHERE hapus_alasan IS NOT NULL']) for (const x of db.prepare(q).iterate()) { const n = normal(x.t); if (potong.some((p) => n.includes(p))) return 'memuat-catatan'; } }
  return null;
}
/** Jalankan ujian tetap untuk satu teks prompt. @returns {Promise<{lulus:number, total:number, wajibGagal:string[]}>} */
export async function ujian(tugas, teks, { habis } = {}) {
  const h = { lulus: 0, total: 0, wajibGagal: [] }; for (const [i, u] of UJIAN[tugas].entries()) { let ok = false; try { ok = !!u.lulus(await FUNGSI[tugas](u.masukan, { uid: null, habis, nomor: `ujian-${i}`, prompt: { [tugas]: teks }, ujian: true })); } catch (e) { if (e?.kelas !== 'bentuk') throw e; } h.total++; if (ok) h.lulus++; else if (u.wajib) h.wajibGagal.push(u.nama); }
  return h;
}

const SEBAB = { panjang: 'panjangnya di luar batas', isian: 'isian wajib hilang atau bertambah', terlarang: 'memuat angka panjang, alamat, atau nama asisten', nama: 'memuat nama', 'memuat-catatan': 'memuat potongan teks pengguna' };
const S_USUL = { t: 'objek', isi: { alasan: T(500), prompt: T(8000) } };
/** Susun, periksa, dan uji satu usulan. Yang lulus disimpan sebagai versi baru; dipakai hanya bila pemilik sudah menyalakan `terap`, selain itu bayangan. */
export async function usulkan(tugas, h, uids, now, { habis } = {}) {
  const aktif = P.versiAktif(tugas), teks = P.isiPrompt(tugas); const lalu = P.riwayat(tugas).filter((x) => x.ujian || x.sebab).slice(-3).map((x) => (x.sebab ? `- usulan ditolak pemeriksaan: ${SEBAB[x.sebab] || x.sebab}` : `- ${x.versi ? `versi ${x.versi}` : 'usulan ditolak ujian'}: lulus ${x.ujian.lulus} dari ${x.ujian.total}${x.ujian.wajibGagal?.length ? `; gagal pada: ${x.ujian.wajibGagal.join('; ')}` : ''}. ${x.alasan || ''}`));
  const baris = (o, nama) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `- ${nama(k)}: ${n}`); const sebut = (k) => JENIS[tugas].map((j) => MASALAH[j][k]).find(Boolean) || ALASAN_HAPUS[k] || k;
  const isi = [`TUGAS: ${NAMA[tugas]}`, `PROMPT YANG BERLAKU:\n${K.bungkus(teks)}`, `LAPORAN PENGGUNA (jumlah per masalah):\n${baris(h.masalah, sebut).join('\n') || '- belum ada'}`, `DITOLAK PENJAGA (jumlah per alasan, dari ${h.total} hasil):\n${baris(h.ditolak, (k) => k).join('\n') || '- tidak ada'}`, `VERSI SEBELUMNYA:\n${lalu.join('\n') || '- belum ada'}`].join('\n\n');
  const r = await mintaJson('tinjau', K.pesanAwal(P.sistem('tinjau', { isian: P.isianWajib(tugas).map((x) => `{{${x}}}`).join(', ') || 'tidak ada' }), isi), S_USUL, { habis, nomor: `${tugas}@${aktif}|${wibDay(now)}` }); const baru = r.nilai.prompt.trim(); const c = { waktu: new Date(now).toISOString(), tugas, dari: aktif, versi: null, alasan: r.nilai.alasan.slice(0, 300), dasar: { laporan: h.laporan, pemeriksa: h.pemeriksa, masalah: h.masalah, total: h.total, ditolak: h.ditolak }, model: r.model };
  if (normal(baru) === normal(teks)) return P.catatRiwayat(tugas, { ...c, keputusan: 'sama' }); const salah = periksaPrompt(tugas, baru, uids); if (salah) return P.catatRiwayat(tugas, { ...c, alasan: null, keputusan: 'ditolak-periksa', sebab: salah });   // alasannya tidak disimpan: bisa ikut memuat yang dilarang
  let acuan = P.riwayat(tugas).filter((x) => x.keputusan === 'acuan' && x.versi === aktif).at(-1)?.ujian; if (!acuan) { acuan = await ujian(tugas, teks, { habis }); P.catatRiwayat(tugas, { waktu: c.waktu, tugas, dari: aktif, versi: aktif, keputusan: 'acuan', ujian: acuan }); }
  const hasil = await ujian(tugas, baru, { habis }); if (hasil.wajibGagal.length || hasil.lulus < acuan.lulus) return P.catatRiwayat(tugas, { ...c, keputusan: 'ditolak-ujian', ujian: hasil });
  const n = P.simpanVersiPrompt(tugas, baru); const terap = setelan().terap; if (terap) P.pakaiVersi(tugas, n); return P.catatRiwayat(tugas, { ...c, versi: n, keputusan: terap ? 'diterapkan' : 'bayangan', ujian: hasil });
}

/** Terapkan satu usulan yang sudah lulus ujian dan menunggu (dibuat saat mode bayangan), begitu pemilik menyalakan `terap_prompt`. Satu per malam. */
function terapkanMenunggu(now) {
  for (const tugas of Object.keys(NAMA)) { const x = P.versiMenunggu(tugas); if (!x || !P.pakaiVersi(tugas, x.versi)) continue; P.catatRiwayat(tugas, { waktu: new Date(now).toISOString(), tugas, dari: x.dari, versi: x.versi, keputusan: 'diterapkan', alasan: x.alasan, ujian: x.ujian }); return { tugas, versi: `${tugas}@${x.dari}`, keputusan: 'diterapkan', baru: x.versi }; }
  return null;
}
/** Sekali per malam (02.30–06.00 WIB), hanya saat gateway siap; paling banyak satu perubahan prompt per malam. @returns {Promise<object|null>} catatan tinjauan, atau null bila belum waktunya */
export async function tinjauMalam({ uids, now = Date.now(), paksa = false }) {
  const m = Math.floor(((now + 7 * 3600_000) % 86400_000) / 60_000); const s = readJson(berkas(), {}); if (!paksa && (m < TINJAU.mulaiMenit || m >= TINJAU.akhirMenit || s.hari === wibDay(now))) return null; if (keadaan() !== 'siap' || !bolehKerja()) return null;
  const giliran = s.giliran || 0; const simpan = (n = giliran + 1) => atomicWrite(berkas(), JSON.stringify({ hari: wibDay(now), giliran: n })); const tutup = (o) => { catat('ai.tinjau', o); return o; };
  const habis = Date.now() + TINJAU.totalMs;                                                        // tinjauan menahan pekerja lain, jadi dibatasi; sisanya dilanjutkan putaran berikutnya
  try {
    let kelompok = 0; for (const uid of uids) kelompok += await kelompokkan(uid, { habis });
    if (setelan().terap) { const x = terapkanMenunggu(now); if (x) { simpan(giliran); return tutup({ ...x, kelompok }); } }
    const calon = GILIRAN[giliran % GILIRAN.length].filter((t) => jalurTugas(t) === 'sendiri').map((tugas) => ({ tugas, h: hitungan(tugas, uids) })).sort((a, b) => Number(cukupAlasan(b.h)) - Number(cukupAlasan(a.h)) || b.h.laporan - a.h.laporan)[0]; if (!calon) { simpan(); return tutup({ keputusan: 'tidak-ada-tugas', kelompok }); }
    const { tugas, h } = calon; const ringkas = { tugas, versi: h.versi, laporan: h.laporan, pemeriksa: h.pemeriksa, masalah: h.masalah, hasil: h.hasil, ditolak: h.ditolak, kelompok };
    if (!cukupAlasan(h) || P.versiMenunggu(tugas)) { simpan(); return tutup({ ...ringkas, keputusan: cukupAlasan(h) ? 'menunggu-pemilik' : 'dicatat' }); }   // satu usulan lulus sudah menunggu: menyusun lagi dari bukti yang sama hanya memakai jatah
    const c = await usulkan(tugas, h, uids, now, { habis }); for (const x of h.pilih) { if (x.jenis === 'hapus') userDb(x.uid).prepare('UPDATE topik SET hapus_versi = NULL WHERE id = ?').run(x.id); else userDb(x.uid).prepare('UPDATE laporan SET ditinjau = ? WHERE jenis = ? AND hasil_id = ?').run(now, x.jenis, x.id); } kosongkanMutu(h.versi);
    simpan(); return tutup({ ...ringkas, keputusan: c.keputusan, baru: c.versi, sebab: c.sebab, ujian: c.ujian ? { lulus: c.ujian.lulus, total: c.ujian.total } : undefined });
  } catch (e) {
    catat('ai.tinjau', { keputusan: 'terhenti', kelas: e?.kelas || 'program', err: e?.kelas ? undefined : ringkasGalat(e) }); if (!e?.kelas || e.kelas === 'bentuk') simpan(); return null;   // gangguan gateway: dilanjutkan malam itu juga (permintaan yang sudah dijawab diputar ulang gateway); salah bentuk atau salah program: besok
  }
}
