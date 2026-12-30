import type { KlienApi } from './api';

// Tur panduan (#52): isinya data dari server, hanya yang sudah diterbitkan. Selama kosong, tidak ada tombol "?", tur, atau menu Panduan.

export interface LangkahTur {
  id: string;
  halaman: string;
  versi: number;
  /** 1 sampai 5 = tur pertama; null = hanya lewat tombol "?" dan Panduan. */
  awal: number | null;
  judul: string;
  fungsi: string;
  cara: string;
  manfaat: string;
}
export type SudahDilihat = Record<string, number>;

const WAJIB = ['id', 'halaman', 'judul', 'fungsi', 'cara', 'manfaat'] as const;
export function turDariJson(j: unknown): LangkahTur[] {
  const daftar = typeof j === 'object' && j !== null ? (j as { langkah?: unknown }).langkah : null;
  if (!Array.isArray(daftar)) return [];
  return daftar
    .filter((l): l is Record<string, unknown> => typeof l === 'object' && l !== null)
    .filter((l) => WAJIB.every((k) => typeof l[k] === 'string' && l[k] !== ''))
    .map((l) => ({
      ...(Object.fromEntries(WAJIB.map((k) => [k, l[k]])) as Pick<LangkahTur, (typeof WAJIB)[number]>),
      versi: typeof l['versi'] === 'number' ? l['versi'] : 1,
      awal: typeof l['awal'] === 'number' ? l['awal'] : null,
    }));
}

/** Tur pertama: hanya untuk yang belum pernah melihat atau melewati tur di perangkat ini. */
export function turPertama(semua: readonly LangkahTur[], dilihat: SudahDilihat): LangkahTur[] {
  if (Object.keys(dilihat).length > 0) return [];
  return semua.filter((l) => l.awal !== null).sort((a, b) => a.awal! - b.awal!);
}

/** Langkah yang baru atau diperbarui sesudah tur terakhir. */
export function turBaru(semua: readonly LangkahTur[], dilihat: SudahDilihat): LangkahTur[] {
  if (Object.keys(dilihat).length === 0) return [];
  return semua.filter((l) => (dilihat[l.id] ?? 0) < l.versi);
}

export const ambilTur = async (api: KlienApi, token: string): Promise<LangkahTur[]> => turDariJson(await api.json('GET', '/tur', token));
