import { afterEach, describe, expect, it, vi } from 'vitest';
import { entriRawDariJson, HASIL_JAWAB, jawabanDariJson, namaHasil, penilaianDariJson, type KlienApi } from './api';
import { jenisSoal, namaJenis, soalAntrean } from './antrean';
import { bidangFokus, ejaanBidang } from './bidang';
import { semangatDariJson, semangatTampil } from './afirmasi';
import { Gudang, soalDariJson } from './gudang';
import { grafDariJson } from './graf';
import { isiSesi, kunciUji, PENGATURAN_KUIS_AWAL, pilihSoalKuis, soalUlangan, type SesiKuis } from './kuis';
import { JENIS_HASIL, pilihanMasalah } from './masalah';
import type { Soal } from './model';
import { bacaLearningList } from './paket';
import { Penyinkron } from './penyinkron';
import { ringkasKuisDariJson } from './putaran19';
import { PenyimpananMemori } from './simpan';
import { jagaTab } from './tab';
import { turBaru, turDariJson, turPertama } from './tur';

// #102 (hasil AI dan laporan), #47 (latihan), #50 (enam hal), #96 (sesi kuis, hasil uji), #52 (tur), #53 (penyemangat), O4 (dua tab).

const kuis = (id: string, o: Partial<Soal> = {}): Soal => ({
  id, jenis_assessment: 'recall', pertanyaan: id, dibuat: '2026-12-20T00:00:00Z', urutan: 0, status: 'antre', tipe: 'kuis', bidang: 'fisika',
  pilihan: { A: 'a', B: 'b', C: 'c', D: 'd' }, kunci: 'A', kelompok: id, ...o,
});
async function masuk(p = new PenyimpananMemori(), akun = 'a1') {
  const g = await Gudang.buka(p, 't', () => undefined);
  await g.simpanSesi('t', akun, 'Asia/Jakarta');
  return g;
}
const sesi = (id: string, soal: Soal, pilihan: string): SesiKuis => ({
  id, mulai: 0, selesai: 9000, pengaturan: { ...PENGATURAN_KUIS_AWAL, mode: 'latihan' },
  jawaban: [{ soal, tampil: 0, pilihan_muncul: 1000, jawab_pada: 3000, pilihan }],
});

describe('latihan (#47)', () => {
  it('mendahulukan yang waktunya diulang (terbit paling lama dulu), lalu bidang dan jenis yang paling sering keliru', () => {
    const bank = [
      kuis('kuat', { bidang: 'fisika' }),
      kuis('baru', { bidang: 'kimia' }),
      kuis('lemah', { bidang: 'Biologi' }),
      kuis('u2', { ulangan: true, dibuat: '2026-12-22T00:00:00Z' }),
      kuis('u1', { ulangan: true, dibuat: '2026-12-21T00:00:00Z' }),
      kuis('sudah', { ulangan: true, status: 'dijawab' }),
    ];
    const per = { [kunciUji('fisika', 'recall')]: { n: 8, b: 8 }, [kunciUji('biologi', 'recall')]: { n: 4, b: 0 } };
    const p = { ...PENGATURAN_KUIS_AWAL, mode: 'latihan' as const, jumlah: null };
    expect(pilihSoalKuis(bank, p, per).map((s) => s.id)).toEqual(['u1', 'u2', 'lemah', 'baru', 'kuat']);
    expect(soalUlangan(bank).map((s) => s.id)).toEqual(['u2', 'u1']);
    expect(pilihSoalKuis(bank, { ...p, jumlah: 1 }, per).map((s) => s.id)).toEqual(['u1']);
  });
  it('dikirim sebagai sesi acak: bentuk sesi di server tidak berubah', () => {
    expect((isiSesi(sesi('s', kuis('k'), 'A'))['pengaturan'] as Record<string, unknown>)['mode']).toBe('acak');
  });
  it('tanda ulangan terbaca dari server', () => {
    expect(soalDariJson({ id: 'x', ulangan: true })!.ulangan).toBe(true);
    expect(soalDariJson({ id: 'x' })!.ulangan).toBeUndefined();
  });
  it('angka per jenis dihitung di perangkat, lalu digantikan angka server bila tidak ada sesi yang menunggu', async () => {
    const g = await masuk();
    const k = kuis('k');
    g.data.soal.push(k);
    await g.simpanSesiKuis(sesi('s1', k, 'B'));
    expect(g.data.stat_kuis.per).toEqual({ 'fisika|recall': { n: 1, b: 0 } });
    const r = ringkasKuisDariJson({ dijawab: 10, benar: 6, sesi: 3, rata_jawab_ms: 2000, per_jenis: [{ bidang: 'fisika', jenis: 'recall', dijawab: 10, benar: 6 }] });
    await g.samakanStatKuis(r);
    expect(g.data.stat_kuis.dijawab).toBe(1); // sesi s1 belum terkirim: angka server belum memuatnya
    await g.terapkanHasil([{ id: 's1', status: 'diterima' }]);
    await g.samakanStatKuis(r);
    expect(g.data.stat_kuis).toEqual({ dijawab: 10, benar: 6, sesi: 3, total_jawab_ms: 20000, per: { 'fisika|recall': { n: 10, b: 6 } } });
  });
});

