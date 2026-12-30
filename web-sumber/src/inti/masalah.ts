// Alasan melaporkan hasil AI (#102). Daftarnya satu untuk web, server, dan tinjauan malam (#73): dibaca langsung dari berkas server saat menyusun.
// @ts-expect-error modul JavaScript tanpa berkas tipe
import { ALASAN_HAPUS, MASALAH as DAFTAR } from '../../../src/app/masalah.js';
import type { JenisHasil } from './model';

const MASALAH = DAFTAR as Record<JenisHasil, Record<string, string>>;

/** Pilihan alasan untuk satu jenis hasil: [kode, tulisan tombol]. "lainnya" selalu terakhir. */
export function pilihanMasalah(jenis: JenisHasil): [kode: string, label: string][] {
  return Object.entries(MASALAH[jenis] ?? {}).sort(([a], [b]) => Number(a === 'lainnya') - Number(b === 'lainnya'));
}

/** Alasan menghapus topik dari Learning List (#135). */
export const pilihanHapus = (): [kode: string, label: string][] => Object.entries(ALASAN_HAPUS as Record<string, string>);
export const namaAlasanHapus = (kode?: string | null): string | null => (ALASAN_HAPUS as Record<string, string>)[kode ?? ''] ?? null;

export const JENIS_HASIL = Object.keys(MASALAH) as JenisHasil[];
export const NAMA_JENIS_HASIL: Record<JenisHasil, string> = {
  topik: 'Topik',
  soal: 'Soal',
  polished: 'Catatan rapi',
  hubungan: 'Hubungan',
  nilai: 'Nilai',
};
export const jenisHasilSah = (j: string): j is JenisHasil => (JENIS_HASIL as string[]).includes(j);
