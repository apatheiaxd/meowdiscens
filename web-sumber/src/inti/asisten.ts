import { GalatApi, type KlienApi } from './api';

export interface Rujukan {
  jenis: 'bacaan' | 'audio' | 'topik' | 'raw' | 'polished';
  id: string;
  judul: string;
}
export interface Pesan {
  dari: 'aku' | 'ai';
  teks: string;
  halaman?: string | null;
  rujuk?: Rujukan[];
  /** Petunjuknya tidak punya jawabannya: pertanyaannya bisa dilaporkan. */
  lapor?: boolean;
}
const teks = (v: unknown) => (typeof v === 'string' ? v : '');

/** Obrolan hanya hidup di layar; yang dikirim beberapa pesan terakhir. Gagal apa pun selain jatah = AI offline. */
export async function tanyaAsisten(api: KlienApi, token: string, obrolan: readonly Pesan[], halaman: string): Promise<Pesan> {
  try {
    const j = await api.json('POST', '/tanya', token, { badan: { pesan: obrolan.slice(-6).map(({ dari, teks: t }) => ({ dari, teks: t })), halaman }, batasMs: 120000 });
    const rujuk = (Array.isArray(j['rujuk']) ? j['rujuk'] : []).map((r) => r as Record<string, unknown>).filter((r) => teks(r['id']) !== '' && teks(r['judul']) !== '');
    return { dari: 'ai', teks: teks(j['jawab']), halaman: teks(j['halaman']) || null, rujuk: rujuk.map((r) => ({ jenis: teks(r['jenis']) as Rujukan['jenis'], id: teks(r['id']), judul: teks(r['judul']) })), lapor: j['lapor'] === true };
  } catch (e) {
    return { dari: 'ai', teks: e instanceof GalatApi && e.kode === 'jatah_habis' ? e.message : 'AI sedang offline' };
  }
}
