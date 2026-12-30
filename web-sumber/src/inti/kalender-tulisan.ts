// Kalender tulisan ala GitHub: satu kotak per hari, satu kolom per minggu, dua belas bulan terakhir.
// Susunan kolom dan aturan nama bulannya mengikuti react-activity-calendar (MIT, Jonathan Gruber), ditulis ulang tanpa date-fns.

const SEHARI = 86_400_000;
const MINGGU = 53;
export const geserHari = (hari: string, n: number) => new Date(Date.parse(`${hari}T00:00:00Z`) + n * SEHARI).toISOString().slice(0, 10);
/** Tanggal WIB, sama dengan jam yang tertulis di seluruh aplikasi. */
export const hariWib = (waktu: string | number) => new Date(new Date(waktu).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export interface KotakHari<T> {
  hari: string;
  karakter: number;
  /** 0 = kosong, 1 sampai 4 = seperempat paling sedikit sampai paling banyak. */
  tingkat: number;
  isi: T[];
}
export interface KalenderTulisan<T> {
  /** Kolom dari kiri; baris 0 = Minggu. Kolom terakhir berhenti di hari ini. */
  minggu: KotakHari<T>[][];
  /** Bulan (0 = Januari) dan kolom tempat namanya ditulis. */
  bulan: { kolom: number; bulan: number }[];
  /** Hanya hari yang ada tulisannya. */
  terisi: KotakHari<T>[];
}

export function susunKalender<T extends { dibuat: string; karakter: number }>(entri: readonly T[], kini: number): KalenderTulisan<T> {
  const akhir = hariWib(kini);
  const awal = geserHari(akhir, -new Date(`${akhir}T00:00:00Z`).getUTCDay() - (MINGGU - 1) * 7);
  const per = new Map<string, T[]>();
  for (const e of entri) {
    const h = hariWib(e.dibuat);
    if (h >= awal && h <= akhir) per.set(h, [...(per.get(h) ?? []), e]);
  }
  const jumlah = new Map([...per].map(([h, isi]) => [h, isi.reduce((n, e) => n + e.karakter, 0)]));
  const urut = [...jumlah.values()].filter((n) => n > 0).sort((a, b) => a - b);
  // Dibagi menurut urutan, bukan menurut yang terbesar: satu hari yang sangat panjang tidak membuat hari lain tampak kosong.
  const tingkat = (n: number) => (n > 0 ? Math.ceil((4 * urut.filter((x) => x <= n).length) / urut.length) : 0);
  const minggu = Array.from({ length: MINGGU }, (_, k) =>
    Array.from({ length: 7 }, (_, b) => geserHari(awal, k * 7 + b))
      .filter((h) => h <= akhir)
      .map((hari) => ({ hari, karakter: jumlah.get(hari) ?? 0, tingkat: tingkat(jumlah.get(hari) ?? 0), isi: per.get(hari) ?? [] })),
  );
  const ganti = minggu.map((m, kolom) => ({ kolom, bulan: Number(m[0]!.hari.slice(5, 7)) - 1 })).filter((x, i, a) => i === 0 || a[i - 1]!.bulan !== x.bulan);
  // Nama bulan yang kolomnya kurang dari tiga tidak ditulis, supaya tidak bertumpuk atau terpotong.
  const bulan = ganti.filter((x, i) => (ganti[i + 1]?.kolom ?? MINGGU) - x.kolom >= 3);
  return { minggu, bulan, terisi: minggu.flat().filter((x) => x.isi.length > 0) };
}
