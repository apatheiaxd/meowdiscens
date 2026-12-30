// Serat. Di peta padat semua garis tetap digambar, tetapi terlalu tipis untuk
// dibaca satu per satu. Lapisan ini menggambar garis terkuatnya sekali lagi dengan terang. Titik sudutnya milik lapisan garis mesinnya, jadi tidak ada
// salinan data dan bentuknya selalu sama.
import { BufferGeometry, LineBasicMaterial, LineSegments, type Scene } from 'three';
import type { AggregateRenderer } from './galaxy/render/AggregateRenderer';

/** Banyaknya serat, dan dari berapa garis lapisan ini dipakai. Di bawahnya tiap garis sudah cukup terang. */
export const SERAT = 5000;
/** Terang serat dibanding penggeser "Terang garis". */
const TERANG = 1.2;

export class Serat {
  private asal: BufferGeometry | null = null;
  private garis: LineSegments<BufferGeometry, LineBasicMaterial> | null = null;

  constructor(private readonly gambar: AggregateRenderer) {}

  /** Dipanggil sebelum tiap gambar: mengikuti lapisan garis mesinnya, yang dibuat ulang saat datanya atau lengkungnya berganti. */
  selaras(jumlah: number, tampil: number, terang: number, redup: boolean): void {
    const asal = jumlah > SERAT ? this.gambar['linkGeometry'] : null;
    if (asal !== this.asal) {
      this.lepas();
      this.asal = asal;
      if (asal) {
        const g = new BufferGeometry();
        for (const [k, v] of Object.entries(asal.attributes)) g.setAttribute(k, v);
        this.garis = new LineSegments(g, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
        this.garis.frustumCulled = false;
        (this.gambar['scene'] as Scene).add(this.garis);
      }
    }
    if (!this.garis) return;
    this.garis.geometry.setDrawRange(0, Math.min(tampil, SERAT) * 2 * this.gambar['linkK']);
    this.garis.material.opacity = Math.min(1, terang * TERANG) * (redup ? 0.15 : 1);
  }

  lepas(): void {
    this.garis?.removeFromParent();
    this.garis?.material.dispose();
    this.garis = null;
    this.asal = null;
  }
}
