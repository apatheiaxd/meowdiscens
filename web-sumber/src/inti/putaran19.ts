import type { KlienApi } from './api';
import { pecahSorot } from './kuis';

// Pembaca respons server putaran 19 (kuis, Input Manual, pencarian) dan debat (putaran 4).
// Bentuknya sama dengan HP (app/lib/kuis.dart, manual.dart, debat/debat.dart).

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const daftar = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'object' && x !== null).map(obj) : []);
const teks = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const teksAtauNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const angka = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const angkaAtauNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

// ── Kuis ────────────────────────────────────────────────────────────────────
export interface RingkasKuis {
  tersedia: number;
  dijawab: number;
  benar: number;
  sesi: number;
  rata_jawab_ms: number | null;
  per_bidang: { bidang: string; tersedia: number }[];
  /** #47: bahan urutan Latihan. Server lama tidak mengirimnya. */
  per_jenis: { bidang: string; jenis: string; dijawab: number; benar: number }[];
}
export function ringkasKuisDariJson(j: unknown): RingkasKuis {
  const o = obj(j);
  return {
    tersedia: angka(o['tersedia']),
    dijawab: angka(o['dijawab']),
    benar: angka(o['benar']),
    sesi: angka(o['sesi']),
    rata_jawab_ms: angkaAtauNull(o['rata_jawab_ms']),
    per_bidang: daftar(o['per_bidang']).map((b) => ({ bidang: teks(b['bidang']), tersedia: angka(b['tersedia']) })),
    per_jenis: daftar(o['per_jenis']).map((b) => ({ bidang: teks(b['bidang'], 'umum'), jenis: teks(b['jenis']), dijawab: angka(b['dijawab']), benar: angka(b['benar']) })),
  };
}

export interface SoalRiwayatKuis {
  no: number;
  pertanyaan: string;
  jenis: string;
  status: string;
  bidang: string | null;
  dipilih: string | null;
  kunci: string | null;
  pilihan: Record<string, string>;
  benar: boolean | null;
  durasi_ms: number | null;
}
export interface RiwayatSesiKuis {
  id: string;
  mulai: string;
  ditampilkan: number;
  dijawab: number;
  benar: number;
  salah: number;
  tidak_dijawab: number;
  tidak_sah: number;
  total_ms: number;
  rata_jawab_ms: number | null;
  soal: SoalRiwayatKuis[];
}
export function riwayatKuisDariJson(j: unknown): { sesi: RiwayatSesiKuis[]; kursor: string | null } {
  const o = obj(j);
  return {
    sesi: daftar(o['sesi']).map((s) => ({
      id: teks(s['id']),
      mulai: teks(s['mulai']),
      ditampilkan: angka(s['ditampilkan']),
      dijawab: angka(s['dijawab']),
      benar: angka(s['benar']),
      salah: angka(s['salah']),
      tidak_dijawab: angka(s['tidak_dijawab']),
      tidak_sah: angka(s['tidak_sah']),
      total_ms: angka(s['total_ms']),
      rata_jawab_ms: angkaAtauNull(s['rata_jawab_ms']),
      soal: daftar(s['soal']).map((q) => ({
        no: angka(q['no']),
        pertanyaan: teks(q['pertanyaan']),
        jenis: teks(q['jenis_assessment']),
        status: teks(q['status']),
        bidang: teksAtauNull(q['bidang']),
        dipilih: teksAtauNull(q['dipilih']),
        kunci: teksAtauNull(q['kunci']),
        pilihan: Object.fromEntries(Object.entries(obj(q['pilihan'])).map(([k, v]) => [k, String(v ?? '')])),
        benar: typeof q['benar'] === 'boolean' ? q['benar'] : null,
        durasi_ms: angkaAtauNull(q['durasi_ms']),
      })),
    })),
    kursor: o['ada_lagi'] === true ? teksAtauNull(o['kursor']) : null,
  };
}

export const ambilRingkasKuis = async (api: KlienApi, token: string) => ringkasKuisDariJson(await api.json('GET', '/kuis/ringkas', token));
export const ambilRiwayatKuis = async (api: KlienApi, token: string, kursor: string | null) =>
  riwayatKuisDariJson(await api.json('GET', '/kuis/sesi', token, { query: { batas: '20', ...(kursor ? { kursor } : {}) } }));

