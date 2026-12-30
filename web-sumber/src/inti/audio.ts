import { kirimPotong } from './bacaan';
import type { KlienApi } from './api';

// Halaman Audio: daftar, unggah, minta unduh dari tautan, dan letak terakhir didengar.

export interface Rekaman {
  id: string;
  judul: string;
  pembuat: string | null;
  /** Nama situs asalnya; null = dari perangkat. */
  asal: string | null;
  tautan: string | null;
  ukuran: number;
  keadaan: 'unduh' | 'siap' | 'gagal';
  sebab: string | null;
  detik: number | null;
  letak: number;
  selesai: boolean;
  didengar: string | null;
}
export interface DaftarAudio {
  audio: Rekaman[];
  terpakai: number;
  batas: number;
}
/** Urut seperti tampilnya: yang sedang didengar paling atas. */
export const GOLONGAN_AUDIO = ['sedang', 'proses', 'belum', 'selesai'] as const;
export type GolonganAudio = (typeof GOLONGAN_AUDIO)[number];
export const SARING_AUDIO = ['semua', ...GOLONGAN_AUDIO] as const;
export type SaringAudio = (typeof SARING_AUDIO)[number];

const KEADAAN = new Set<string>(['unduh', 'siap', 'gagal']);
const teks = (v: unknown): string => (typeof v === 'string' ? v : '');
const teksAtauNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const angka = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const objek = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function audioDariJson(v: unknown): Rekaman | null {
  const o = objek(v);
  const k = teks(o['keadaan']);
  if (teks(o['id']) === '' || !KEADAAN.has(k)) return null;
  return {
    id: teks(o['id']),
    judul: teks(o['judul']),
    pembuat: teksAtauNull(o['pembuat']),
    asal: teksAtauNull(o['asal']),
    tautan: teksAtauNull(o['tautan']),
    ukuran: angka(o['ukuran']),
    keadaan: k as Rekaman['keadaan'],
    sebab: teksAtauNull(o['sebab']),
    detik: angka(o['detik']) || null,
    letak: Math.max(0, angka(o['letak'])),
    selesai: teksAtauNull(o['selesai']) !== null,
    didengar: teksAtauNull(o['didengar']),
  };
}
export function golonganAudio(a: Rekaman): GolonganAudio {
  if (a.keadaan !== 'siap') return 'proses';
  if (a.letak > 0) return 'sedang';
  return a.selesai ? 'selesai' : 'belum';
}
const datar = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Yang cocok dengan kata cari, urut golongan; di dalam golongan, yang terakhir didengar lebih dulu. */
export function susunAudio(isi: readonly Rekaman[], saring: SaringAudio, cari: string): Rekaman[] {
  const kata = datar(cari).split(/\s+/).filter(Boolean);
  return isi
    .filter((a) => (saring === 'semua' || golonganAudio(a) === saring) && kata.every((k) => datar(`${a.judul} ${a.pembuat ?? ''} ${a.asal ?? ''}`).includes(k)))
    .map((a, i) => ({ a, i, g: GOLONGAN_AUDIO.indexOf(golonganAudio(a)) }))
    .sort((x, y) => x.g - y.g || (x.g === 0 ? teks(y.a.didengar).localeCompare(teks(x.a.didengar)) : 0) || x.i - y.i)
    .map((x) => x.a);
}
/** 65 → "1:05"; 3725 → "1:02:05". */
export function jam(detik: number): string {
  const n = Math.max(0, Math.floor(detik));
  const dua = (x: number) => String(x).padStart(2, '0');
  const j = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  return j > 0 ? `${j}:${dua(m)}:${dua(n % 60)}` : `${m}:${dua(n % 60)}`;
}

const satu = async (r: Promise<Record<string, unknown>>) => audioDariJson((await r)['audio']);
export async function ambilAudio(api: KlienApi, token: string): Promise<DaftarAudio> {
  const j = await api.json('GET', '/audio', token);
  return { audio: (Array.isArray(j['audio']) ? j['audio'] : []).map(audioDariJson).filter((a): a is Rekaman => a !== null), terpakai: angka(j['terpakai']), batas: angka(objek(j['batas'])['akun']) };
}
export const mintaUnduh = (api: KlienApi, token: string, tautan: string) => satu(api.json('POST', '/audio', token, { badan: { tautan } }));
export const namaiAudio = (api: KlienApi, token: string, id: string, judul: string) => satu(api.json('POST', `/audio/${id}`, token, { badan: { judul } }));
export const hapusAudio = (api: KlienApi, token: string, id: string) => api.json('DELETE', `/audio/${id}`, token);
export const kirimAudio = async (api: KlienApi, token: string, f: File, maju: (bagian: number) => void): Promise<Rekaman | null> => audioDariJson((await kirimPotong(api, token, '/audio', f, maju))['audio']);
export const simpanLetak = (api: KlienApi, token: string, id: string, letak: number, detik: number | null) => satu(api.json('POST', `/audio/${id}/letak`, token, { badan: { letak, ...(detik ? { detik } : {}) }, tahan: true }));
/** Alamat sementara untuk pemutar peramban, yang tidak bisa mengirim kunci masuk. */
export const alamatPutar = async (api: KlienApi, token: string, id: string): Promise<string> => teks((await api.json('POST', `/audio/${id}/putar`, token, { badan: {} }))['alamat']);
