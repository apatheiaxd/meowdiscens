// Alamat lama (sampai 30 Des 2026) dan yang baru. Di alamat lama simpanan peramban memakai nama lamanya, supaya kiriman
// yang belum sampai tetap ditemukan dan dikirim; sesudah kosong, halaman pindah sendiri ke alamat baru.
import type { Gudang } from './gudang';
import type { Penyinkron } from './penyinkron';

export const ALAMAT_LAMA = 'lama.example.org';
export const ALAMAT_BARU = 'https://meowdiscens.example.org/v1/web/';

const lama = (host: string): boolean => host === ALAMAT_LAMA;
export const diAlamatLama = (): boolean => typeof location !== 'undefined' && lama(location.hostname);

/** Nama simpanan peramban di alamat yang sedang dibuka. */
export const namaSimpanan = (host = typeof location === 'undefined' ? '' : location.hostname): { db: string; antrean: string; kunci: string } =>
  lama(host) ? { db: 'omnidiscent', antrean: 'omnidiscent-antrean', kunci: 'omni' } : { db: 'meowdiscens', antrean: 'meowdiscens-antrean', kunci: 'meow' };

/** Boleh pindah bila server terjangkau dan tidak ada tulisan yang hanya tersimpan di peramban ini, termasuk milik akun lain dan yang ditolak. */
export const bolehPindah = (g: Pick<Gudang, 'data' | 'gagalSimpan'>, p: Pick<Penyinkron, 'terhubung' | 'sedang'>, titipan: number): boolean =>
  p.terhubung && !p.sedang && !g.gagalSimpan && titipan === 0 && g.data.antrean.length === 0 && g.data.ditolak.length === 0;

/** Mengawasi di alamat lama; pindah satu kali begitu aman. */
export function pindahBilaKosong(g: Gudang, p: Penyinkron, titipan: () => Promise<number>, pindah: (ke: string) => void = (ke) => location.replace(ke)): void {
  let sudah = false;
  const cek = async (): Promise<void> => {
    if (sudah || !bolehPindah(g, p, 0)) return;
    const n = await titipan().catch(() => 1);
    if (sudah || !bolehPindah(g, p, n)) return;
    sudah = true;
    pindah(ALAMAT_BARU);
  };
  p.langgan(() => void cek());
}
