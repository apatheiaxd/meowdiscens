import { describe, expect, it } from 'vitest';
import { GalatApi, penilaianDariJson, type HalamanTarik, type HasilItem, type KlienApi } from './api';
import { BATAS, byteJson } from './aturan';
import { Gudang } from './gudang';
import type { ItemAntrean, Soal } from './model';
import { Penyinkron } from './penyinkron';
import { muatRaw, rawTersimpan } from './riwayat';
import { PenyimpananMemori } from './simpan';

// Jalur gagal sinkron (audit 23 Des, O2–O4, O6, O13–O16, O20, O24): tidak ada kiriman yang hilang diam-diam.

const soal = (id: string, status = 'antre'): Soal => ({ id, jenis_assessment: 'recall', pertanyaan: id, dibuat: '', urutan: 0, status, tipe: 'essay' });
const buka = (p: PenyimpananMemori, token: string | null = 't') => Gudang.buka(p, token, () => undefined);
async function masuk(p = new PenyimpananMemori(), akun = 'a1') {
  const g = await buka(p);
  if (g.data.akun_id === null) await g.simpanSesi('t', akun, 'Asia/Jakarta');
  return g;
}

/** Server tiruan: batas ukuran 256 KB, ingatan id, dan tarikan yang diatur tes. */
class Server implements KlienApi {
  masuk: ItemAntrean[] = [];
  panggilan = 0;
  galat: GalatApi[] = [];
  halaman: HalamanTarik[] = [];
  jawab: (i: ItemAntrean) => HasilItem = (i) => ({ id: i.id, status: 'diterima' });
  rawnya: Record<string, string[]> = {};
  async sehat() { return true; }
  async otpMinta() { return { berlakuDetik: 600, ulangSetelahDetik: 600 }; }
  async otpPeriksa() { return { token: 't', akunId: 'a1', zonaWaktu: 'Asia/Jakarta' }; }
  async keluar() {}
  async kirim(_t: string, items: ItemAntrean[]) {
    this.panggilan++;
    const g = this.galat.shift();
    if (g) throw g;
    if (byteJson({ items }) > BATAS.byteBadan) throw new GalatApi(413, 'badan_terlalu_besar', 'Data terlalu besar.');
    const ada = new Set(this.masuk.map((i) => i.id));
    for (const i of items) if (!ada.has(i.id)) this.masuk.push(i);
    return items.map((i) => (ada.has(i.id) ? { id: i.id, status: 'duplikat', asliStatus: 'diterima' } : this.jawab(i)));
  }
  async tarik(): Promise<HalamanTarik> { return this.halaman.shift() ?? { kursor: 'k', adaLagi: false, peristiwa: [] }; }
  async paket() { return ''; }
  async graf() { return {}; }
  async raw(t: string) {
    return { entri: (this.rawnya[t] ?? []).map((teks, i) => ({ id: t + i, jenis: 'hasil_belajar', hari: '', dibuat: '', teks, karakter: teks.length, sumber: null, nilai: null })), adaLagi: false, kursor: null };
  }
  async penilaian() { return penilaianDariJson({}); }
  async perangkat() { return []; }
  async cabutPerangkat() {}
  async json() { return {}; }
}
const sinkron = (g: Gudang, s: Server) => new Penyinkron(g, s, 30000, (f) => f());

