import { describe, expect, it } from 'vitest';
import { GalatApi, type KlienApi } from './api';
import { ambilBacaan, berkasDariJson, bisaDibaca, cariBacaan, golonganBacaan, kirimBacaan, pasangBerkas, persenBaca, saringBacaan, urutkanBacaan, type Berkas } from './bacaan';
import { DIAM_MS, tulisLama, WaktuBaca } from './waktu-baca';

type Panggil = { metode: string; jalur: string; dari?: string; badan?: unknown; ukuran?: number };
function palsu(jawab: (p: Panggil, n: number) => Record<string, unknown> | GalatApi) {
  const p: Panggil[] = [];
  const api = {
    json: async (metode: string, jalur: string, _t: string, o: { badan?: unknown; biner?: Blob; query?: Record<string, string> } = {}) => {
      const x = { metode, jalur, dari: o.query?.['dari'], badan: o.badan, ukuran: o.biner?.size };
      p.push(x);
      const r = jawab(x, p.length);
      if (r instanceof GalatApi) throw r;
      return r;
    },
  } as unknown as KlienApi;
  return { api, p };
}
const berkas = (o: Partial<Berkas>): Berkas => ({ id: 'b1', nama: 'x.pdf', asal: 'x.pdf', jenis: 'pdf', ukuran: 1, keadaan: 'selesai', sebab: null, halaman: 1, dibaca: null, arsip: false, hal: 0, kembar: null, ...o });
const MB = 1024 * 1024;

