import { describe, expect, it } from 'vitest';
import { daftarBidang, gantiBidang } from './bidang';
import { Gudang } from './gudang';
import { PENGATURAN_AWAL, type Soal, type Topik } from './model';
import { PenyimpananMemori } from './simpan';

const t = (id: string, bidang: string[], status: Topik['status'] = 'antre'): Topik => ({ id, judul: id, bidang, status, dibuat: '2026-12-01T00:00:00Z', kunci_acak: 0.5 }) as Topik;
const s = (id: string, bidang: string | null, status: Soal['status'] = 'antre'): Soal => ({ id, jenis_assessment: 'recall', pertanyaan: id, status, urutan: 1, dibuat: '', bidang }) as Soal;
const gudang = async () => {
  const g = await Gudang.buka(new PenyimpananMemori(), 't', () => undefined);
  g.data.akun_id = 'a';
  g.data.topik.push(t('t1', ['materi', 'Ekonomi']), t('t2', ['Ekonomi', 'Materi']), t('t3', ['ekonomi']), t('t4', ['Lama'], 'ditahan'));
  g.data.soal.push(s('s1', 'ekonomi'), s('s2', 'umum'), s('s3', 'ekonomi', 'dijawab'));
  return g;
};
const nama = (g: Gudang) => daftarBidang(g.data).map((b) => [b.nama, b.topik, b.soal, b.fokus]);

