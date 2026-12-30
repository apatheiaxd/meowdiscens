import type { KlienApi } from './api';
import { alamatPutar, simpanLetak, type Rekaman } from './audio';

// Satu pemutar untuk seluruh aplikasi: tetap berbunyi saat pindah halaman, dan bisa dikendalikan dari layar kunci HP.

export const LAJU = [1, 1.25, 1.5, 1.75, 2, 0.75] as const;
export const GESER = 15;
const SIMPAN_MS = 30_000;

export interface KeadaanPutar {
  audio: Rekaman | null;
  main: boolean;
  letak: number;
  detik: number;
  laju: number;
  galat: boolean;
}

export class Pemutar {
  private bunyi: HTMLAudioElement | null = null;
  private token = '';
  private simpanLagi = 0;
  private ulang = 0;
  private pendengar = new Set<() => void>();
  keadaan: KeadaanPutar = { audio: null, main: false, letak: 0, detik: 0, laju: 1, galat: false };
  /** Dipanggil saat letak tersimpan, supaya daftarnya ikut berubah. */
  tersimpan: (a: Rekaman) => void = () => undefined;

  constructor(private api: KlienApi, private buat: () => HTMLAudioElement = () => new Audio()) {}

  langganan(f: () => void): () => void {
    this.pendengar.add(f);
    return () => this.pendengar.delete(f);
  }
  private ubah(isi: Partial<KeadaanPutar>): void {
    this.keadaan = { ...this.keadaan, ...isi };
    for (const f of this.pendengar) f();
  }
  private pasang(): HTMLAudioElement {
    if (this.bunyi) return this.bunyi;
    const b = this.buat();
    b.preload = 'metadata';
    b.addEventListener('timeupdate', () => {
      this.ubah({ letak: b.currentTime });
      if (Date.now() >= this.simpanLagi) this.simpan();
    });
    b.addEventListener('durationchange', () => Number.isFinite(b.duration) && b.duration > 0 && this.ubah({ detik: b.duration }));
    b.addEventListener('play', () => this.ubah({ main: true, galat: false }));
    b.addEventListener('pause', () => {
      this.ubah({ main: false });
      this.simpan();
    });
    b.addEventListener('error', () => void this.pulihkan());
    this.bunyi = b;
    this.layarKunci();
    if (typeof window !== 'undefined') window.addEventListener('pagehide', () => this.simpan());
    return b;
  }
  /** Alamat putar berlaku sementara: bila ditolak, diminta sekali lagi dan dilanjutkan dari letak yang sama. */
  private async pulihkan(): Promise<void> {
    const { audio, letak } = this.keadaan;
    if (!audio || !this.bunyi || this.ulang++ >= 2) return this.ubah({ main: false, galat: true });
    await this.buka(audio, letak);
  }
  private async buka(audio: Rekaman, dari: number): Promise<void> {
    const b = this.pasang();
    try {
      const alamat = await alamatPutar(this.api, this.token, audio.id);
      if (this.keadaan.audio?.id !== audio.id) return;
      b.src = alamat;
      b.currentTime = dari;
      b.playbackRate = this.keadaan.laju;
      await b.play();
      this.ulang = 0;
    } catch {
      if (this.keadaan.audio?.id === audio.id && b.paused) this.ubah({ main: false, galat: true });
    }
  }
  async putar(token: string, audio: Rekaman): Promise<void> {
    if (this.keadaan.audio?.id === audio.id && this.bunyi && !this.keadaan.galat) return this.gantian();
    if (this.keadaan.main) this.bunyi?.pause();
    this.token = token;
    this.ulang = 0;
    this.simpanLagi = Date.now() + SIMPAN_MS;
    this.ubah({ audio, letak: audio.letak, detik: audio.detik ?? 0, galat: false });
    this.judulLayarKunci(audio);
    await this.buka(audio, audio.letak);
  }
  async gantian(): Promise<void> {
    if (!this.bunyi) return;
    if (this.bunyi.paused) await this.bunyi.play().catch(() => undefined);
    else this.bunyi.pause();
  }
  ke(letak: number): void {
    if (!this.bunyi) return;
    const ujung = this.keadaan.detik || letak;
    this.bunyi.currentTime = Math.max(0, Math.min(ujung, letak));
    this.ubah({ letak: this.bunyi.currentTime });
  }
  geser(detik: number): void {
    this.ke(this.keadaan.letak + detik);
  }
  gantiLaju(): void {
    const laju = LAJU[(LAJU.indexOf(this.keadaan.laju as (typeof LAJU)[number]) + 1) % LAJU.length]!;
    if (this.bunyi) this.bunyi.playbackRate = laju;
    this.ubah({ laju });
  }
  tutup(): void {
    this.bunyi?.pause();
    this.bunyi?.removeAttribute('src');
    this.ubah({ audio: null, main: false, letak: 0, detik: 0, galat: false });
  }
  private simpan(): void {
    const { audio, letak, detik } = this.keadaan;
    this.simpanLagi = Date.now() + SIMPAN_MS;
    if (!audio || !this.token) return;
    void simpanLetak(this.api, this.token, audio.id, letak, detik || null).then((a) => a && this.tersimpan(a)).catch(() => undefined);
  }
  private layarKunci(): void {
    const s = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    if (!s) return;
    const pasang = (aksi: MediaSessionAction, f: (d: MediaSessionActionDetails) => void) => {
      try {
        s.setActionHandler(aksi, f);
      } catch {
        /* peramban ini tidak mengenal aksi itu */
      }
    };
    pasang('play', () => void this.gantian());
    pasang('pause', () => void this.gantian());
    pasang('seekbackward', () => this.geser(-GESER));
    pasang('seekforward', () => this.geser(GESER));
    pasang('seekto', (d) => typeof d.seekTime === 'number' && this.ke(d.seekTime));
  }
  private judulLayarKunci(a: Rekaman): void {
    if (typeof navigator === 'undefined' || !navigator.mediaSession || typeof MediaMetadata === 'undefined') return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: a.judul, artist: a.pembuat ?? a.asal ?? 'Meowdiscens' });
  }
}
