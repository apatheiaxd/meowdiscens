// Ukuran kotak peta menurut layarnya. Dipakai konsol dan Meowdiscens.

/** Ruang di bawah peta yang tertutup tombol alat, dalam piksel. */
export const ALAT = 52;
/** Bagian panel keterangan yang tetap terlihat di bawah peta, sebagai tanda masih ada isi di bawahnya. */
const INTIP = 64;

export interface Tempat {
  /** Lebar tempat peta dan panelnya. */
  lebar: number;
  /** Tinggi layar. */
  layar: number;
  /** Jarak kanvas dari atas halaman. */
  atas: number;
  /** Tinggi yang harus ikut terlihat di bawah kanvas: legenda, dan bilah bawah di HP. */
  lain: number;
  /** Lebar panel keterangan bila letaknya di samping; 0 = tidak ada panel yang perlu mengintip di bawah peta. */
  panel: number;
}

/** `sisi` = panelnya di samping (layar lebar, atau HP yang dimiringkan); `tinggi` = tinggi kanvas supaya peta dan legendanya pas satu layar. */
export function ukurPeta({ lebar, layar, atas, lain, panel }: Tempat): { sisi: boolean; tinggi: number } {
  const sisi = lebar >= 900 || (lebar >= 600 && layar < 500);
  const kanvas = sisi ? lebar - panel : lebar;
  const sisa = layar - atas - lain - (sisi || !panel ? 16 : INTIP);
  const terkecil = Math.min(340, kanvas + ALAT, layar - lain - INTIP);      // layar pendek: tetap tampil utuh sesudah digulir
  return { sisi, tinggi: Math.round(Math.max(160, Math.min(kanvas * 1.25, Math.max(sisa, terkecil)))) };
}

/** Setengah sudut pandang tersempit (radian) yang bebas dari tombol alat: tegak di layar lebar, mendatar di layar tegak. */
export function setengahPandang(fov: number, w: number, h: number): number {
  const bebas = Math.max(0.6, (h - ALAT) / Math.max(h, 1));
  return Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(bebas, w / Math.max(h, 1)));
}
