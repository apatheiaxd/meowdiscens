import { GalatApi, type KlienApi } from './api';
import { bukaPdf, type Pdf } from './pdf';

// Halaman Bacaan: daftar berkas, kirim sepotong-sepotong, dan menyiapkan halaman awal untuk dibaca AI.

export type KeadaanBacaan = 'ubah' | 'lihat' | 'periksa' | 'selesai' | 'gagal';
export interface Berkas {
  id: string;
  nama: string;
  asal: string;
  jenis: string;
  ukuran: number;
  keadaan: KeadaanBacaan;
  sebab: string | null;
  halaman: number | null;
  /** Kapan selesai dibaca; null = belum. */
  dibaca: string | null;
  arsip: boolean;
  /** Halaman terakhir dibuka; 0 = belum pernah dibuka. */
  hal: number;
  kembar: string | null;
}
/** Lama satu kali membuka, selalu jumlah sejauh ini. */
export interface LamaBaca {
  sesi: string;
  detik: number;
}
export interface DaftarBacaan {
  berkas: Berkas[];
  jumlah: number;
  menunggu: number;
}
/** Urut seperti tampilnya. Yang sudah pernah dibuka tetap "sedang dibaca" walau masih diperiksa. */
export const GOLONGAN_BACAAN = ['sedang', 'diperiksa', 'belum', 'terbaca'] as const;
export type GolonganBacaan = (typeof GOLONGAN_BACAAN)[number];
export const SARING_BACAAN = ['semua', ...GOLONGAN_BACAAN, 'arsip'] as const;
export type SaringBacaan = (typeof SARING_BACAAN)[number];

const KEADAAN = new Set<string>(['ubah', 'lihat', 'periksa', 'selesai', 'gagal']);
const teks = (v: unknown): string => (typeof v === 'string' ? v : '');
const teksAtauNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const angka = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const objek = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function berkasDariJson(v: unknown): Berkas | null {
  const o = objek(v);
  const k = teks(o['keadaan']);
  if (teks(o['id']) === '' || !KEADAAN.has(k)) return null;
  return {
    id: teks(o['id']),
    nama: teks(o['nama']),
    asal: teks(o['asal']),
    jenis: teks(o['jenis']),
    ukuran: angka(o['ukuran']),
    keadaan: k as KeadaanBacaan,
    sebab: teksAtauNull(o['sebab']),
    halaman: angka(o['halaman']) || null,
    dibaca: teksAtauNull(o['dibaca']),
    arsip: teksAtauNull(o['arsip']) !== null,
    hal: Math.max(0, angka(o['hal'])),
    kembar: teksAtauNull(o['kembar']),
  };
}
export const menunggu = (b: Berkas) => b.keadaan === 'ubah' || b.keadaan === 'lihat' || b.keadaan === 'periksa';
/** Bisa dibuka: sudah berupa PDF dan tidak rusak. */
export const bisaDibaca = (b: Berkas) => b.keadaan !== 'ubah' && b.sebab !== 'rusak' && b.sebab !== 'sandi';
export const golonganBacaan = (b: Berkas): GolonganBacaan => (b.dibaca ? 'terbaca' : b.hal > 0 ? 'sedang' : menunggu(b) ? 'diperiksa' : 'belum');
/** Tiap angka di halaman sama dengan isi saringannya. Yang diarsipkan hanya ada di Arsip. */
export function saringBacaan(semua: Berkas[], s: SaringBacaan): Berkas[] {
  if (s === 'arsip') return semua.filter((b) => b.arsip);
  const isi = semua.filter((b) => !b.arsip);
  return s === 'semua' ? isi : isi.filter((b) => golonganBacaan(b) === s);
}

const datar = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Semua kata harus ada di nama barunya (judul, penulis, tahun) atau nama aslinya. */
export function cariBacaan(isi: Berkas[], q: string): Berkas[] {
  const kata = datar(q).replace(/\.pdf$/, '').split(/\s+/).filter(Boolean);
  return kata.length === 0 ? isi : isi.filter((b) => kata.every((k) => datar(`${b.nama} ${b.asal}`).includes(k)));
}

export const URUT_BACAAN = ['persen', 'terbaru', 'nama', 'pendek'] as const;
export type UrutBacaan = (typeof URUT_BACAAN)[number];
const bagian = (b: Berkas) => (b.halaman ? Math.min(1, b.hal / b.halaman) : 0);
/** Bagian yang sudah dilewati, dalam persen; belum dibuka atau jumlah halamannya belum diketahui = 0. */
export const persenBaca = (b: Berkas) => (bagian(b) > 0 ? Math.max(1, Math.floor(bagian(b) * 100)) : 0);
/** Yang sama nilainya tetap menurut urutan server: yang terbaru ditambahkan lebih dulu. */
export function urutkanBacaan(isi: Berkas[], u: UrutBacaan): Berkas[] {
  if (u === 'persen') {
    const tahap = (b: Berkas) => ['periksa', 'lihat', 'ubah'].indexOf(b.keadaan); // yang paling dekat selesai diperiksa lebih dulu
    const g = (b: Berkas) => GOLONGAN_BACAAN.indexOf(golonganBacaan(b));
    return [...isi].sort((a, b) => g(a) - g(b) || (a.dibaca && b.dibaca ? Date.parse(a.dibaca) - Date.parse(b.dibaca) || 0 : golonganBacaan(a) === 'diperiksa' ? tahap(a) - tahap(b) : bagian(b) - bagian(a))); // yang baru selesai jatuh ke paling bawah
  }
  if (u === 'nama') return [...isi].sort((a, b) => a.nama.localeCompare(b.nama, 'id', { numeric: true, sensitivity: 'base' }));
  if (u === 'pendek') return [...isi].sort((a, b) => (a.halaman ?? Number.MAX_SAFE_INTEGER) - (b.halaman ?? Number.MAX_SAFE_INTEGER));
  return isi;
}