describe('penilaian jawaban', () => {
  it('Hasil Belajar tidak bernilai, sesi kuis membawa jumlahnya, hasil dan kritik jawaban terbaca', () => {
    const e = entriRawDariJson({ id: 'r', jenis: 'hasil_belajar', teks: 'x', sumber: { jenis: 'bebas' }, nilai: { jenis: 'hasil_belajar', pemahaman: { skor: 4 }, kreatif: { skor: null, alasan: 'belum ada gagasan sendiri' }, typo: 'rusak' } });
    expect(e.nilai).toBeNull();
    const k = entriRawDariJson({ id: 'k', jenis: 'jawaban_kuis', sumber: { jenis: 'kuis', soal_id: 's', sesi_id: 'z', bidang: 'biologi', jumlah: { benar: 3, salah: 1 } }, nilai: { jenis: 'kuis', benar: false, jumlah: { benar: 3, salah: 1 } } });
    expect(k.nilai).toEqual({ jenis: 'kuis', benar: false, jumlah: { benar: 3, salah: 1 } });
    expect(k.sumber).toMatchObject({ sesi_id: 'z', jumlah: { benar: 3, salah: 1 } });
    const s = entriRawDariJson({ id: 'e', nilai: { jenis: 'assessment', nilai: 50, hasil: 'kurang_lengkap', kritik: { kurang: 'Rumusnya.', sebab: 5 }, poin: [{ poin: 'gaya', putusan: 'sebagian', kutipan: 'm x a' }, { poin: 'x', putusan: 'entah' }, null] } });
    expect(s.nilai).toEqual({ jenis: 'assessment', nilai: 50, hasil: 'kurang_lengkap', kritik: { kurang: 'Rumusnya.', sebab: null, cara: null }, poin: [{ poin: 'gaya', putusan: 'sebagian', kutipan: 'm x a' }] });
  });
  it('data yang rusak tidak menjatuhkan layar', () => {
    for (const nilai of [5, [], { jenis: 'assessment' }, { jenis: 'lain', nilai: 3 }, { nilai: 3 }]) expect(entriRawDariJson({ id: 'r', nilai }).nilai).toBeNull();
    expect(entriRawDariJson({ id: 'r', sumber: { jenis: 5 } })).toMatchObject({ sumber: null });
    expect(jawabanDariJson({ butir: [null, { id: 'a' }, { id: 'a', soal_id: 's', hasil: 'aneh' }] })).toEqual({ butir: [], kursor: null });
  });
  it('hitungan per hasil selalu lengkap; riwayat jawaban membawa semua isinya dan berhenti di halaman terakhir', () => {
    const p = penilaianDariJson({ entri: [{ id: 'r' }], hasil: { tepat: 2, menunggu: 1 }, per_bidang: [{ bidang: 'Fisika', hasil: { salah: 3 } }] });
    expect(Object.keys(p.hasil)).toEqual(HASIL_JAWAB.map(([k]) => k));
    expect([p.hasil.tepat, p.hasil.menunggu, p.hasil.benar, p.per_bidang[0].hasil.salah]).toEqual([2, 1, 0, 3]);
    const j = jawabanDariJson({ butir: [{ id: 'k:1', soal_id: 's', cara: 'memilih', jenis: 'kuis', pertanyaan: 'X?', hasil: 'salah', pilihan: { A: 'a', B: 'b' }, dipilih: 'A', kunci: 'B' }, { id: 'w', soal_id: 't', cara: 'menulis', jenis: 'adiksimba', pertanyaan: 'Y?', hasil: 'tepat', jawaban: 'z', poin: [{ poin: 'p', putusan: 'bertentangan', kutipan: 'z' }, { poin: 'q', putusan: 'aneh' }], kritik: {} }], ada_lagi: false, kursor: 'c' });
    expect(j.kursor).toBeNull();
    expect(j.butir.map((b) => [b.cara, b.dipilih, b.kunci, b.jawaban, b.kritik])).toEqual([['memilih', 'A', 'B', '', null], ['menulis', null, null, 'z', null]]);
    expect(j.butir[1].poin).toEqual([{ poin: 'p', putusan: 'bertentangan', kutipan: 'z' }]);
    expect(namaHasil('bukan_jawaban')).toBe('Bukan jawaban');
  });
  it('jenis soal lama tidak bernama lagi; jenis tambahan memakai nama dari konsol; bidang fokus didahulukan', () => {
    const s = (id: string, o: Partial<Soal> = {}): Soal => ({ id, jenis_assessment: 'adiksimba', pertanyaan: id, dibuat: '', urutan: 1, status: 'antre', tipe: 'essay', bidang: 'umum', ...o });
    expect([namaJenis(s('a')), namaJenis(s('b', { tipe: 'kuis', jenis_assessment: 'recall' })), namaJenis(s('c', { jenis_assessment: 'recall' })), namaJenis(s('d', { jenis_assessment: 'j_x', jenis_nama: 'Sebab' }))]).toEqual(['Adiksimba', 'Kuis', '', 'Sebab']);
    const bank = [s('a'), s('b', { bidang: 'fisika', urutan: 9 }), s('c', { bidang: 'kimia', urutan: 2 })];
    const p = { mode_fokus: true, fokus_bidang: ['Fisika'] };
    expect(soalAntrean(bank, null, [], bidangFokus(p)).map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(soalAntrean(bank, 5, [], bidangFokus(p))[0].id).toBe('b');
    expect(soalAntrean(bank, null, [], bidangFokus({ ...p, mode_fokus: false })).map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(jenisSoal(bank)).toEqual([{ jenis: 'adiksimba', nama: 'Adiksimba', jumlah: 3 }]);
    const kuis = bank.map((x) => ({ ...x, tipe: 'kuis', jenis_assessment: 'kuis', pilihan: { A: 'a', B: 'b' }, kunci: 'A' }));
    expect(pilihSoalKuis(kuis, { ...PENGATURAN_KUIS_AWAL, jumlah: 1 }, {}, bidangFokus(p)).map((x) => x.id)).toEqual(['b']);
    expect([ejaanBidang({ bidang_isi: [{ nama: 'Fisika', teks: 'x' }] }, 'fisika'), ejaanBidang({ bidang_isi: [] }, 'umum')]).toEqual(['Fisika', '']);
  });
});

describe('laporan (#102)', () => {
  it('alasan berasal dari daftar server, "lainnya" selalu terakhir', () => {
    expect(JENIS_HASIL).toEqual(['topik', 'soal', 'polished', 'hubungan', 'nilai']);
    for (const j of JENIS_HASIL) {
      const p = pilihanMasalah(j);
      expect(p.length).toBeGreaterThan(1);
      expect(p.at(-1)![0]).toBe('lainnya');
    }
  });
  it('nomor baris paket menjadi tanda topiknya', () => {
    expect(bacaLearningList('1. pelajari Entropi\nbukan butir\n3) Entalpi').butir.map((b) => b.no)).toEqual([1, 3]);
  });
  it('tandai semua dibaca hanya mengenai pesan yang sudah terlihat', async () => {
    const g = await masuk();
    const x = (id: string, waktu: string) => ({ id: '0', jenis: 'inbox', waktu, data: { id, waktu, judul: id, isi: '' } });
    await g.terapkanPeristiwa([x('i1', '2026-12-20T00:00:00.000Z'), x('i2', '2026-12-21T00:00:00.000Z')]);
    g.bacaSemuaInbox();
    expect(g.data.antrean.at(-1)).toMatchObject({ jenis: 'baca_inbox_semua', isi: { sampai: '2026-12-21T00:00:00.000Z' } });
    await g.terapkanPeristiwa([x('i1', '2026-12-20T00:00:00.000Z'), x('i3', '2026-12-22T00:00:00.000Z')]);
    expect(g.data.inbox.map((i) => [i.id, i.dibaca])).toEqual([['i1', true], ['i2', true], ['i3', false]]);
    const n = g.data.antrean.length;
    g.data.inbox.forEach((i) => (i.dibaca = true));
    g.bacaSemuaInbox();
    expect(g.data.antrean).toHaveLength(n);
  });
  it('pesan yang dihapus hilang di sini, tidak muncul lagi dari salinan lama, dan ikut hilang di perangkat lain', async () => {
    const g = await masuk();
    const x = (id: string) => ({ id: '0', jenis: 'inbox', waktu: '', data: { id, waktu: '2026-12-20T00:00:00.000Z', judul: id, isi: '' } });
    await g.terapkanPeristiwa([x('i1'), x('i2'), x('i3')]);
    g.hapusInbox('i1');
    g.hapusInbox('tidak-ada');
    expect(g.data.antrean.filter((e) => e.jenis === 'hapus_inbox')).toHaveLength(1);
    await g.terapkanPeristiwa([x('i1')]);
    expect(g.data.inbox.map((i) => i.id)).toEqual(['i2', 'i3']);
    await g.terapkanPeristiwa([{ id: '0', jenis: 'inbox_hapus', waktu: '', data: { id: 'i2' } }]);
    expect(g.data.inbox.map((i) => i.id)).toEqual(['i3']);
  });
});

describe('tur (#52) dan penyemangat (#53)', () => {
  const l = (id: string, awal: number | null, versi = 1) => ({ id, halaman: 'belajar', versi, awal, judul: id, fungsi: 'f', cara: 'c', manfaat: 'm' });
  it('tur pertama sekali saja; langkah yang lebih baru tampil sebagai yang baru', () => {
    const semua = turDariJson({ versi: 1, langkah: [l('b', 2), l('a', 1), l('c', null), { id: 'rusak' }] });
    expect(semua.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(turPertama(semua, {}).map((x) => x.id)).toEqual(['a', 'b']);
    expect(turBaru(semua, {})).toEqual([]);
    const dilihat = { a: 1, b: 1, c: 1 };
    expect(turPertama(semua, dilihat)).toEqual([]);
    expect(turBaru([...semua, l('d', null), l('c', null, 2)], dilihat).map((x) => x.id)).toEqual(['d', 'c']);
    expect(turDariJson({})).toEqual([]);
  });
  it('penyemangat tampil sekali sehari, hilang bila ditutup, disembunyikan, atau dimatikan', () => {
    const s = semangatDariJson({ harian: [{ hari: '2026-12-23', id: 's01', teks: 'Pelan juga maju.' }] })!;
    const a = { mati: false, sembunyi: [], ditutup: null };
    expect(semangatTampil(s, a)).toBe(true);
    expect(semangatTampil(s, { ...a, ditutup: '2026-12-23' })).toBe(false);
    expect(semangatTampil(s, { ...a, ditutup: '2026-12-22' })).toBe(true);
    expect(semangatTampil(s, { ...a, mati: true })).toBe(false);
    expect(semangatTampil(s, { ...a, sembunyi: ['s01'] })).toBe(false);
    expect(semangatDariJson({ harian: [] })).toBeNull();
    expect(semangatTampil(null, a)).toBe(false);
  });
  it('pilihannya bertahan sesudah keluar untuk akun yang sama, dan kosong untuk akun lain', async () => {
    const p = new PenyimpananMemori();
    const g = await masuk(p);
    await g.tandaiTur([{ id: 'a', versi: 2 }]);
    await g.aturSemangat({ mati: true });
    await g.akhiriSesi();
    expect(g.data.akun_id).toBeNull();
    await g.simpanSesi('t2', 'a1', 'Asia/Jakarta');
    expect([g.data.tur, g.data.semangat.mati]).toEqual([{ a: 2 }, true]);
    await g.akhiriSesi();
    await g.simpanSesi('t3', 'a2', 'Asia/Jakarta');
    expect([g.data.tur, g.data.semangat.mati]).toEqual([{}, false]);
  });
});

describe('graf (#124)', () => {
  it('hasil uji, bobot garis, dan jenis Raw terbaca; yang kosong tidak ditampilkan', () => {
    const g = grafDariJson({
      simpul: [{ id: 'a', label: 'A', jenis: 'konsep', uji: { benar: 3, salah: 1, terakhir: '2026-12-23T00:00:00Z' } }, { id: 'b', label: 'B', jenis: 'konsep', uji: { benar: 0, salah: 0, terakhir: null } }, { id: 'c', jenis: 'catatan', jenis_raw: 'jawaban_assessment' }],
      garis: [{ dari: 'a', ke: 'b', bobot: 4 }, { dari: 'a', ke: 'c', bobot: 'x' }],
    });
    expect(g.cari('a')!.uji).toEqual({ benar: 3, salah: 1, terakhir: '2026-12-23T00:00:00Z' });
    expect(g.cari('b')!.uji).toBeUndefined();
    expect(g.cari('c')!.jenis_raw).toBe('jawaban_assessment');
    expect(g.garis.map((x) => x.bobot)).toEqual([4, undefined]);
  });
});

describe('dua tab (O4)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('tab kedua diberi tahu, lalu menjadi tab utama saat yang pertama ditutup', async () => {
    // Kunci tiruan: satu pemegang, satu antrean.
    let dipegang = false;
    const tunggu: (() => void)[] = [];
    const jalankan = async (f: (k: object) => unknown) => {
      dipegang = true;
      await f({});
      dipegang = false;
      tunggu.shift()?.();
    };
    vi.stubGlobal('navigator', {
      locks: {
        async request(_n: string, o: { ifAvailable?: boolean }, f: (k: object | null) => unknown) {
          if (!dipegang) return jalankan(f);
          if (o.ifAvailable) return f(null);
          return new Promise<void>((r) => tunggu.push(() => void jalankan(f).then(r)));
        },
      },
    });
    const a: boolean[] = [];
    const b: boolean[] = [];
    const tutupA = jagaTab((x) => a.push(x));
    const tutupB = jagaTab((x) => b.push(x));
    await Promise.resolve();
    expect([a, b]).toEqual([[], [true]]);
    tutupA();
    await new Promise((r) => setTimeout(r, 5));
    expect(b).toEqual([true, false]);
    tutupB();
  });
});