describe('kiriman besar', () => {
  it('50 catatan panjang dikirim dalam bungkusan di bawah batas ukuran, urutannya tetap', async () => {
    const g = await masuk();
    for (let i = 0; i < 50; i++) g.tambahHasilBelajar(`${i} ` + 'kalimat '.repeat(1200));
    const urut = g.data.antrean.map((i) => i.id);
    const s = new Server();
    const p = sinkron(g, s);
    await p.sinkron();
    expect(s.masuk.map((i) => i.id)).toEqual(urut);
    expect(s.panggilan).toBeGreaterThan(1);
    expect(g.menunggu).toBe(0);
    expect(p.tertahan).toBeNull();
  });
  it('satu catatan yang melebihi batas disisihkan dengan teks utuh, yang lain tetap terkirim', async () => {
    const g = await masuk();
    g.tambahHasilBelajar('pertama');
    const raksasa = 'x'.repeat(300 * 1024);
    g.tambahHasilBelajar(raksasa);
    g.tambahHasilBelajar('terakhir');
    const s = new Server();
    await sinkron(g, s).sinkron();
    expect(s.masuk.map((i) => i.isi['teks'])).toEqual(['pertama', 'terakhir']);
    expect(g.data.ditolak).toHaveLength(1);
    expect(g.data.ditolak[0].kode).toBe('terlalu_besar');
    expect(g.data.ditolak[0].item.isi['teks']).toBe(raksasa);
  });
  it('galat server saat mengirim tidak menghentikan penarikan dan tidak membuang antrean', async () => {
    const g = await masuk();
    g.tambahHasilBelajar('a');
    const s = new Server();
    s.galat = [new GalatApi(500, 'galat_server', 'x')];
    s.halaman = [{ kursor: 'k9', adaLagi: false, peristiwa: [] }];
    const p = sinkron(g, s);
    await p.sinkron();
    expect([g.menunggu, g.data.kursor, p.terhubung, p.tertahan]).toEqual([1, 'k9', true, 'galat_server']);
    await p.sinkron();
    expect([g.menunggu, p.tertahan]).toEqual([0, null]);
  });
});

describe('sesi berakhir', () => {
  it('kiriman dititipkan saat token mati dan terkirim sesudah akun yang sama masuk lagi', async () => {
    const simpan = new PenyimpananMemori();
    const g = await masuk(simpan);
    g.tambahHasilBelajar('jangan hilang');
    const s = new Server();
    s.galat = [new GalatApi(401, 'token_tidak_valid', 'x')];
    const p = sinkron(g, s);
    await p.sinkron();
    expect(g.sudahMasuk).toBe(false);
    expect(g.menunggu).toBe(0);
    expect(g.titipan).toBe(1);
    expect(p.sesiBerakhir).toContain('1 kiriman');
    // Akun lain di peramban yang sama tidak melihat dan tidak mengirimnya.
    await g.simpanSesi('t2', 'a2', 'Asia/Jakarta');
    expect(g.menunggu).toBe(0);
    await p.sinkron();
    expect(s.masuk).toHaveLength(0);
    await g.akhiriSesi();
    await g.simpanSesi('t3', 'a1', 'Asia/Jakarta');
    expect([g.menunggu, g.dipulihkan]).toEqual([1, 1]);
    await p.sinkron();
    expect(s.masuk.map((i) => i.isi['teks'])).toEqual(['jangan hilang']);
    expect(p.sesiBerakhir).toBeNull();
  });
  it('dibuang hanya bila pengguna memilihnya', async () => {
    const simpan = new PenyimpananMemori();
    const g = await masuk(simpan);
    g.tambahHasilBelajar('a');
    await g.akhiriSesi(true);
    expect([g.titipan, simpan.antre.size]).toEqual([0, 0]);
  });
  it('Raw akun sebelumnya tidak terlihat akun berikutnya, juga bila tarikannya selesai belakangan', async () => {
    const g = await masuk();
    const s = new Server();
    s.rawnya = { t: ['rahasia akun satu'], t2: ['milik akun dua'] };
    await muatRaw(s, 't');
    expect(rawTersimpan()).toHaveLength(1);
    const terlambat = muatRaw(s, 't', true);
    await g.akhiriSesi();
    await terlambat;
    expect(rawTersimpan()).toBeNull();
    await g.simpanSesi('t2', 'a2', 'Asia/Jakarta');
    expect((await muatRaw(s, 't2')).map((e) => e.teks)).toEqual(['milik akun dua']);
  });
});

