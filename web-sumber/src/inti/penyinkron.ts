import { BATAS } from './aturan';
import { GalatApi, type KlienApi } from './api';
import type { Gudang } from './gudang';

type Pendengar = () => void;
/** Penjaga supaya dua tab tidak mengirim bersamaan; undefined = tidak kebagian giliran. */
export type Kunci = <T>(f: () => Promise<T>) => Promise<T | undefined>;

const kunciPeramban: Kunci = (f) => {
  const l = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!l) return f();
  return l.request('meowdiscens-kirim', { ifAvailable: true }, (k) => (k ? f() : undefined)) as ReturnType<typeof f>;
};

/**
 * Menguras antrean kirim lalu menarik pembaruan. Urutan SELALU kirim dulu, baru tarik.
 * Aman diulang: kegagalan jaringan tidak menghilangkan apa pun dari antrean.
 */
export class Penyinkron {
  terhubung = false;
  sudahCoba = false;
  sedang = false;
  perluPerbarui = false;
  sesiBerakhir: string | null = null;
  tungguDetik: number | null = null;
  /** Server terjangkau tetapi kiriman tidak bergerak (kode galatnya); null = lancar. */
  tertahan: string | null = null;

  private pendengar = new Set<Pendengar>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ulang = false;
  private susulan: ReturnType<typeof setTimeout> | null = null;
  private lepas: (() => void) | null = null;
  private antreanTerakhir = 0;

  constructor(
    readonly gudang: Gudang,
    readonly api: KlienApi,
    private readonly jedaMs = 30000,
    private readonly kunci: Kunci = kunciPeramban,
    private readonly jedaSusulMs = 1500,
  ) {}

  langgan(f: Pendengar): () => void {
    this.pendengar.add(f);
    return () => this.pendengar.delete(f);
  }
  private beri(): void {
    for (const f of [...this.pendengar]) f();
  }

  mulaiOtomatis(): void {
    this.berhenti();
    this.timer = setInterval(() => void this.denyut(), this.jedaMs);
    this.antreanTerakhir = this.gudang.data.antrean.length;
    this.lepas = this.gudang.langgan(() => this.susulkan());
    void this.denyut();
  }