describe('penyinkron: kiriman baru dan luring (#50)', () => {
  it('kiriman baru berangkat sesudah jeda singkat dan sekaligus; putus sambungan dikatakan saat itu juga', async () => {
    vi.useFakeTimers();
    const g = await masuk();
    const kiriman: number[] = [];
    let hidup = true;
    const api = {
      ai: 'siap',
      sehat: async () => hidup,
      kirim: async (_: string, x: { id: string }[]) => {
        kiriman.push(x.length);
        return x.map((i) => ({ id: i.id, status: 'diterima', kode: 'ok', pesan: '' }));
      },
      tarik: async () => ({ peristiwa: [], potret: null, kursor: '', adaLagi: false }),
    } as unknown as KlienApi;
    const p = new Penyinkron(g, api, 30000, (f) => f(), 1500);
    p.mulaiOtomatis();
    await vi.advanceTimersByTimeAsync(10);
    expect(p.terhubung).toBe(true);
    g.tambahHasilBelajar('Udara bergerak dari tekanan tinggi ke tekanan rendah.');
    g.tambahHasilBelajar('Bulan menarik air laut sehingga terjadi pasang.');
    await vi.advanceTimersByTimeAsync(1000);
    expect(kiriman).toEqual([]);
    await vi.advanceTimersByTimeAsync(600);
    expect(kiriman).toEqual([2]);
    expect(g.data.antrean).toHaveLength(0);

    hidup = false;
    p.tandaiLuring();
    expect([p.terhubung, p.sudahCoba]).toEqual([false, true]);
    g.tambahHasilBelajar('Es mencair karena menerima kalor dari sekitarnya.');
    await vi.advanceTimersByTimeAsync(5000);
    expect(kiriman).toEqual([2]);
    hidup = true;
    await p.denyut();
    expect(kiriman).toEqual([2, 1]);

    p.berhenti();
    g.tambahHasilBelajar('Sesudah berhenti tidak ada yang berangkat sendiri.');
    await vi.advanceTimersByTimeAsync(60000);
    expect(kiriman).toEqual([2, 1]);
    vi.useRealTimers();
  });
});
