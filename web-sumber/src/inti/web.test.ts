import { describe, expect, it } from 'vitest';
import { GalatApi, entriRawDariJson, penilaianDariJson, type HasilItem, type KlienApi, type Peristiwa } from './api';
import { antreanTopik, jenisSoal, soalAktif, soalAntrean, topikTampil } from './antrean';
import { hitungKata, isoDenganOffset, normalisasiNomor, normalisasiTeks, nomorSah, adaKarakterKontrol } from './aturan';
import { Gudang } from './gudang';
import { bidangSimpul, grafDariJson, jariSimpul } from './graf';
import { bacaLearningList } from './paket';
import { Penyinkron } from './penyinkron';
import { PenyimpananMemori } from './simpan';
import { PENGATURAN_AWAL, type Topik } from './model';

const buatGudang = async () => {
  let token: string | null = 'tok';
  const g = await Gudang.buka(new PenyimpananMemori(), token, (t) => (token = t));
  g.data.akun_id = 'a1';
  return g;
};

describe('aturan', () => {
  it('hitung kata hanya token berhuruf/angka', () => {
    expect(hitungKata('a b - c ... 12')).toBe(4);
    expect(hitungKata('   ')).toBe(0);
  });
  it('normalisasi', () => {
    expect(normalisasiTeks('a\r\nb\rc')).toBe('a\nb\nc');
    expect(normalisasiNomor('0812 345')).toBe('62812345');
    expect(nomorSah('628123456789')).toBe(true);
    expect(nomorSah('123')).toBe(false);
    expect(adaKarakterKontrol('a\u0000b')).toBe(true);
    expect(adaKarakterKontrol('a\nb\tc')).toBe(false);
  });
  it('iso dengan offset', () => {
    expect(isoDenganOffset(new Date(2026, 0, 2, 3, 4, 5))).toMatch(/^2026-01-02T03:04:05[+-]\d\d:\d\d$/);
  });
});

describe('paket', () => {
  it('membaca butir, deskripsi, bidang, membuang "pelajari" dan karakter kontrol', () => {
    const r = bacaLearningList(
      '1. pelajari Entropi (deskripsi: ukuran ketidakpastian; bidang: fisika, matematika)\n2. pelajari Bunga\u0000 majemuk\nbukan butir\n\n3. Tanpa ekor',
    );
    expect(r.butir).toEqual([
      { no: 1, judul: 'Entropi', deskripsi: 'ukuran ketidakpastian', bidang: ['fisika', 'matematika'] },
      { no: 2, judul: 'Bunga majemuk', deskripsi: '', bidang: [] },
      { no: 3, judul: 'Tanpa ekor', deskripsi: '', bidang: [] },
    ]);
    expect(r.dilewati).toBe(1);
  });
});

