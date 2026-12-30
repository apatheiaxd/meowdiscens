// Daftar tugas AI untuk konsol: nyala atau mati, urutan model, batas harian, dan pemakaian hari ini. Murni, supaya konsol bisa memakainya
// untuk membaca berkasnya sendiri saat layanan ini mati.
import { BATAS, BANTU_BERSAKLAR, JALUR_SAH, NAMA_TUGAS, TUGAS, uraiSetelan } from './tugas.js';

export const NAMA_AI = Object.freeze({
  susun: 'Merapikan catatan', adiksimba: 'Learning List', 'periksa-adiksimba': 'Pemeriksa Learning List', kuis: 'Soal Kuis', esai: 'Soal Adiksimba', nilai: 'Menilai jawaban',
  manual: 'Input Manual', periksa: 'Pemeriksa hasil', tinjau: 'Tinjauan malam', bacaan: 'Memeriksa Bacaan', petunjuk: 'Asisten', debat: 'Debat',
});
export const NAMA_BATAS = Object.freeze({ perHari: 'Semua tugas biasa, per hari', perAkun: 'Satu pengguna, per hari', perAdiksimba: 'Learning List dan pemeriksanya, masing-masing per hari', perBacaan: 'Memeriksa Bacaan, per hari', perMenit: 'Semua tugas, per menit' });
export const MODEL_MAKS = 4; export const BATAS_MAKS = 5000;
export const bersaklar = (t) => NAMA_TUGAS.includes(t) || BANTU_BERSAKLAR.includes(t);
/** Model yang boleh dipilih untuk satu tugas: yang sudah diuji. Membaca gambar halaman hanya bisa memakai model yang bisa melihat. */
export const pilihanModel = (t, kini = []) => [...new Set([...kini, ...(t === 'bacaan' ? TUGAS.bacaan.model : Object.values(TUGAS).flatMap((x) => x.model))])].filter((m) => t === 'bacaan' || m !== 'qwen2.5-vl-72b');

/** @param {string} teks isi ai.json  @param {object} [pakai] isi ai-pakai.json milik hari ini */
export function susunAi(teks, pakai = {}) {
  const s = uraiSetelan(teks); const n = pakai.tugas || {}; const jalur = (t) => s.jalur[t] || s.jalur.semua || 'sendiri';
  const biasa = Object.entries(n).filter(([t]) => !TUGAS[t]?.jatah).reduce((a, [, x]) => a + x, 0); const terpakai = { perHari: biasa, perBacaan: n.bacaan || 0, perAdiksimba: Math.max(n.adiksimba || 0, n['periksa-adiksimba'] || 0) };
  return {
    n: pakai.n || 0, gagal: { ...(pakai.kelas || {}) },
    tugas: Object.keys(TUGAS).map((t) => { const model = [...(s.model[t] || s.model.semua || TUGAS[t].model)]; return { id: t, nama: NAMA_AI[t] || t, bersaklar: bersaklar(t), jalur: jalur(t), n: n[t] || 0, model, bawaan: !s.model[t] && !s.model.semua, pilihan: pilihanModel(t, model) }; }),
    batas: Object.keys(NAMA_BATAS).map((k) => ({ id: k, nama: NAMA_BATAS[k], nilai: s.batas[k], bawaan: BATAS[k], terpakai: terpakai[k] ?? null })),
  };
}
const objek = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}); const tolak = (pesan) => ({ ok: false, kode: 'isian', pesan });
/** Satu perubahan pada isi berkas setelan. Isian lain di berkas itu dibiarkan. Murni. @returns {{ok:true, isi:object, pesan:string}|{ok:false, kode:string, pesan:string}} */
export function ubahSetelan(teks, op, b = {}) {
  let j; try { j = objek(JSON.parse(teks || '{}')); } catch { return { ok: false, kode: 'rusak', pesan: 'Berkas setelannya rusak, jadi tidak diubah.' }; }
  const t = String(b.tugas || '');
  if (op === 'saklar') {
    const nyala = b.nyala === true; if (t !== 'semua' && !(Object.hasOwn(TUGAS, t) && bersaklar(t))) return tolak('Tugas itu tidak punya saklar.');
    if (t === 'semua') return { ok: true, isi: { ...j, jalur: { semua: nyala ? 'sendiri' : 'mati' } }, pesan: nyala ? 'Semua tugas AI menyala.' : 'Semua tugas AI mati.' };
    const jalur = Object.fromEntries(Object.entries(objek(j.jalur)).filter(([, v]) => JALUR_SAH.includes(v))); return { ok: true, isi: { ...j, jalur: { ...jalur, [t]: nyala ? 'sendiri' : 'mati' } }, pesan: `${NAMA_AI[t]} ${nyala ? 'menyala' : 'mati'}.` };
  }
  if (op === 'batas') {
    const k = String(b.batas || ''); const v = String(b.nilai ?? '').trim(); if (!Object.hasOwn(NAMA_BATAS, k)) return tolak('Batas itu tidak dikenal.');
    if (!/^\d{1,4}$/.test(v) || Number(v) > BATAS_MAKS || (k === 'perMenit' && Number(v) < 1)) return tolak(`Isi angka ${k === 'perMenit' ? 1 : 0} sampai ${BATAS_MAKS}.`);
    return { ok: true, isi: { ...j, batas: { ...objek(j.batas), [k]: Number(v) } }, pesan: `${NAMA_BATAS[k]}: ${Number(v)}.` };
  }
  if (op === 'model') {
    if (!Object.hasOwn(TUGAS, t)) return tolak('Tugas itu tidak dikenal.'); const s = uraiSetelan(teks); const kini = s.model[t] || s.model.semua || TUGAS[t].model; const boleh = pilihanModel(t, kini);
    const m = [...new Set((Array.isArray(b.model) ? b.model : []).map((x) => String(x || '')).filter(Boolean))]; if (m.length > MODEL_MAKS || m.some((x) => !boleh.includes(x))) return tolak('Model itu tidak ada di daftar.');
    const { [t]: _, ...lain } = objek(j.model); return { ok: true, isi: { ...j, model: m.length ? { ...lain, [t]: m } : lain }, pesan: m.length ? `${NAMA_AI[t]} memakai ${m.join(', lalu ')}.` : `${NAMA_AI[t]} kembali ke model bawaan.` };
  }
  return { ok: false, kode: 'tidak_dikenal', pesan: 'Perubahan itu tidak dikenal.' };
}
