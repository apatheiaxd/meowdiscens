// Pilihan tampilan peta. Bentuknya satu: bola neuron, jadi gaya siap pakai
// Galaxy View (galaksi, spiral, nebula, bintang) tidak ditawarkan. Paletnya dari colorThemes.ts Galaxy View, namanya diterjemahkan.
import { COLOR_THEMES } from './galaxy/render/colorThemes';

export type CaraWarna = 'bidang' | 'jenis' | 'hubungan' | 'terbaru' | 'kuis';
export interface PilihanPeta {
  /** 2 = sejak bola neuron, 4 = sejak titiknya tanpa nama, 5 = sejak nama titik punya tombol sendiri. Simpanan yang lebih lama dari 2 hanya diambil pilihan warnanya, bukan ukuran galaksinya. */
  versi: 5;
  dimensi: 2 | 3;
  warna: CaraWarna;
  palet: string;
  kualitas: 'otomatis' | 'tinggi' | 'hemat';
  putar: boolean;
  tag: boolean;
  /** Tag node: nama tiap titik. Mati = tanpa nama sama sekali, juga titik yang ditekan. */
  simpul: boolean;
  yatim: boolean;
  cahaya: number;
  titik: number;
  garis: number;
  banyak: number;
  lengkung: number;
  jarak: number;
  tolak: number;
  rongga: number;
  /** Banyaknya nama titik saat `simpul` menyala; 1 = jatah asli Galaxy View. */
  nama: number;
  latar: 'saraf' | 'bintang' | 'polos';
  terangLatar: number;
}

export const LATAR: [PilihanPeta['latar'], string][] = [
  ['saraf', 'Jaringan saraf'],
  ['bintang', 'Bintang'],
  ['polos', 'Polos'],
];

export const PALET: [string, string][] = [
  ['asli', 'Satu warna tiap bidang'],
  ['hubble', 'Toska'],
  ['tiktok', 'Neon'],
  ['sunset', 'Senja'],
  ['cyber', 'Siber'],
  ['matrix', 'Hijau'],
  ['aurora', 'Aurora'],
];
/** Batas tiap penggeser: [terkecil, terbesar, langkah, nama]. */
export const GESER: Record<string, [number, number, number, string]> = {
  titik: [0.4, 2.5, 0.05, 'Ukuran titik'],
  garis: [0, 0.8, 0.01, 'Terang garis'],
  banyak: [0.05, 1, 0.05, 'Banyak garis'],
  lengkung: [0, 1, 0.05, 'Lengkung garis'],
  nama: [0.1, 2, 0.1, 'Banyak tag node'],
  jarak: [20, 160, 5, 'Panjang garis'],
  tolak: [40, 400, 10, 'Renggang'],
  rongga: [0, 0.95, 0.05, 'Rongga'],
  cahaya: [0, 1.5, 0.05, 'Cahaya'],
  terangLatar: [0, 1.5, 0.05, 'Terang latar'],
};

export const warnaPalet = (id: string): string[] | null => COLOR_THEMES.find((t) => t.id === id)?.colors ?? null;

export const AWAL: PilihanPeta = {
  versi: 5, dimensi: 3, warna: 'bidang', palet: 'asli', kualitas: 'otomatis', putar: true, tag: true, simpul: false, yatim: true,
  cahaya: 0.35, titik: 1, garis: 0.3, banyak: 1, lengkung: 0.6, jarak: 60, tolak: 170, rongga: 0.25, nama: 1, latar: 'saraf', terangLatar: 1,
};

/** Isi simpanan peramban tidak dipercaya: yang tidak sah kembali ke bawaan. */
export function rapikan(x: unknown): PilihanPeta {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const h = { ...AWAL } as unknown as Record<string, unknown>;
  if ([2, 3, 4, AWAL.versi].includes(o.versi as number)) for (const [k, [a, b]] of Object.entries(GESER)) {
    const v = o[k];
    if (k === 'nama' && (o.versi === 2 || o.versi === 3 || v === 0)) continue;             // nama di versi 2 dan 3 tidak dipakai lagi; 0 di versi 4 berarti mati
    if (typeof v === 'number' && Number.isFinite(v)) h[k] = Math.min(b, Math.max(a, v));
  }
  if (o.versi === 4) h.simpul = typeof o.nama === 'number' && o.nama > 0;                 // dulu nyala matinya lewat penggeser
  for (const k of ['putar', 'tag', 'simpul', 'yatim']) if (typeof o[k] === 'boolean') h[k] = o[k];
  if (LATAR.some(([l]) => l === o.latar)) h.latar = o.latar;
  if (PALET.some(([p]) => p === o.palet)) h.palet = o.palet;
  if (o.dimensi === 2 || o.dimensi === 3) h.dimensi = o.dimensi;
  if (['bidang', 'jenis', 'hubungan', 'terbaru', 'kuis'].includes(o.warna as string)) h.warna = o.warna;
  if (['otomatis', 'tinggi', 'hemat'].includes(o.kualitas as string)) h.kualitas = o.kualitas;
  return h as unknown as PilihanPeta;
}