  berhenti(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.susulan !== null) clearTimeout(this.susulan);
    this.susulan = null;
    this.lepas?.();
    this.lepas = null;
  }

  /** Kiriman baru berangkat sesudah jeda singkat (beberapa ketukan jadi satu kiriman), bukan menunggu denyut 30 detik. */
  private susulkan(): void {
    const n = this.gudang.data.antrean.length;
    const bertambah = n > this.antreanTerakhir;
    this.antreanTerakhir = n;
    if (!bertambah || !this.terhubung || this.tungguDetik !== null || this.susulan !== null) return;
    this.susulan = setTimeout(() => {
      this.susulan = null;
      void this.sinkron();
    }, this.jedaSusulMs);
  }

  /** Peramban memberi tahu sambungan putus: katakan sekarang, jangan menunggu denyut berikutnya. */
  tandaiLuring(): void {
    if (this.sudahCoba && !this.terhubung) return;
    this.sudahCoba = true;
    this.terhubung = false;
    this.beri();
  }

  async denyut(): Promise<void> {
    const sebelum = this.terhubung;
    await this.periksaSehat();
    if (this.terhubung && this.gudang.sudahMasuk) await this.sinkron();
    else if (this.terhubung && !sebelum) this.beri();
  }

  async periksaSehat(): Promise<void> {
    const ai = this.api.ai;
    const ok = await this.api.sehat();
    if (ok === this.terhubung && this.sudahCoba && ai === this.api.ai) return;
    this.sudahCoba = true;
    this.terhubung = ok;
    this.beri();
  }

  async sinkron(): Promise<void> {
    if (!this.gudang.sudahMasuk) return;
    if (this.sedang) {
      this.ulang = true;
      return;
    }
    this.sedang = true;
    this.beri();
    try {
      do {
        this.ulang = false;
        // Kiriman yang tertahan tidak boleh ikut menahan penarikan.
        await this.kunci(async () => {
          await this.gudang.segarkanAntrean();
          try {
            await this.kirimSemua();
          } catch (e) {
            if (!(e instanceof GalatApi && e.galatServer)) throw e;
            this.tertahan = e.kode;
          }
        });
        await this.tarikSemua();
      } while (this.ulang && this.gudang.sudahMasuk);
      this.terhubung = true;
      this.sudahCoba = true;
      this.tungguDetik = null;
      this.sesiBerakhir = null;
    } catch (e) {
      // Galat selain jawaban server (mis. penyimpanan peramban penuh) sudah ditandai gudang; jangan menghentikan jadwal.
      if (e instanceof GalatApi) await this.tangani(e);
    } finally {
      this.sedang = false;
      this.beri();
    }
  }

  private async kirimSemua(): Promise<void> {
    let n: number = BATAS.itemKirim;
    let byte: number = BATAS.byteKirim;
    this.tertahan = null;
    for (let putaran = 0; putaran < 10000; putaran++) {
      const kepala = this.gudang.kepalaAntrean(n, byte);
      if (kepala.length === 0) return;
      const token = this.gudang.tokenAktif;
      if (token === null) return;
      const sebelum = this.gudang.data.antrean.length;
      let hasil;
      try {
        hasil = await this.api.kirim(token, kepala);
      } catch (e) {
        // Bungkusan ini sendiri yang tidak bisa diterima: perkecil sampai ketemu butirnya, lalu sisihkan butir itu.
        if (!(e instanceof GalatApi) || ![400, 413, 422].includes(e.status)) throw e;
        if (kepala.length > 1) {
          n = Math.floor(kepala.length / 2);
          byte = Math.max(1, Math.floor(byte / 2));
          continue;
        }
        const besar = e.status === 413;
        await this.gudang.tolakSendiri(kepala[0].id, besar ? 'terlalu_besar' : e.kode, besar ? 'Terlalu besar untuk dikirim (batas 256 KB). Salin teksnya, lalu kirim lagi dalam beberapa bagian.' : e.message);
        n = BATAS.itemKirim;
        byte = BATAS.byteKirim;
        continue;
      }
      await this.gudang.terapkanHasil(hasil);
      if (this.gudang.data.antrean.length >= sebelum) {
        this.tertahan = 'tanpa_kemajuan'; // jangan berputar; dicoba lagi pada denyut berikutnya
        return;
      }
    }
  }

  private async tarikSemua(): Promise<void> {
    let sudahKedaluwarsa = false;
    for (let halaman = 0; halaman < 100000; halaman++) {
      const token = this.gudang.tokenAktif;
      if (token === null) return;
      let h;
      try {
        h = await this.api.tarik(token, this.gudang.data.kursor);
      } catch (e) {
        if (e instanceof GalatApi && e.status === 410 && e.kode === 'kursor_kedaluwarsa' && !sudahKedaluwarsa) {
          sudahKedaluwarsa = true;
          await this.gudang.setKursor(null);
          continue;
        }
        throw e;
      }
      await this.gudang.terapkanPeristiwa(h.peristiwa, h.potret);
      await this.gudang.setKursor(h.kursor === '' ? null : h.kursor);
      if (!h.adaLagi) return;
    }
  }

  private async tangani(e: GalatApi): Promise<void> {
    if (e.tidakTerhubung) {
      this.terhubung = false;
      this.sudahCoba = true;
      return;
    }
    this.terhubung = true;
    this.sudahCoba = true;
    if (e.galatServer) {
      this.tertahan = e.kode;
      return;
    }
    if (e.status === 401 && (e.kode === 'token_tidak_valid' || e.kode === 'perangkat_dicabut')) {
      const sebab = e.kode === 'perangkat_dicabut' ? 'Perangkat ini dicabut dari akun.' : 'Sesi tidak berlaku lagi.';
      const n = this.gudang.menunggu;
      this.sesiBerakhir = `${sebab} Masuk lagi untuk melanjutkan.${n > 0 ? ` ${n} kiriman yang belum sampai disimpan dan dikirim sesudah kamu masuk.` : ''}`;
      await this.gudang.akhiriSesi();
      return;
    }
    if (e.status === 426) {
      this.perluPerbarui = true;
      return;
    }
    if (e.status === 429) this.tungguDetik = e.ulangSetelahDetik;
    this.tertahan = e.kode;
  }
}
