import type { KlienApi } from './api';
import type { AturSemangat } from './model';

// Penyemangat harian (#53): satu kalimat per hari dari server, tanpa AI. Kosong selama belum ada yang diterbitkan.

export interface Semangat {
  /** YYYY-MM-DD menurut zona waktu akun. */
  hari: string;
  id: string;
  teks: string;
}

export function semangatDariJson(j: unknown): Semangat | null {
  const h = typeof j === 'object' && j !== null ? (j as { harian?: unknown }).harian : null;
  const x = Array.isArray(h) ? (h[0] as Record<string, unknown> | undefined) : undefined;
  if (!x || typeof x['hari'] !== 'string' || typeof x['id'] !== 'string' || typeof x['teks'] !== 'string' || x['teks'] === '') return null;
  return { hari: x['hari'], id: x['id'], teks: x['teks'] };
}

export const ambilSemangat = async (api: KlienApi, token: string, sembunyi: readonly string[]): Promise<Semangat | null> =>
  semangatDariJson(await api.json('GET', '/afirmasi', token, { query: { hari: '1', ...(sembunyi.length > 0 ? { sembunyi: sembunyi.join(',') } : {}) } }));

/** Tampil sekali sehari: hilang sesudah ditutup sampai harinya berganti, dan tidak pernah tampil bila dimatikan. */
export const semangatTampil = (s: Semangat | null, a: AturSemangat): boolean => s !== null && !a.mati && a.ditutup !== s.hari && !a.sembunyi.includes(s.id);