describe('bidang (#140)', () => {
  it('daftar: huruf besar kecil disatukan, ejaan tersering menang, Arsip dan soal tanpa bidang tidak dihitung, fokus di atas', async () => {
    const g = await gudang();
    expect(nama(g)).toEqual([['Ekonomi', 3, 1, false], ['materi', 2, 0, false]]);
    expect(g.fokuskanBidang('materi', true)).toBeNull();
    expect(nama(g)[0]).toEqual(['materi', 2, 0, true]);
    expect(g.fokuskanBidang('MATERI', false)).toBeNull();
    expect(g.data.pengaturan.fokus_bidang).toEqual([]);
  });

  it('ganti nama berlaku di topik, soal, dan fokus; ke nama yang sudah ada = bergabung tanpa kembar', async () => {
    const g = await gudang();
    g.data.pengaturan = { ...PENGATURAN_AWAL, fokus_bidang: ['materi'] };
    expect(g.ubahBidang('materi', '  ')).toBe('bidang_kosong');
    expect(g.ubahBidang('materi', 'x'.repeat(61))).toBe('fokus_bidang_terlalu_panjang');
    expect(g.ubahBidang('materi', 'materi')).toBeNull();
    expect(g.data.antrean).toHaveLength(0);
    expect(g.ubahBidang('materi', ' Ekonomi ')).toBeNull();
    expect(g.data.topik.map((x) => x.bidang)).toEqual([['Ekonomi'], ['Ekonomi'], ['ekonomi'], ['Lama']]);
    expect(g.data.pengaturan.fokus_bidang).toEqual(['Ekonomi']);
    expect(g.ubahBidang('Ekonomi', 'Ilmu Ekonomi')).toBeNull();
    expect(g.data.soal.map((x) => x.bidang)).toEqual(['ilmu ekonomi', 'umum', 'ilmu ekonomi']);
    expect(g.data.antrean.map((x) => [x.jenis, x.isi])).toEqual([['ubah_bidang', { dari: 'materi', jadi: 'Ekonomi' }], ['ubah_bidang', { dari: 'Ekonomi', jadi: 'Ilmu Ekonomi' }]]);
  });

  it('hapus: topiknya tetap ada, masuk Dihapus, dan bertahan walau server mengirim keadaan lama; Pulihkan mengeluarkannya', async () => {
    const g = await gudang();
    g.hapusBidang('materi');
    expect(g.data.topik).toHaveLength(4);
    expect(g.data.bidang_dihapus.map((x) => [x.nama, x.topik])).toEqual([['materi', 2]]);
    await g.terapkanPeristiwa([
      { id: '1', jenis: 'topik', waktu: '', data: { ...t('t1', ['materi', 'Ekonomi']) } },
      { id: '2', jenis: 'pengaturan', waktu: '', data: { ...PENGATURAN_AWAL } },
    ]);
    expect(g.data.topik[0].bidang).toEqual(['Ekonomi']);
    expect(g.data.bidang_dihapus.map((x) => x.nama)).toEqual(['materi']);
    g.pulihkanBidang('Materi');
    expect(g.data.bidang_dihapus).toEqual([]);
    await g.terapkanPeristiwa([{ id: '3', jenis: 'pengaturan', waktu: '', data: { ...PENGATURAN_AWAL, bidang_dihapus: [{ nama: 'Lain', topik: 3, waktu: '2026-12-25T00:00:00Z' }, 'rusak'] } }]);
    expect(g.data.bidang_dihapus.map((x) => x.nama)).toEqual(['Lain']);
    expect(g.data.antrean.map((x) => x.jenis)).toEqual(['hapus_bidang', 'pulihkan_bidang']);
  });

  it('tanpa deskripsi, sebuah nama belum menjadi bidang', async () => {
    const g = await gudang();
    expect([g.tambahBidang('Astronomi', '  '), g.isiBidang('materi', '')]).toEqual(['deskripsi_kosong', 'deskripsi_kosong']);
    expect(g.data.antrean).toEqual([]);
  });

  it('tambah = bidangnya ada walau belum dipakai topik, tanpa mengubah fokus; yang pernah dihapus dipulihkan', async () => {
    const g = await gudang();
    expect(g.tambahBidang('  Hukum   Adat ', 'Aturan dari kebiasaan.')).toBeNull();
    expect(nama(g).at(-1)).toEqual(['Hukum Adat', 0, 0, false]);
    g.hapusBidang('materi');
    expect(g.tambahBidang('Materi', 'Bahan.')).toBeNull();
    expect(g.data.bidang_dihapus).toEqual([]);
    expect(g.data.antrean.map((x) => x.jenis)).toEqual(['isi_bidang', 'hapus_bidang', 'pulihkan_bidang', 'isi_bidang']);
    g.data.pengaturan.fokus_bidang = Array.from({ length: 20 }, (_, i) => `b${i}`);
    expect(g.fokuskanBidang('ke-21', true)).toBe('fokus_bidang_terlalu_banyak');
    const d = { topik: [t('x', ['A', 'B', 'C'])], soal: [], pengaturan: PENGATURAN_AWAL, bidang_isi: [] };
    gantiBidang(d, 'B', 'D');
    expect(d.topik[0].bidang).toEqual(['A', 'D', 'C']);
  });

  it('deskripsi: ditulis pemakai, ikut saat diganti nama atau digabung, lepas saat dihapus, dan bertahan sebelum sampai di server', async () => {
    const g = await gudang();
    const arti = () => Object.fromEntries(daftarBidang(g.data).map((b) => [b.nama, b.arti]));
    expect(g.isiBidang('materi', ' Bahan ajar. ')).toBeNull();
    expect(g.isiBidang('Ekonomi', 'x'.repeat(2001))).toBe('deskripsi_terlalu_panjang');
    expect(g.tambahBidang('Baru', 'x'.repeat(2001))).toBe('deskripsi_terlalu_panjang');
    expect(arti()).toEqual({ Ekonomi: '', materi: 'Bahan ajar.' });
    await g.terapkanPeristiwa([{ id: '1', jenis: 'pengaturan', waktu: '', data: { ...PENGATURAN_AWAL, bidang_isi: [{ nama: 'Ekonomi', teks: 'Ilmu kelangkaan.' }, 'rusak'] } }]);
    expect(arti()).toEqual({ Ekonomi: 'Ilmu kelangkaan.', materi: 'Bahan ajar.' });
    g.ubahBidang('materi', 'Ekonomi');
    expect(arti()).toEqual({ Ekonomi: 'Ilmu kelangkaan.\n\nBahan ajar.' });
    g.ubahBidang('Ekonomi', 'Ilmu Ekonomi');
    expect(arti()).toEqual({ 'Ilmu Ekonomi': 'Ilmu kelangkaan.\n\nBahan ajar.' });
    g.hapusBidang('Ilmu Ekonomi');
    expect(g.data.bidang_isi).toEqual([]);
  });
});
