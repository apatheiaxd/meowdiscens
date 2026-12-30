import type { KlienApi } from './api';

// Reset per bagian di Pengaturan: apa yang akan hilang, menjalankannya, dan membatalkannya sampai tujuh hari.

export interface Hilang {
  nama: string;
  n: number;
  byte: number | null;
}
export interface BagianReset {
  id: string;
  nama: string;
  hilang: Hilang[];
  kosong: boolean;
  /** Yang terjadi sesudahnya: apa yang dibuat lagi oleh AI dan apa yang tetap ada. */
  lagi: string;
  /** Kata yang harus diketik dulu; null = cukup menekan tombolnya. */
  kata: string | null;
}
/** Berkas yang hanya ikut Reset akun bila dicentang. */
export interface BerkasReset {
  id: string;
  nama: string;
  n: number;
  byte: number;
}
export interface BatalReset {
  id: string;
  nama: string;
  waktu: string;
  sampai: string;
  hilang: Hilang[];
}
export interface KeadaanReset {
  hari: number;
  bagian: BagianReset[];
  berkas: BerkasReset[];
  batal: BatalReset[];
}

const teks = (v: unknown): string => (typeof v === 'string' ? v : '');
const angka = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const daftar = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : []);
const hilang = (v: unknown): Hilang[] => daftar(v).map((x) => ({ nama: teks(x['nama']), n: angka(x['n']), byte: typeof x['byte'] === 'number' ? x['byte'] : null }));

export function resetDariJson(j: Record<string, unknown>): KeadaanReset {
  return {
    hari: angka(j['hari']) || 7,
    bagian: daftar(j['bagian']).map((x) => ({ id: teks(x['id']), nama: teks(x['nama']), hilang: hilang(x['hilang']), kosong: x['kosong'] === true, lagi: teks(x['lagi']), kata: teks(x['kata']) || null })),
    berkas: daftar(j['berkas']).map((x) => ({ id: teks(x['id']), nama: teks(x['nama']), n: angka(x['n']), byte: angka(x['byte']) })),
    batal: daftar(j['batal']).map((x) => ({ id: teks(x['id']), nama: teks(x['nama']), waktu: teks(x['waktu']), sampai: teks(x['sampai']), hilang: hilang(x['hilang']) })),
  };
}
export const muatReset = async (api: KlienApi, token: string): Promise<KeadaanReset> => resetDariJson(await api.json('GET', '/reset', token));
/** `ikut` = id berkas yang dicentang; hanya dipakai Reset akun. */
export const jalankanReset = (api: KlienApi, token: string, bagian: string, kata: string, ikut: readonly string[]) =>
  api.json('POST', '/reset', token, { badan: { bagian, kata, ...Object.fromEntries(ikut.map((x) => [x, true])) }, batasMs: 60_000 });
export const batalkanReset = (api: KlienApi, token: string, id: string) => api.json('POST', '/reset/batal', token, { badan: { id }, batasMs: 60_000 });
export const kataCocok = (diketik: string, kata: string | null): boolean => kata === null || diketik.trim().toLowerCase() === kata;
/** 1610612736 → "1,5 GB"; satuannya sama dengan batas di server (1 GB = 1.024 MB). */
export function ukuranTeks(byte: number): string {
  const satuan = ['B', 'KB', 'MB', 'GB'];
  let x = Math.max(0, byte);
  let i = 0;
  while (x >= 1024 && i < satuan.length - 1) {
    x /= 1024;
    i++;
  }
  return `${x.toLocaleString('id-ID', { maximumFractionDigits: i > 1 && x < 100 ? 1 : 0 })} ${satuan[i]}`;
}
