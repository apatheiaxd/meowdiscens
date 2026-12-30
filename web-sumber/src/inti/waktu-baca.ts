// Menghitung lama membaca: hanya selama halamannya terlihat, dan berhenti sendiri bila tidak ada gerakan.

/** Lebih lama dari ini tanpa menggulir atau menyentuh dianggap sudah tidak membaca. */
export const DIAM_MS = 5 * 60_000;
/** Dibuka sekilas tidak dihitung membaca. */
export const SEKILAS_DETIK = 5;

export class WaktuBaca {
  /** Satu kali membuka satu berkas; kirimannya selalu jumlah sejauh ini, jadi aman terulang. */
  readonly sesi: string;
  private ms = 0;
  private sampai: number;
  private gerakan: number;
  private jalan = true;

  constructor(now: number, sesi: string = crypto.randomUUID()) {
    this.sesi = sesi;
    this.sampai = now;
    this.gerakan = now;
  }
  private hitung(now: number) {
    if (this.jalan) this.ms += Math.max(0, Math.min(now, this.gerakan + DIAM_MS) - this.sampai);
    this.sampai = Math.max(this.sampai, now);
  }
  /** Menggulir, menyentuh, atau mengetik. */
  gerak(now: number) {
    this.hitung(now);
    this.gerakan = now;
  }
  /** Halamannya disembunyikan: pindah aplikasi, pindah tab, atau HP terkunci. */
  jeda(now: number) {
    this.hitung(now);
    this.jalan = false;
  }
  lanjut(now: number) {
    if (this.jalan) return;
    this.jalan = true;
    this.sampai = now;
    this.gerakan = now;
  }
  detik(now: number): number {
    this.hitung(now);
    return Math.floor(this.ms / 1000);
  }
}

/** "kurang dari 1 menit", "12 menit", "1 jam 5 menit". */
export function tulisLama(detik: number): string {
  const m = Math.floor(detik / 60);
  if (m < 1) return detik > 0 ? 'kurang dari 1 menit' : '0 menit';
  const j = Math.floor(m / 60);
  return [j > 0 ? `${j} jam` : '', m % 60 > 0 ? `${m % 60} menit` : ''].filter(Boolean).join(' ');
}
