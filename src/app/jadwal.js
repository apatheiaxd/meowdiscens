// Jeda tiap pekerjaan latar dan kapan terakhir berjalan, supaya halaman Pantauan menyebut jadwal yang sama dengan yang benar-benar dipakai. Hanya di memori: layanan yang baru menyala belum punya "terakhir".
export const JEDA = Object.freeze({ putaran: 10 * 60_000, susun: 60_000, ulang: 30 * 60_000 });
/** Yang pertama jalan lebih cepat daripada jedanya, dihitung dari saat layanan menyala. */
export const PERTAMA = Object.freeze({ putaran: 60_000, ulang: 30_000 });
const terakhir = new Map(); let nyala = null;
export const tandaiNyala = (now = Date.now()) => { nyala = now; };
export const mulaiKerja = (id, now = Date.now()) => { nyala ??= now; terakhir.set(id, now); };
/** Sejak kapan pekerjaan latar berjalan; null sebelum yang pertama. */
export const sejakNyala = () => nyala;
/** `berikut` mengikuti detak pengaturnya, yang dihitung dari saat menyala, bukan dari putaran terakhir. @returns {{terakhir:number|null, berikut:number|null}} */
export const jadwalKerja = (id, now = Date.now()) => {
  const t = terakhir.get(id) ?? null; if (nyala === null) return { terakhir: t, berikut: null };
  if (t === null && PERTAMA[id] && now < nyala + PERTAMA[id]) return { terakhir: t, berikut: nyala + PERTAMA[id] };
  return { terakhir: t, berikut: nyala + (Math.floor(Math.max(0, now - nyala) / JEDA[id]) + 1) * JEDA[id] };
};