// ── Input Manual ────────────────────────────────────────────────────────────
export const BATAS_MANUAL_BYTE = 1024 * 1024;
export const ukuranByte = (s: string): number => new TextEncoder().encode(s).length;
export function formatUkuran(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

export interface TopikManual {
  no: number;
  judul: string;
  deskripsi: string | null;
  bidang: string[];
  kategori: string | null;
  /** baru | mirip | sudah_ada | ... */
  status: string;
  mirip_dengan: string | null;
  dari_model: boolean;
}
export interface MateriManual {
  id: string;
  dibuat: string;
  /** masuk | antre | proses | menunggu | siap | ditambahkan | batal | gagal */
  status: string;
  ukuran: number;
  proses: { selesai: number; total: number } | null;
  topik: TopikManual[];
  ringkas: Record<string, number>;
  ditolak: Record<string, number>;
}
const petaAngka = (v: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(obj(v)).filter(([, x]) => typeof x === 'number') as [string, number][]);

export function materiDariJson(j: unknown): MateriManual {
  const o = obj(j);
  const p = obj(o['proses']);
  const h = obj(o['hasil']);
  return {
    id: teks(o['id']),
    dibuat: teks(o['dibuat']),
    status: teks(o['status'], 'masuk'),
    ukuran: angka(o['ukuran']),
    proses: Object.keys(p).length === 0 ? null : { selesai: angka(p['selesai']), total: angka(p['total']) },
    topik: daftar(h['topik']).map((t) => ({
      no: angka(t['no']),
      judul: teks(t['judul']),
      deskripsi: teksAtauNull(t['deskripsi']),
      bidang: strs(t['bidang']),
      kategori: teksAtauNull(t['kategori']),
      status: teks(t['status'], 'baru'),
      mirip_dengan: teksAtauNull(t['mirip_dengan']),
      dari_model: t['dari_model'] === true,
    })),
    ringkas: petaAngka(h['ringkas']),
    ditolak: petaAngka(h['ditolak']),
  };
}
export const materiMenunggu = (m: MateriManual): boolean => ['masuk', 'antre', 'proses', 'menunggu'].includes(m.status);
export const NAMA_STATUS_MANUAL: Record<string, string> = {
  masuk: 'Masuk',
  antre: 'Menunggu giliran',
  proses: 'Sedang dibaca',
  menunggu: 'Menunggu AI',
  siap: 'Siap ditinjau',
  ditambahkan: 'Sudah ditambahkan',
  batal: 'Dibatalkan',
  gagal: 'Gagal',
};

export const manual = {
  daftar: async (api: KlienApi, token: string) => daftar((await api.json('GET', '/manual', token))['materi']).map(materiDariJson),
  kirim: async (api: KlienApi, token: string, isi: string) => {
    const m = await api.json('POST', '/manual', token, { badan: { teks: isi }, batasMs: 180000 });
    return materiDariJson(await api.json('POST', `/manual/${encodeURIComponent(teks(m['id']))}/analisis`, token, { badan: {} }));
  },
  ambil: async (api: KlienApi, token: string, id: string) => materiDariJson(await api.json('GET', `/manual/${encodeURIComponent(id)}`, token)),
  batal: async (api: KlienApi, token: string, id: string) => {
    await api.json('POST', `/manual/${encodeURIComponent(id)}/batal`, token, { badan: {} });
  },
  tambahkan: (api: KlienApi, token: string, id: string, pilih?: number[]) =>
    api.json('POST', `/manual/${encodeURIComponent(id)}/tambahkan`, token, { badan: pilih ? { pilih } : {} }),
};

// ── Pencarian ───────────────────────────────────────────────────────────────
export type Potongan = { teks: string; tebal: boolean }[];
export interface HasilCari {
  id: string;
  ruang: string;
  judul: string | null;
  judul_sorot: Potongan;
  potongan: Potongan;
  bidang: string[];
  waktu: string;
}
export const RUANG_CARI = ['topik', 'raw', 'polished'] as const;
export type RuangCari = (typeof RUANG_CARI)[number];

function hasilDariJson(h: Obj): HasilCari {
  return {
    id: teks(h['id']),
    ruang: teks(h['ruang']),
    judul: teksAtauNull(h['judul']),
    judul_sorot: pecahSorot(teks(h['judul_sorot'], teks(h['judul']))),
    potongan: pecahSorot(teks(h['potongan'])),
    bidang: strs(h['bidang']),
    waktu: teks(h['waktu']),
  };
}

export async function cariSemua(api: KlienApi, token: string, q: string): Promise<Record<RuangCari, { hasil: HasilCari[]; ada_lagi: boolean }>> {
  const k = obj((await api.json('GET', '/cari', token, { query: { q, ruang: 'semua', batas: '10' } }))['kelompok']);
  const satu = (r: RuangCari) => ({ hasil: daftar(obj(k[r])['hasil']).map(hasilDariJson), ada_lagi: obj(k[r])['ada_lagi'] === true });
  return { topik: satu('topik'), raw: satu('raw'), polished: satu('polished') };
}
export async function cariRuang(api: KlienApi, token: string, q: string, ruang: RuangCari, kursor: string | null) {
  const r = await api.json('GET', '/cari', token, { query: { q, ruang, batas: '20', ...(kursor ? { kursor } : {}) } });
  return { hasil: daftar(r['hasil']).map(hasilDariJson), kursor: r['ada_lagi'] === true ? teksAtauNull(r['kursor']) : null };
}

// ── Debat ───────────────────────────────────────────────────────────────────
export const FORMAT_DEBAT = {
  pro_kontra: { nama: 'Pro dan Kontra', pendukung: 'pro', penentang: 'kontra' },
  parlemen: { nama: 'Parlemen', pendukung: 'pemerintah', penentang: 'oposisi' },
} as const;
export type FormatDebat = keyof typeof FORMAT_DEBAT;
export const NAMA_PERAN: Record<string, string> = { pro: 'Pro', kontra: 'Kontra', pemerintah: 'Pemerintah', oposisi: 'Oposisi' };
export const PILIHAN_DURASI: [number, string][] = [
  [60, '1 menit'],
  [120, '2 menit'],
  [180, '3 menit'],
  [300, '5 menit'],
  [0, 'Tanpa batas'],
];

export interface GiliranDebat {
  no: number;
  pihak: 'pengguna' | 'cecilia' | string;
  teks: string;
  waktu: string | null;
  terlewat: boolean;
}
export interface SesiDebat {
  id: string;
  mosi: string;
  format: FormatDebat;
  peran_pengguna: string;
  peran_lawan: string;
  durasi_detik: number;
  status: 'berjalan' | 'selesai' | 'tidak_selesai' | string;
  giliran_sekarang: string;
  pemenang: string | null;
  sebab: string | null;
  ringkasan: string | null;
  batas_waktu: string | null;
  giliran: GiliranDebat[];
}
export function sesiDebatDariJson(j: unknown): SesiDebat {
  const o = obj(j);
  const f: FormatDebat = o['format'] === 'parlemen' ? 'parlemen' : 'pro_kontra';
  return {
    id: teks(o['id']),
    mosi: teks(o['mosi']),
    format: f,
    peran_pengguna: teks(o['peran_pengguna'], FORMAT_DEBAT[f].pendukung),
    peran_lawan: teks(o['peran_lawan'], FORMAT_DEBAT[f].penentang),
    durasi_detik: angka(o['durasi_detik']),
    status: teks(o['status'], 'berjalan'),
    giliran_sekarang: teks(o['giliran_sekarang'], 'pengguna'),
    pemenang: teksAtauNull(o['pemenang']),
    sebab: teksAtauNull(o['sebab']),
    ringkasan: teksAtauNull(o['ringkasan']),
    batas_waktu: teksAtauNull(o['batas_waktu']),
    giliran: daftar(o['giliran']).map((g) => ({
      no: angka(g['no']),
      pihak: teks(g['pihak'], 'cecilia'),
      teks: teks(g['teks']),
      waktu: teksAtauNull(g['waktu']),
      terlewat: g['terlewat'] === true,
    })),
  };
}
export function hasilDebat(s: SesiDebat): string {
  if (s.status === 'berjalan') return 'Sedang berjalan';
  if (s.status === 'tidak_selesai') return s.sebab === 'kedaluwarsa' ? 'Tidak selesai (diam 24 jam)' : 'Tidak selesai (batas giliran tercapai)';
  switch (s.sebab) {
    case 'pengguna_menyerah':
      return 'AI menang (kamu menyerah)';
    case 'cecilia_menyerah':
      return 'Kamu menang (AI menyerah)';
    case 'pengguna_terlambat':
      return 'AI menang (dua giliranmu terlewat)';
    case 'cecilia_terlambat':
      return 'Kamu menang (dua giliran AI terlewat)';
    default:
      return s.pemenang === 'pengguna' ? 'Kamu menang' : s.pemenang === 'cecilia' ? 'AI menang' : 'Selesai';
  }
}

const BATAS_DEBAT = 90000;
export const debat = {
  mulai: async (api: KlienApi, token: string, p: { mosi: string; format: FormatDebat; peran: string; durasi_detik: number }) =>
    sesiDebatDariJson(await api.json('POST', '/debat', token, { badan: { lawan: 'cecilia', ...p, mosi: p.mosi.trim() }, batasMs: BATAS_DEBAT })),
  giliran: async (api: KlienApi, token: string, id: string, isi: string | null) =>
    sesiDebatDariJson(
      await api.json('POST', `/debat/${encodeURIComponent(id)}/giliran`, token, { badan: isi === null ? { lewati: true } : { teks: isi }, batasMs: BATAS_DEBAT }),
    ),
  menyerah: async (api: KlienApi, token: string, id: string) =>
    sesiDebatDariJson(await api.json('POST', `/debat/${encodeURIComponent(id)}/menyerah`, token, { badan: {}, batasMs: BATAS_DEBAT })),
  ambil: async (api: KlienApi, token: string, id: string) => sesiDebatDariJson(await api.json('GET', `/debat/${encodeURIComponent(id)}`, token)),
  daftar: async (api: KlienApi, token: string) => daftar((await api.json('GET', '/debat', token))['sesi']).map(sesiDebatDariJson),
};
