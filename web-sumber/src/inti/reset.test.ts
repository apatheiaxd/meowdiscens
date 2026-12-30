import { describe, expect, it } from 'vitest';
import type { KlienApi } from './api';
import { jalankanReset, kataCocok, muatReset, resetDariJson, ukuranTeks } from './reset';

describe('Reset di Pengaturan', () => {
  it('jawaban server dibaca dengan aman, juga yang bentuknya rusak', () => {
    const d = resetDariJson({ hari: 7, bagian: [{ id: 'raw', nama: 'Raw', hilang: [{ nama: 'Tulisan', n: 3 }, 'x'], kosong: false, lagi: 'Tetap.', kata: 'hapus raw' }, null], berkas: [{ id: 'bacaan', nama: 'Bacaan', n: 2, byte: 10 }], batal: 'x' });
    expect(d.bagian).toEqual([{ id: 'raw', nama: 'Raw', hilang: [{ nama: 'Tulisan', n: 3, byte: null }], kosong: false, lagi: 'Tetap.', kata: 'hapus raw' }]);
    expect(d.batal).toEqual([]);
    expect(resetDariJson({}).hari).toBe(7);
  });
  it('kata konfirmasi harus sama, huruf besar dan spasi di tepinya diabaikan', () => {
    expect(kataCocok(' Hapus Raw ', 'hapus raw')).toBe(true);
    expect(kataCocok('hapus', 'hapus raw')).toBe(false);
    expect(kataCocok('', 'hapus raw')).toBe(false);
    expect(kataCocok('', null)).toBe(true);
  });
  it('Bacaan dan Audio hanya ikut terkirim bila dicentang', async () => {
    const dikirim: unknown[] = [];
    const api = { json: async (m: string, j: string, _t: string, o?: { badan?: unknown }) => (dikirim.push([m, j, o?.badan]), {}) } as unknown as KlienApi;
    await jalankanReset(api, 't', 'akun', 'reset akun', []);
    await jalankanReset(api, 't', 'akun', 'reset akun', ['bacaan']);
    await muatReset(api, 't');
    expect(dikirim).toEqual([
      ['POST', '/reset', { bagian: 'akun', kata: 'reset akun' }],
      ['POST', '/reset', { bagian: 'akun', kata: 'reset akun', bacaan: true }],
      ['GET', '/reset', undefined],
    ]);
  });
  it('ukuran ditulis seperti batas di server', () => {
    expect([0, 900, 5 * 1024 ** 2, 14.87 * 1024 ** 3].map(ukuranTeks)).toEqual(['0 B', '900 B', '5 MB', '14,9 GB']);
  });
});
