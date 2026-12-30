import { describe, expect, it, vi } from 'vitest';
import { ALAMAT_BARU, ALAMAT_LAMA, bolehPindah, namaSimpanan, pindahBilaKosong } from './alamat';
import type { KlienApi } from './api';
import { Gudang } from './gudang';
import { Penyinkron } from './penyinkron';
import { PenyimpananMemori } from './simpan';

describe('pindah alamat', () => {
  it('alamat lama tetap memakai nama simpanan lama, alamat lain memakai yang baru', () => {
    expect(namaSimpanan(ALAMAT_LAMA)).toEqual({ db: 'omnidiscent', antrean: 'omnidiscent-antrean', kunci: 'omni' });
    expect(namaSimpanan('meowdiscens.example.org')).toEqual({ db: 'meowdiscens', antrean: 'meowdiscens-antrean', kunci: 'meow' });
    expect(namaSimpanan('localhost').db).toBe('meowdiscens');
  });

  it('tidak pindah selama masih ada tulisan yang belum sampai, ditolak, atau milik akun lain', async () => {
    const g = await Gudang.buka(new PenyimpananMemori(), 't', () => undefined);
    const p = { terhubung: true, sedang: false };
    expect(bolehPindah(g, p, 0)).toBe(true);
    expect(bolehPindah(g, p, 1)).toBe(false);
    expect(bolehPindah(g, { ...p, terhubung: false }, 0)).toBe(false);
    const isi = { id: 'x' } as unknown as (typeof g.data.antrean)[number];
    g.data.antrean.push(isi);
    expect(bolehPindah(g, p, 0)).toBe(false);
    g.data.antrean = [];
    g.data.ditolak.push({ item: isi, kode: 'k', pesan: 'p' });
    expect(bolehPindah(g, p, 0)).toBe(false);
  });

  it('pindah satu kali begitu server terjangkau dan simpanan kosong', async () => {
    const g = await Gudang.buka(new PenyimpananMemori(), null, () => undefined);
    const p = new Penyinkron(g, { sehat: async () => true, ai: null } as unknown as KlienApi);
    const pindah = vi.fn();
    let n = 1;
    pindahBilaKosong(g, p, async () => n, pindah);
    await p.denyut();
    await new Promise((r) => setTimeout(r, 5));
    expect(pindah).not.toHaveBeenCalled();
    n = 0;
    p.tandaiLuring();
    await p.denyut();
    await p.denyut();
    await new Promise((r) => setTimeout(r, 5));
    expect(pindah.mock.calls).toEqual([[ALAMAT_BARU]]);
  });
});
