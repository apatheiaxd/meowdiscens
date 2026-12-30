// Bahan untuk model (#123): label pendek (K1, E1, L1) menggantikan id asli, supaya model tidak membuat soal tentang nomor catatan (#80) atau salah
// menyalin UUID (-87); dan penanda dari sidik ISI, supaya teks pengguna tidak bisa menutup penandanya sendiri lalu terbaca sebagai perintah (A11).
import crypto from 'node:crypto';

export const rapi = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
/** Penanda yang pasti tidak ada di dalam teksnya. Turunan isi, bukan acak: pekerjaan yang diulang menghasilkan permintaan yang sama persis. */
export function penanda(teks) {
  const h = crypto.createHash('sha256').update(teks, 'utf8').digest('hex');
  for (let i = 0; i + 12 <= h.length; i += 4) { const p = `bahan-${h.slice(i, i + 12)}`; if (!teks.includes(p)) return p; }
  return `bahan-${h}`;
}
export const bungkus = (teks) => { const p = penanda(teks); return `<${p}>\n${teks}\n</${p}>`; };

/** Daftar catatan berlabel. keId menerima label dengan atau tanpa kurung dan huruf kecil; label asing = null. */
export function berlabel(daftar, { awalan = 'K', maksButir = 12, maksChars = 1500 } = {}) {
  const butir = (Array.isArray(daftar) ? daftar : []).map((k) => ({ id: String(k?.id ?? '').slice(0, 80), judul: rapi(k?.judul).slice(0, 120), teks: rapi(k?.teks).slice(0, maksChars) })).filter((k) => k.id && k.teks).slice(0, maksButir)
    .map((k, i) => ({ ...k, label: `${awalan}${i + 1}` }));
  const map = new Map(butir.map((k) => [k.label, k.id])); const asli = new Set(butir.map((k) => k.id));
  const keId = (x) => { const s = String(x ?? '').trim().replace(/^[[(<\s]+|[\])>\s]+$/g, ''); return map.get(s.toUpperCase().replace(/\s+/g, '')) || (asli.has(s) ? s : null); };
  return { butir, teks: butir.map((k) => `[${k.label}]${k.judul ? ` ${k.judul}` : ''}\n${k.teks}`).join('\n\n'), keId, isi: new Map(butir.map((k) => [k.id, k.teks])), label: butir.map((k) => k.label) };
}

/** Pecah teks panjang di batas paragraf, lalu kalimat, lalu spasi. Tidak ada karakter isi yang hilang selain spasi di sambungan. */
export function pecah(teks, maks) {
  const t = rapi(teks); if (t.length <= maks) return t ? [t] : []; const out = []; let sisa = t;
  while (sisa.length > maks) {
    const j = sisa.slice(0, maks); let i = j.lastIndexOf('\n\n'); if (i < maks * 0.4) i = Math.max(j.lastIndexOf('. '), j.lastIndexOf('? '), j.lastIndexOf('! '), j.lastIndexOf('\n')); if (i < maks * 0.4) i = j.lastIndexOf(' ');
    i = i < maks * 0.2 ? maks : i + 1; out.push(sisa.slice(0, i).trim()); sisa = sisa.slice(i).trim();
  }
  if (sisa) out.push(sisa); return out.filter(Boolean);
}
