import { describe, expect, it, vi } from 'vitest';
import { audioDariJson, golonganAudio, jam, susunAudio, type Rekaman } from './audio';
import { Pemutar } from './pemutar';

const buat = (id: string, isi: Partial<Rekaman> = {}): Rekaman => ({ id, judul: id, pembuat: null, asal: null, tautan: null, ukuran: 1, keadaan: 'siap', sebab: null, detik: 100, letak: 0, selesai: false, didengar: null, ...isi });

describe('daftar audio', () => {
  it('membuang baris yang tidak lengkap', () => {
    expect(audioDariJson({ id: 'a1', keadaan: 'aneh' })).toBeNull();
    expect(audioDariJson({ keadaan: 'siap' })).toBeNull();
    expect(audioDariJson({ id: 'a1', judul: 'X', keadaan: 'siap', letak: -4, selesai: '2026-12-29' })).toMatchObject({ letak: 0, selesai: true, detik: null });
  });
  it('yang sedang didengar paling atas, terakhir didengar lebih dulu', () => {
    const isi = [buat('selesai', { selesai: true }), buat('belum'), buat('lama', { letak: 5, didengar: '2026-12-01' }), buat('unduh', { keadaan: 'unduh' }), buat('baru', { letak: 9, selesai: true, didengar: '2026-12-28' })];
    expect(susunAudio(isi, 'semua', '').map((a) => a.id)).toEqual(['baru', 'lama', 'unduh', 'belum', 'selesai']);
    expect(golonganAudio(isi[4]!)).toBe('sedang');
    expect(susunAudio(isi, 'belum', '').map((a) => a.id)).toEqual(['belum']);
  });
  it('mencari di judul, pembuat, dan asal tanpa peduli aksen', () => {
    const isi = [buat('1', { judul: 'Café Pagi', pembuat: 'Budi' }), buat('2', { judul: 'Rapat', asal: 'suara.contoh' })];
    expect(susunAudio(isi, 'semua', 'cafe budi').map((a) => a.id)).toEqual(['1']);
    expect(susunAudio(isi, 'semua', 'contoh').map((a) => a.id)).toEqual(['2']);
  });
  it('menulis waktu', () => expect([0, 65, 3725].map(jam)).toEqual(['0:00', '1:05', '1:02:05']));
});

class BunyiPalsu extends EventTarget {
  currentTime = 0;
  duration = 200;
  playbackRate = 1;
  paused = true;
  src = '';
  preload = '';
  removeAttribute = vi.fn();
  play = async () => {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
  };
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

describe('pemutar', () => {
  function siapkan() {
    const kirim: { jalur: string; badan: unknown }[] = [];
    const api = { json: async (_m: string, jalur: string, _t: string, o?: { badan?: unknown }) => { kirim.push({ jalur, badan: o?.badan }); return jalur.endsWith('/putar') ? { alamat: `/x${kirim.length}` } : { audio: null }; } };
    const bunyi = new BunyiPalsu();
    return { kirim, bunyi, p: new Pemutar(api as never, () => bunyi as unknown as HTMLAudioElement) };
  }
  it('melanjutkan dari letak terakhir dan menyimpannya saat dijeda', async () => {
    const { p, bunyi, kirim } = siapkan();
    await p.putar('t', buat('a1', { letak: 42 }));
    expect([bunyi.currentTime, bunyi.src, p.keadaan.main]).toEqual([42, '/x1', true]);
    bunyi.currentTime = 50;
    bunyi.dispatchEvent(new Event('timeupdate'));
    await p.putar('t', buat('a1'));
    expect(p.keadaan.main).toBe(false);
    expect(kirim.at(-1)).toEqual({ jalur: '/audio/a1/letak', badan: { letak: 50, detik: 100 } });
  });
  it('geser tidak melewati ujung, dan kecepatan berputar', async () => {
    const { p, bunyi } = siapkan();
    await p.putar('t', buat('a1'));
    p.geser(-15);
    expect(bunyi.currentTime).toBe(0);
    p.ke(999);
    expect(bunyi.currentTime).toBe(100);
    p.gantiLaju();
    expect([p.keadaan.laju, bunyi.playbackRate]).toEqual([1.25, 1.25]);
  });
  it('alamat yang kedaluwarsa diminta lagi, dua kali saja', async () => {
    const { p, bunyi, kirim } = siapkan();
    bunyi.play = async () => { throw new Error('ditolak'); };
    await p.putar('t', buat('a1', { letak: 7 }));
    for (let i = 0; i < 4; i++) { bunyi.dispatchEvent(new Event('error')); await new Promise((r) => setTimeout(r)); }
    expect(kirim.filter((k) => k.jalur.endsWith('/putar')).length).toBe(3);
    expect(p.keadaan.galat).toBe(true);
    expect(bunyi.currentTime).toBe(7);
  });
});