describe('penyimpanan', () => {
  it('dua tab: kiriman tab satu selamat walau tab dua menyimpan, dan ikut terkirim dari tab dua', async () => {
    const simpan = new PenyimpananMemori();
    const satu = await masuk(simpan);
    const dua = await masuk(simpan);
    satu.tambahHasilBelajar('dari tab satu');
    await satu.tunggu();
    await new Promise((r) => setTimeout(r, 5)); // urutan antar tab memakai waktu
    await dua.aturAssessment(5, []);
    dua.tambahHasilBelajar('dari tab dua');
    await dua.tunggu();
    expect((await buka(simpan)).data.antrean.map((i) => i.isi['teks'])).toEqual(['dari tab satu', 'dari tab dua']);
    const s = new Server();
    await sinkron(dua, s).sinkron();
    expect(s.masuk).toHaveLength(2);
    await satu.segarkanAntrean();
    expect(satu.menunggu).toBe(0);
  });
  it('gagal membaca tidak pernah menimpa data yang ada', async () => {
    const simpan = new PenyimpananMemori();
    const g = await masuk(simpan);
    g.tambahHasilBelajar('a');
    await g.tunggu();
    const isi = simpan.isi;
    simpan.muat = async () => { throw new Error('rusak sebentar'); };
    await expect(buka(simpan)).rejects.toThrow();
    expect(simpan.isi).toBe(isi);
    expect(simpan.antre.size).toBe(1);
  });
  it('gagal menulis ditandai, dan ditulis lagi begitu bisa', async () => {
    const simpan = new PenyimpananMemori();
    const g = await masuk(simpan);
    const asli = simpan.simpanAntrean.bind(simpan);
    simpan.simpanAntrean = async () => { throw new Error('penuh'); };
    g.tambahHasilBelajar('a');
    await g.tunggu().catch(() => undefined);
    expect(g.gagalSimpan).toBe(true);
    simpan.simpanAntrean = asli;
    g.tambahHasilBelajar('b');
    await g.tunggu();
    expect(g.gagalSimpan).toBe(false);
    expect(simpan.antre.size).toBe(2);
  });
  it('data versi lama: antrean di dalam keadaan dipindah sekali, urutan tetap', async () => {
    const simpan = new PenyimpananMemori();
    const g = await masuk(simpan);
    const item = (id: string) => ({ id, jenis: 'hasil_belajar', dibuat: '', isi: { teks: id } });
    simpan.isi = JSON.stringify({ ...g.data, antrean: [item('satu'), item('dua')], ditolak: [{ item: item('tiga'), kode: 'x', pesan: 'y' }] });
    const baru = await buka(simpan);
    expect(baru.data.antrean.map((i) => i.id)).toEqual(['satu', 'dua']);
    expect(baru.data.ditolak.map((x) => x.item.id)).toEqual(['tiga']);
    baru.tambahHasilBelajar('empat');
    await baru.tunggu();
    expect((await buka(simpan)).data.antrean.map((i) => i.isi['teks'])).toEqual(['satu', 'dua', 'empat']);
  });
});

describe('jawaban server', () => {
  it('duplikat dari yang dulu ditolak masuk daftar ditolak, bukan Terkirim', async () => {
    const g = await masuk();
    g.tambahHasilBelajar('a');
    await g.terapkanHasil([{ id: g.data.antrean[0].id, status: 'duplikat', asliStatus: 'ditolak', kode: 'validasi_gagal', pesan: 'x' }]);
    expect([g.data.terkirim.length, g.data.ditolak.length]).toEqual([0, 1]);
  });
  it('jawaban kedua atas soal yang sama tidak hilang dari riwayat', async () => {
    const g = await masuk();
    g.data.soal.push(soal('s1'));
    g.jawabSoal('s1', 'jawaban panjangku');
    await g.terapkanHasil([{ id: g.data.antrean[0].id, status: 'ditolak', kode: 'soal_sudah_dijawab' }]);
    expect(g.data.ditolak).toHaveLength(0);
    expect(g.data.terkirim[0]).toMatchObject({ status: 'tidak_dipakai' });
    expect(g.data.terkirim[0].item.isi['teks']).toBe('jawaban panjangku');
  });
  it('perubahan yang ditolak dikembalikan lewat tarik ulang penuh', async () => {
    const g = await masuk();
    const topik = { id: 'T', judul: 'T', bidang: [], status: 'antre', dibuat: '', kunci_acak: 0.1 };
    await g.terapkanPeristiwa([{ id: 'p1', jenis: 'topik', waktu: '', data: topik }]);
    g.selesaikanTopik('T', 'catatan');
    const s = new Server();
    s.jawab = (i) => ({ id: i.id, status: 'ditolak', kode: 'validasi_gagal', pesan: 'x' });
    s.halaman = [{ kursor: 'k', adaLagi: false, peristiwa: [{ id: 'k-topik-T', jenis: 'topik', waktu: '', data: topik }], potret: { awal: true, akhir: true } }];
    await sinkron(g, s).sinkron();
    expect(g.data.topik.map((t) => t.status)).toEqual(['antre']);
    expect(g.data.ditolak[0].item.isi['teks']).toBe('catatan');
  });
  it('judul di atas 200 huruf ditolak di perangkat; bidang yang kepanjangan dipotong', async () => {
    const g = await masuk();
    const r = await g.tambahBanyakTopik([{ judul: 'J'.repeat(201), bidang: [], deskripsi: '' }, { judul: 'ok', bidang: ['b'.repeat(80)], deskripsi: '' }]);
    expect(r).toEqual({ ok: 1, tolak: 1 });
    expect(g.data.topik).toHaveLength(1);
    expect(g.data.topik[0].bidang[0]).toHaveLength(BATAS.bidang);
  });
});