describe('bacaan', () => {
  it('mengirim sepotong-sepotong, mengulang yang putus, dan mengikuti hitungan server', async () => {
    const f = new File([new Uint8Array(2.5 * MB)], 'buku.pdf');
    const maju: number[] = [];
    const { api, p } = palsu((x, n) => {
      if (x.metode === 'POST') return { id: 'b1', diterima: 0 };
      if (n === 3) return new GalatApi(0, 'tidak_terhubung', '');
      if (n === 4) return new GalatApi(409, 'urutan_salah', '', { diterima: 2 * MB });
      const diterima = Math.min(f.size, Number(x.dari) + MB);
      return { diterima, ...(diterima === f.size ? { berkas: { id: 'b1', nama: 'buku.pdf', keadaan: 'lihat' } } : {}) };
    });
    const jadi = await kirimBacaan(api, 't', f, (b) => maju.push(b), async () => undefined);
    expect(p.filter((x) => x.metode === 'PUT').map((x) => Number(x.dari) / MB)).toEqual([0, 1, 1, 2]);
    expect(p.at(-1)?.ukuran).toBe(0.5 * MB);
    expect((p[0]!.badan as { sha: string }).sha).toMatch(/^[0-9a-f]{64}$/);
    expect(maju.at(-1)).toBe(1);
    const d = { berkas: [berkas({ id: 'b0', kembar: 'x' })], jumlah: 1, menunggu: 0 };
    const baru = pasangBerkas(d, jadi!);
    expect([baru.berkas.map((b) => b.id), baru.menunggu]).toEqual([['b1', 'b0'], 1]);
    expect(pasangBerkas(baru, berkas({ id: 'b0', nama: 'y' })).berkas[1]).toMatchObject({ nama: 'y', kembar: 'x' });
  });
  it('berkas yang sudah ada berhenti sebelum isinya dikirim', async () => {
    const { api, p } = palsu(() => new GalatApi(409, 'sudah_ada', '', { nama: 'Buku A.pdf' }));
    await expect(kirimBacaan(api, 't', new File(['x'], 'a.pdf'), () => undefined)).rejects.toMatchObject({ kode: 'sudah_ada' });
    expect(p).toHaveLength(1);
  });
  it('angka saringan sama dengan isinya', () => {
    const s = [berkas({}), berkas({ dibaca: 'x' }), berkas({ dibaca: 'x', arsip: true }), berkas({ arsip: true }), berkas({ keadaan: 'periksa' }), berkas({ hal: 1, halaman: 9 })];
    expect((['semua', 'sedang', 'diperiksa', 'belum', 'terbaca', 'arsip'] as const).map((x) => saringBacaan(s, x).length)).toEqual([4, 1, 1, 1, 1, 2]); // keempat golongan = semua
    expect(bisaDibaca(berkas({ keadaan: 'ubah' }))).toBe(false);
    expect(bisaDibaca(berkas({ keadaan: 'gagal', sebab: 'tak-terbaca' }))).toBe(true);
    expect(bisaDibaca(berkas({ keadaan: 'gagal', sebab: 'sandi' }))).toBe(false);
  });
  it('yang sedang diperiksa tepat di bawah yang sedang dibaca, yang hampir selesai lebih dulu', () => {
    const s = [berkas({ id: 'belum' }), berkas({ id: 'ubah', keadaan: 'ubah' }), berkas({ id: 'lihat', keadaan: 'lihat' }), berkas({ id: 'periksa', keadaan: 'periksa' }), berkas({ id: 'dibuka', keadaan: 'lihat', hal: 2, halaman: null })];
    expect(urutkanBacaan(s, 'persen').map((b) => b.id)).toEqual(['dibuka', 'periksa', 'lihat', 'ubah', 'belum']);
  });
  it('bawaannya: sedang dibaca menurut persen, lalu belum dibaca, lalu terbaca dengan yang baru selesai paling bawah', () => {
    const s = [berkas({ id: 'kini', hal: 9, halaman: 9, dibaca: '2026-12-02T00:00:00Z' }), berkas({ id: 'baru', hal: 0, halaman: 3, nama: 'B 10' }), berkas({ id: 'tebal', hal: 100, halaman: 1000 }), berkas({ id: 'awal', hal: 1, halaman: 442 }), berkas({ id: 'tipis', hal: 8, halaman: 10, nama: 'B 2' }), berkas({ id: 'dulu', hal: 3, halaman: 900, dibaca: '2026-12-01T00:00:00Z' }), berkas({ id: 'belum-tahu', hal: 4, halaman: null })];
    expect(s.map(persenBaca)).toEqual([100, 0, 10, 1, 80, 1, 0]);
    expect(s.map(golonganBacaan)).toEqual(['terbaca', 'belum', 'sedang', 'sedang', 'sedang', 'terbaca', 'sedang']);
    expect(persenBaca(berkas({ hal: 2, halaman: 900 }))).toBe(1);
    expect(persenBaca(berkas({ hal: 12, halaman: 10 }))).toBe(100);
    const u = (x: Parameters<typeof urutkanBacaan>[1]) => urutkanBacaan(s, x).map((b) => b.id);
    expect(u('persen')).toEqual(['tipis', 'tebal', 'awal', 'belum-tahu', 'baru', 'dulu', 'kini']);
    expect(u('terbaru')).toEqual(s.map((b) => b.id));
    expect(u('pendek')).toEqual(['baru', 'kini', 'tipis', 'awal', 'dulu', 'tebal', 'belum-tahu']);
    expect(u('nama').slice(0, 2)).toEqual(['tipis', 'baru']);
  });
  it('mencari di judul, penulis, dan nama asli; semua kata harus ada', () => {
    const s = [berkas({ id: 'a', nama: 'Logika - Budi (2019).pdf' }), berkas({ id: 'b', nama: 'Étika.pdf', asal: 'scan_budi.pdf' })];
    expect(cariBacaan(s, 'budi').map((x) => x.id)).toEqual(['a', 'b']);
    expect(cariBacaan(s, 'logika 2019').map((x) => x.id)).toEqual(['a']);
    expect(cariBacaan(s, 'etika').map((x) => x.id)).toEqual(['b']);
    expect(cariBacaan(s, ' ')).toHaveLength(2);
  });
  it('membaca jawaban server, yang bentuknya asing dilewati', async () => {
    expect(berkasDariJson({ id: 'b1', keadaan: 'baru' })).toBeNull();
    const { api } = palsu(() => ({ berkas: [{ id: 'b1', nama: 'a', keadaan: 'selesai', dibaca: '2026-01-01', hal: 0 }, null], hitung: { jumlah: 1, menunggu: 0, dibaca: 1 } }));
    const d = await ambilBacaan(api, 't');
    expect(d.berkas).toHaveLength(1);
    expect([d.berkas[0]!.dibaca, d.berkas[0]!.hal, d.menunggu]).toEqual(['2026-01-01', 0, 0]);
  });
});

describe('lama membaca', () => {
  const M = 60_000;
  it('hanya menghitung selama terlihat dan ada gerakan', () => {
    const w = new WaktuBaca(0, 'a');
    w.gerak(1 * M);
    w.gerak(3 * M);
    expect(w.detik(4 * M)).toBe(240);
    expect(w.detik(60 * M)).toBe((3 * M + DIAM_MS) / 1000); // ditinggal: berhenti lima menit sesudah gerakan terakhir
    w.gerak(61 * M);
    expect(w.detik(62 * M)).toBe((3 * M + DIAM_MS + 1 * M) / 1000);
  });
  it('waktu saat pindah aplikasi tidak dihitung, dan kirimannya tidak pernah turun', () => {
    const w = new WaktuBaca(0, 'a');
    w.jeda(2 * M);
    w.gerak(3 * M);
    expect(w.detik(30 * M)).toBe(120);
    w.lanjut(30 * M);
    w.lanjut(31 * M);
    expect(w.detik(32 * M)).toBe(240);
    expect(w.detik(31 * M)).toBe(240);
  });
  it('ditulis dengan jam dan menit', () => {
    expect([0, 20, 60, 3600, 3900, 7325].map(tulisLama)).toEqual(['0 menit', 'kurang dari 1 menit', '1 menit', '1 jam', '1 jam 5 menit', '2 jam 2 menit']);
  });
});
