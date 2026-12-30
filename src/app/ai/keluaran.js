// Keluaran terstruktur (#123): pemeriksa bentuk kecil tanpa pustaka, dan SATU perbaikan terarah: jawaban yang tidak sah dikirim balik beserta daftar
// kesalahannya (pola instructor-js). Skema: {t:'objek',isi} | {t:'daftar',butir,maks} | {t:'teks',maks,pilihan} | {t:'angka',min,maks,bulat} | {t:'ya'};
// `opsional` = boleh tidak ada, `nol` = boleh null. Butir daftar yang salah dibuang dan dilaporkan, tidak menggagalkan butir lain.
import { tanya, GalatAI } from './klien.js';

const HILANG = Symbol('hilang');
export function bentuk(v, s, jalur = 'jawaban', salah = []) {
  const gagal = (p) => { if (salah.length < 12) salah.push(`${jalur}: ${p}`); return { nilai: HILANG, salah }; };
  if (v === undefined || (v === null && !s.nol)) return s.opsional ? { nilai: undefined, salah } : gagal('wajib ada');
  if (v === null) return { nilai: null, salah };
  if (s.t === 'objek') {
    if (typeof v !== 'object' || Array.isArray(v)) return gagal('harus objek');
    const o = {}; let ok = true; for (const [k, x] of Object.entries(s.isi)) { const r = bentuk(v[k], x, `${jalur}.${k}`, salah); if (r.nilai === HILANG) ok = false; else if (r.nilai !== undefined) o[k] = r.nilai; }
    return { nilai: ok ? o : HILANG, salah };
  }
  if (s.t === 'daftar') { if (!Array.isArray(v)) return gagal('harus daftar'); return { nilai: v.slice(0, s.maks ?? 100).map((x, i) => bentuk(x, s.butir, `${jalur}[${i + 1}]`, salah).nilai).filter((x) => x !== HILANG && x !== undefined), salah }; }
  if (s.t === 'angka') { const n = typeof v === 'string' && /^\s*-?\d+([.,]\d+)?\s*$/.test(v) ? Number(v.replace(',', '.')) : v; if (typeof n !== 'number' || !Number.isFinite(n) || (s.bulat && !Number.isInteger(n)) || n < (s.min ?? -Infinity) || n > (s.maks ?? Infinity)) return gagal(`harus angka${s.bulat ? ' bulat' : ''} ${s.min ?? ''}–${s.maks ?? ''}`); return { nilai: n, salah }; }
  if (s.t === 'ya') { const b = typeof v === 'string' ? { true: true, ya: true, false: false, tidak: false }[v.trim().toLowerCase()] : v; return typeof b === 'boolean' ? { nilai: b, salah } : gagal('harus true atau false'); }
  const t = typeof v === 'number' ? String(v) : v; if (typeof t !== 'string') return gagal('harus teks');
  const r = t.trim().slice(0, s.maks ?? 4000); if (s.pilihan && !s.pilihan.includes(r)) return gagal(`harus salah satu: ${s.pilihan.join(', ')}`);
  return { nilai: r, salah };
}

export const pesanPerbaikan = (salah) => `Jawabanmu belum bisa dipakai:\n${salah.slice(0, 10).map((x) => `- ${x}`).join('\n')}`;
/** Percakapan lanjutan untuk perbaikan: jawaban lama ikut (dipotong) supaya model membetulkan, bukan mengulang dari nol. */
export const lanjutkan = (pesan, jawaban, perintah) => [...pesan, { role: 'assistant', content: String(jawaban).slice(0, 8000) }, { role: 'user', content: perintah }];

/** Tanya, periksa bentuk, perbaiki sekali. @returns {Promise<{nilai:object, salah:string[], model:string, minta:string, teks:string}>} */
export async function mintaJson(tugas, pesan, skema, ctx = {}) {
  let r = await tanya(tugas, pesan, ctx); let b = bentuk(r.json, skema);
  if (b.nilai === HILANG) {
    r = await tanya(tugas, lanjutkan(pesan, r.teks, `${pesanPerbaikan(b.salah)}\nTulis ulang SELURUH jawaban sebagai satu objek JSON dengan bentuk yang diminta.`), ctx); b = bentuk(r.json, skema);
    if (b.nilai === HILANG) throw new GalatAI('bentuk', { model: r.model, dicoba: true });
  }
  return { nilai: b.nilai, salah: b.salah, model: r.model, minta: r.minta, teks: r.teks };
}