describe('antrean', () => {
  const t = (id: string, dibuat: string, bidang: string[], kunci = 0.5, status = 'antre'): Topik => ({
    id, judul: id, bidang, status, dibuat, kunci_acak: kunci,
  });
  it('urut dibuat, selesai dibuang, tampil dibatasi', () => {
    const bank = [t('b', '2026-01-02T00:00:00Z', []), t('a', '2026-01-01T00:00:00Z', []), t('c', '2026-01-03T00:00:00Z', [], 0.1, 'selesai')];
    expect(antreanTopik(bank, PENGATURAN_AWAL).map((x) => x.id)).toEqual(['a', 'b']);
    expect(antreanTopik([...bank, t('d', '2026-01-01T00:00:00Z', [], 0.5, 'ditahan')], PENGATURAN_AWAL).map((x) => x.id)).toEqual(['a', 'b']); // dilaporkan (#102)
    expect(topikTampil(bank, { ...PENGATURAN_AWAL, jumlah_tampil: 1 }).map((x) => x.id)).toEqual(['a']);
  });
  it('focus mode mendahulukan bidang, urut kunci_acak', () => {
    const bank = [t('a', '2026-01-01T00:00:00Z', ['x']), t('b', '2026-01-02T00:00:00Z', ['Fisika'], 0.9), t('c', '2026-01-03T00:00:00Z', ['fisika'], 0.1)];
    const hasil = antreanTopik(bank, { jumlah_tampil: 5, mode_fokus: true, fokus_bidang: ['FISIKA'], izin_rangkuman: false, izin_developer: false });
    expect(hasil.map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
  it('satu soal aktif per jenis', () => {
    const s = (id: string, jenis: string, urutan: number, status = 'antre') => ({ id, jenis_assessment: jenis, pertanyaan: '', dibuat: '', urutan, status });
    expect(soalAktif([s('1', 'a', 2), s('2', 'a', 1), s('3', 'b', 1, 'dijawab')]).map((x) => x.id)).toEqual(['2']);
  });
});

describe('gudang', () => {
  it('selesai topik tanpa batas kata dan masuk antrean', async () => {
    const g = await buatGudang();
    await g.tambahBanyakTopik([{ judul: 'Topik A', bidang: ['x'], deskripsi: 'd' }]);
    const id = g.data.topik[0].id;
    // Putaran 16: minimal 10 kata dicabut; hanya teks kosong yang ditolak.
    expect(g.selesaikanTopik(id, '   ')).toBe('teks_kosong');
    expect(g.selesaikanTopik(id, 'pendek')).toBeNull();
    expect(g.data.topik[0].status).toBe('selesai');
    expect(g.data.antrean.map((a) => a.jenis)).toEqual(['tambah_topik', 'selesai_topik']);
    expect(g.selesaikanTopik(id, 'x')).toBe('topik_sudah_selesai');
  });
  it('judul kembar digabung dan bidang ditambah', async () => {
    const g = await buatGudang();
    const r = await g.tambahBanyakTopik([
      { judul: 'Sama', bidang: ['a'], deskripsi: '' },
      { judul: ' sama ', bidang: ['b'], deskripsi: 'ket' },
    ]);
    expect(r).toEqual({ ok: 2, tolak: 0 });
    expect(g.data.topik).toHaveLength(1);
    expect(g.data.topik[0].bidang).toEqual(['a', 'b']);
    expect(g.data.topik[0].deskripsi).toBe('ket');
  });
  it('peristiwa tidak menimpa perubahan lokal yang belum terkirim', async () => {
    const g = await buatGudang();
    await g.tambahBanyakTopik([{ judul: 'T', bidang: [], deskripsi: '' }]);
    const id = g.data.topik[0].id;
    g.selesaikanTopik(id, 'satu dua tiga empat lima enam tujuh delapan sembilan sepuluh');
    await g.terapkanPeristiwa([
      { id: 'e1', jenis: 'topik', waktu: '', data: { id, judul: 'T', bidang: [], status: 'antre', dibuat: '', kunci_acak: 0.2 } },
    ]);
    expect(g.data.topik[0].status).toBe('selesai');
    expect(g.data.topik[0].kunci_acak).toBe(0.2);
  });
  it('soal_sudah_dijawab tidak masuk daftar ditolak', async () => {
    const g = await buatGudang();
    g.data.soal.push({ id: 's1', jenis_assessment: 'j', pertanyaan: '', dibuat: '', urutan: 1, status: 'antre' });
    g.jawabSoal('s1', 'jawab');
    const idItem = g.data.antrean[0].id;
    await g.terapkanHasil([{ id: idItem, status: 'ditolak', kode: 'soal_sudah_dijawab' }]);
    expect(g.data.ditolak).toHaveLength(0);
    expect(g.data.antrean).toHaveLength(0);
  });
});

class ApiPalsu implements KlienApi {
  dikirim: number[] = [];
  halaman: { kursor: string; adaLagi: boolean; peristiwa: Peristiwa[] }[] = [];
  tarikKe = 0;
  galatTarik: GalatApi | null = null;
  async sehat() { return true; }
  async otpMinta() { return { berlakuDetik: 600, ulangSetelahDetik: 600 }; }
  async otpPeriksa() { return { token: 't', akunId: 'a', zonaWaktu: 'Asia/Jakarta' }; }
  async keluar() {}
  async kirim(_t: string, items: { id: string }[]): Promise<HasilItem[]> {
    this.dikirim.push(items.length);
    return items.map((i) => ({ id: i.id, status: 'diterima' }));
  }
  async tarik(): Promise<{ kursor: string; adaLagi: boolean; peristiwa: Peristiwa[] }> {
    if (this.galatTarik) {
      const g = this.galatTarik;
      this.galatTarik = null;
      throw g;
    }
    return this.halaman[this.tarikKe++] ?? { kursor: 'k', adaLagi: false, peristiwa: [] };
  }
  async paket() { return ''; }
  async graf() { return {}; }
  async raw() { return { entri: [], adaLagi: false, kursor: null }; }
  async penilaian() { return penilaianDariJson({}); }
  async perangkat() { return []; }
  async cabutPerangkat() {}
  async json() { return {}; }
}

describe('penyinkron', () => {
  it('mengirim 144 butir dalam bungkusan 50 lalu menarik semua halaman', async () => {
    const g = await buatGudang();
    await g.tambahBanyakTopik(Array.from({ length: 144 }, (_, i) => ({ judul: `T${i}`, bidang: [], deskripsi: '' })));
    const api = new ApiPalsu();
    api.halaman = [
      { kursor: 'k1', adaLagi: true, peristiwa: [] },
      { kursor: 'k2', adaLagi: false, peristiwa: [] },
    ];
    const p = new Penyinkron(g, api);
    await p.sinkron();
    expect(api.dikirim).toEqual([50, 50, 44]);
    expect(g.data.antrean).toHaveLength(0);
    expect(g.data.kursor).toBe('k2');
    expect(p.terhubung).toBe(true);
  });
  it('410 kursor_kedaluwarsa menarik ulang dari awal', async () => {
    const g = await buatGudang();
    g.data.kursor = 'lama';
    const api = new ApiPalsu();
    api.galatTarik = new GalatApi(410, 'kursor_kedaluwarsa', 'x');
    const p = new Penyinkron(g, api);
    await p.sinkron();
    expect(g.data.kursor).toBe('k');
  });
  it('401 perangkat_dicabut mengakhiri sesi', async () => {
    const g = await buatGudang();
    const api = new ApiPalsu();
    api.galatTarik = new GalatApi(401, 'perangkat_dicabut', 'x');
    const p = new Penyinkron(g, api);
    await p.sinkron();
    expect(g.sudahMasuk).toBe(false);
    expect(p.sesiBerakhir).toContain('dicabut');
  });
});

describe('graf', () => {
  const j = {
    simpul: [
      { id: 'a', label: 'Alfa', jenis: 'bidang', isi: '', sumber: [] },
      { id: 'b', label: 'Beta', jenis: 'konsep', isi: 'x', sumber: ['r1'] },
      { id: 'c', label: 'Gama', jenis: 'aneh' },
    ],
    garis: [
      { dari: 'a', ke: 'b', alasan: 'bagian' },
      { dari: 'b', ke: 'a', alasan: 'kembar' },
      { dari: 'a', ke: 'a', alasan: 'diri' },
      { dari: 'a', ke: 'zzz', alasan: 'yatim' },
    ],
  };
  it('membuang garis kembar, ke diri sendiri, dan yatim', () => {
    const g = grafDariJson(j);
    expect(g.garis).toHaveLength(1);
    expect(g.derajat('a')).toBe(1);
    expect(g.cari('c')?.jenis).toBe('topik');
    expect(g.cocok('ALF')).toEqual(new Set(['a']));
  });
  it('jari: bidang lebih besar dari konsep, naik dengan derajat', () => {
    const g = grafDariJson(j);
    expect(jariSimpul(g, 'a')).toBeGreaterThan(jariSimpul(g, 'b'));
    // c: topik tanpa garis (8); b: konsep dengan satu garis (5 + 2).
    expect(jariSimpul(g, 'c')).toBe(8);
    expect(jariSimpul(g, 'b')).toBe(7);
  });
  it('bidang tiap simpul: RAW dari server, POLISHED lewat garis induk, sisanya Umum (#142)', () => {
    const raw = grafDariJson({ simpul: [{ id: 'r1', jenis: 'catatan', bidang: 'ilmu sejarah' }, { id: 'r2', jenis: 'catatan' }], garis: [] });
    expect([...bidangSimpul(raw).values()]).toEqual(['Ilmu sejarah', 'Umum']);
    const s = (id: string, jenis: string, label = '') => ({ id, jenis, label });
    const induk = (dari: string, ke: string) => ({ dari, ke, jenis: 'induk' });
    const rapi = grafDariJson({ simpul: [s('b:kimia', 'bidang', 'kimia'), s('t:1', 'topik'), s('k1', 'konsep'), s('k2', 'konsep'), s('k3', 'konsep')], garis: [induk('b:kimia', 't:1'), induk('t:1', 'k1'), induk('b:kimia', 'k2'), { dari: 'k2', ke: 'k3', jenis: 'istilah' }] });
    expect(Object.fromEntries(bidangSimpul(rapi))).toEqual({ 'b:kimia': 'Kimia', 't:1': 'Kimia', k1: 'Kimia', k2: 'Kimia', k3: 'Umum' });
  });
});

describe('putaran 16', () => {
  const s = (id: string, jenis: string, urutan: number, status = 'antre') => ({ id, jenis_assessment: jenis, pertanyaan: id, dibuat: '', urutan, status });
  const bank = Array.from({ length: 30 }, (_, i) => s('s' + i, i % 3 === 0 ? 'recall' : 'penerapan', i));
  it('antrean memuat seluruh bank, bukan satu per jenis', () => {
    expect(soalAntrean(bank, null, [])).toHaveLength(30);
    expect(soalAntrean([...bank, s('x', 'recall', 0, 'dijawab')], null, [])).toHaveLength(30);
  });
  it('acakan tetap untuk benih sama, berubah untuk benih lain, dan fokus menyaring', () => {
    const a = soalAntrean(bank, 7, []).map((x) => x.id);
    expect(soalAntrean(bank, 7, []).map((x) => x.id)).toEqual(a);
    expect(soalAntrean(bank, 8, []).map((x) => x.id)).not.toEqual(a);
    expect(new Set(a)).toEqual(new Set(bank.map((x) => x.id)));
    expect(soalAntrean(bank, 7, ['recall']).every((x) => x.jenis_assessment === 'recall')).toBe(true);
    expect(jenisSoal(bank)).toEqual([{ jenis: 'penerapan', nama: '', jumlah: 20 }, { jenis: 'recall', nama: '', jumlah: 10 }]);
  });
  it('paket "pelajari tentang" membuang awalan', () => {
    expect(bacaLearningList('1. pelajari tentang Entropi (deskripsi: x; bidang: fisika)').butir[0].judul).toBe('Entropi');
  });
  it('izin_rangkuman ikut ubah_pengaturan', async () => {
    const g = await buatGudang();
    expect(g.ubahPengaturan({ ...PENGATURAN_AWAL, izin_rangkuman: true })).toBeNull();
    expect(g.data.antrean[0].isi['izin_rangkuman']).toBe(true);
    expect(g.data.antrean[0].isi['izin_developer']).toBe(false);
    expect(g.data.antrean[0].isi).not.toHaveProperty('judul_di_konsol');
  });
  it('raw dan penilaian dibaca dengan aman', () => {
    const e = entriRawDariJson({ id: 'r1', jenis: 'hasil_belajar', teks: 'abc', sumber: { jenis: 'bebas' }, nilai: { jenis: 'hasil_belajar', pemahaman: { skor: 4, alasan: 'a', bukti: 'b' } } });
    expect(e.karakter).toBe(3);
    expect(e.nilai).toBeNull();
    const p = penilaianDariJson({ entri: [{ id: 'r1', karakter: 5 }], karakter: { akhir_10: { n: 1, tertinggi: 5, terendah: 5, rata: 5 } }, per_bidang: [{ bidang: 'fisika', hasil_belajar: 2 }] });
    expect(p.entri[0].bidang).toEqual([]);
    expect(p.karakter.semua.n).toBe(0);
    expect(p.per_bidang[0].jawaban).toBe(0);
  });
});

import { rilisDariJson } from './rilis';
describe('tombol android', () => {
  it('menerima https dan relatif, menolak http luar', () => {
    expect(rilisDariJson({ versi: '0.1.9', apk_url: '/v1/rilis/a.apk', ukuran: 5 }, 'https://x.org/v1/web/')?.url).toBe('https://x.org/v1/rilis/a.apk');
    expect(rilisDariJson({ versi: '0.1.9', apk_url: 'http://jahat.com/a.apk' }, 'https://x.org/')).toBeNull();
    expect(rilisDariJson({ versi: null }, 'https://x.org/')).toBeNull();
  });
});