export async function ambilBacaan(api: KlienApi, token: string): Promise<DaftarBacaan> {
  const j = await api.json('GET', '/bacaan', token);
  const h = objek(j['hitung']);
  const berkas = (Array.isArray(j['berkas']) ? j['berkas'] : []).map(berkasDariJson).filter((b): b is Berkas => b !== null);
  return { berkas, jumlah: angka(h['jumlah']), menunggu: angka(h['menunggu']) };
}
export const ubahBacaan = (api: KlienApi, token: string, id: string, isi: { dibaca?: boolean; arsip?: boolean; hal?: number; baca?: LamaBaca }) => api.json('POST', `/bacaan/${id}`, token, { badan: isi, tahan: isi.hal !== undefined || isi.baca !== undefined });
export const hapusBacaan = (api: KlienApi, token: string, id: string) => api.json('DELETE', `/bacaan/${id}`, token);
export const bukaBacaan = (token: string, id: string): Promise<Pdf> => bukaPdf(`/v1/bacaan/${id}/berkas`, token);

/** Satu baris diganti atau ditambahkan di atas, tanpa menarik seluruh daftar lagi. */
export function pasangBerkas(d: DaftarBacaan, b: Berkas): DaftarBacaan {
  const berkas = d.berkas.some((x) => x.id === b.id) ? d.berkas.map((x) => (x.id === b.id ? { ...b, kembar: x.kembar } : x)) : [b, ...d.berkas];
  return { ...d, berkas, jumlah: berkas.length, menunggu: berkas.filter(menunggu).length };
}

const POTONG = 1024 * 1024;
const ULANG = 4;
const heks = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const tidur = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Mengirim satu berkas sepotong-sepotong dan mengembalikan jawaban terakhir. Sidiknya diperiksa dulu, jadi berkas yang sudah ada ditolak sebelum dikirim. `maju` 0 sampai 1. */
export async function kirimPotong(api: KlienApi, token: string, jalur: '/bacaan' | '/audio', f: File, maju: (bagian: number) => void, jeda: (ms: number) => Promise<void> = tidur): Promise<Record<string, unknown>> {
  const sha = heks(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()));
  const m = await api.json('POST', jalur, token, { badan: { nama: f.name, ukuran: f.size, sha } });
  const id = teks(m['id']);
  let sampai = angka(m['diterima']);
  let jadi: Record<string, unknown> = {};
  for (let gagal = 0; sampai < f.size; ) {
    maju(sampai / f.size);
    try {
      jadi = await api.json('PUT', `${jalur}/${id}/isi`, token, { query: { dari: String(sampai) }, biner: f.slice(sampai, sampai + POTONG), batasMs: 60000 });
      sampai = angka(jadi['diterima']);
      gagal = 0;
    } catch (e) {
      if (!(e instanceof GalatApi)) throw e;
      if (e.kode === 'urutan_salah' && typeof e.rinci['diterima'] === 'number' && gagal++ < ULANG) {
        sampai = e.rinci['diterima']; // potongan sebelumnya sampai, hanya jawabannya yang hilang
        continue;
      }
      if (!(e.tidakTerhubung || e.galatServer) || gagal++ >= ULANG) throw e;
      await jeda(1000 * 2 ** gagal);
    }
  }
  maju(1);
  return jadi;
}
export const kirimBacaan = async (api: KlienApi, token: string, f: File, maju: (bagian: number) => void, jeda?: (ms: number) => Promise<void>): Promise<Berkas | null> => berkasDariJson((await kirimPotong(api, token, '/bacaan', f, maju, jeda))['berkas']);

const HALAMAN_AWAL = 4;
const HURUF_GAMBAR = 690000;
function jpeg(k: HTMLCanvasElement): string {
  for (const mutu of [0.72, 0.5, 0.3]) {
    const s = k.toDataURL('image/jpeg', mutu);
    if (s.length <= HURUF_GAMBAR) return s;
  }
  return k.toDataURL('image/jpeg', 0.12);
}
/** Menghitung halaman dari berkasnya, menggambar halaman awal, dan mengirimnya untuk diperiksa AI. */
export async function siapkanBacaan(api: KlienApi, token: string, id: string): Promise<Berkas | null> {
  const kirim = async (badan: unknown) => berkasDariJson((await api.json('POST', `/bacaan/${id}/halaman`, token, { badan, batasMs: 60000 }))['berkas']);
  let pdf: Pdf;
  try {
    pdf = await bukaBacaan(token, id);
  } catch (e) {
    const nama = e instanceof Error ? e.name : '';
    if (nama === 'PasswordException') return kirim({ galat: 'sandi' });
    if (nama === 'InvalidPDFException') return kirim({ galat: 'rusak' });
    throw e;
  }
  try {
    const gambar: string[] = [];
    let isi = '';
    const kanvas = document.createElement('canvas');
    for (let n = 1; n <= Math.min(HALAMAN_AWAL, pdf.halaman); n++) {
      const tulisan = await pdf.teks(n);
      const lebar = (await pdf.bentuk(n)) < 1 || tulisan.trim() === '' ? 1400 : 900; // hasil pindaian: hurufnya hanya ada di gambar, jadi gambarnya lebih tajam
      await pdf.gambar(n, kanvas, lebar, true).selesai;
      gambar.push(jpeg(kanvas));
      isi += ` ${tulisan}`;
    }
    return await kirim({ halaman: pdf.halaman, gambar, teks: isi.slice(0, 20000) });
  } finally {
    pdf.tutup();
  }
}