describe('tarikan penuh', () => {
  it('yang tidak ada di potret dibuang, yang belum terkirim dipertahankan', async () => {
    const g = await masuk();
    g.data.soal.push(soal('basi'), soal('tetap', 'dijawab'));
    await g.tambahBanyakTopik([{ judul: 'Topik baruku', bidang: [], deskripsi: '' }]);
    await g.terapkanPeristiwa([{ id: 'k-soal-tetap', jenis: 'soal', waktu: '', data: { ...soal('tetap') } }], { awal: true, akhir: false });
    expect(g.data.soal.map((s) => s.id)).toContain('basi');
    await g.terapkanPeristiwa([{ id: 'k-soal-lain', jenis: 'soal', waktu: '', data: { ...soal('lain') } }], { awal: false, akhir: true });
    expect(g.data.soal.map((s) => [s.id, s.status])).toEqual([['tetap', 'antre'], ['lain', 'antre']]);
    expect(g.data.topik.map((t) => t.judul)).toEqual(['Topik baruku']);
  });
  it('potret yang awalnya tidak terlihat tidak membuang apa pun', async () => {
    const g = await masuk();
    g.data.soal.push(soal('a'));
    await g.terapkanPeristiwa([], { awal: false, akhir: true });
    expect(g.data.soal).toHaveLength(1);
  });
  it('paket yang belum ditambahkan tidak terdesak keluar dari Inbox', async () => {
    const g = await masuk();
    const pesan = (i: number, paket = false) => ({ id: 'p' + i, jenis: 'inbox', waktu: '', data: { id: 'i' + i, waktu: new Date(i * 1000).toISOString(), judul: 'j', isi: '', ...(paket ? { paket: { id: 'k', jenis: 'learning_list', jumlah: 3 } } : {}) } });
    await g.terapkanPeristiwa([pesan(0, true), ...Array.from({ length: 80 }, (_, i) => pesan(i + 1))]);
    expect(g.data.inbox).toHaveLength(51);
    expect(g.data.inbox.some((x) => x.paket)).toBe(true);
  });
});

describe('laporan hasil AI', () => {
  it('melapor menyisihkan, membatalkan mengembalikan, dan tidak bisa dua kali', async () => {
    const g = await masuk();
    g.data.soal.push(soal('s1'));
    g.data.hasil.push({ id: 'h1', jenis: 'soal', ref: 's1', judul: 'x', isi: '', waktu: '', status: 'baru' });
    expect(g.laporHasil('soal', 's1', 'kunci_salah', ' ')).toBeNull();
    expect([g.data.soal[0].status, g.data.hasil[0].status]).toEqual(['ditahan', 'dilaporkan']);
    expect(g.data.antrean[0].isi).toEqual({ jenis: 'soal', ref: 's1', masalah: 'kunci_salah' });
    expect(g.laporHasil('soal', 's1')).toBe('sudah_dilaporkan');
    g.batalLapor('soal', 's1');
    expect([g.data.soal[0].status, g.data.hasil[0].status]).toEqual(['antre', 'baru']);
    expect(g.laporHasil('topik', 't', null, 'a'.repeat(501))).toBe('alasan_terlalu_panjang');
  });
});
