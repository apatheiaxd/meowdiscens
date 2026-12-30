// Denyut yang mengalir di garis titik terpilih, seperti sinyal neuron. Caranya diserap dari three-forcegraph (vasturiano, MIT: linkDirectionalParticles):
// tiap butir punya kemajuan 0 sampai 1 yang bertambah tiap gambar, lalu letaknya dibaca di lengkung garisnya. Lengkungnya memakai fillLinkPositions
// milik Galaxy View, jadi butirnya tepat di atas garis. Semua butir digambar sekali jalan.
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, PointsMaterial, type Scene } from 'three';
import { fillLinkPositions } from './galaxy/render/linkCurves';
import { createStarDiscTexture } from './galaxy/render/starfield';

type Garis = { source: number; target: number; tekuk?: number[] };
const RUAS = 24;
const BUTIR = 2;
const DETIK = 2.6;

export class Denyut {
  private garis: Garis[] = [];
  private alur = new Float32Array(0);
  private t = 0;
  private readonly titik: Points<BufferGeometry, PointsMaterial>;

  constructor(private readonly layar: Scene) {
    this.titik = new Points(
      new BufferGeometry(),
      new PointsMaterial({ size: 3.2, map: createStarDiscTexture(), alphaTest: 0.02, transparent: true, depthWrite: false, sizeAttenuation: true }),
    );
    this.titik.frustumCulled = false;
    this.titik.renderOrder = 3;
    this.titik.visible = false;
    layar.add(this.titik);
  }

  get jalan(): boolean {
    return this.garis.length > 0;
  }

  /** Garis yang berdenyut, dari `source` ke `target`. */
  atur(garis: Garis[], posisi: (i: number) => [number, number, number], lengkung: number, warna: string, terang = 1): void {
    this.garis = garis;
    this.titik.visible = garis.length > 0;
    if (!garis.length) return;
    this.titik.material.color = new Color(warna);
    this.titik.material.opacity = terang;
    const ujung = new Float32Array(garis.length * 6);
    garis.forEach((g, i) => ujung.set([...posisi(g.source), ...posisi(g.target)], i * 6));
    this.alur = new Float32Array(garis.length * RUAS * 6);
    // K=1 atau tanpa lengkung hanya menulis satu ruas, jadi lengkungnya dijaga sedikit di atas nol.
    fillLinkPositions(this.alur, ujung, garis.map((g, i) => ({ source: i * 2, target: i * 2 + 1, tekuk: g.tekuk })), RUAS, Math.max(lengkung, 1e-4));
    if (this.titik.geometry.getAttribute('position')?.count !== garis.length * BUTIR) this.titik.geometry.setAttribute('position', new BufferAttribute(new Float32Array(garis.length * BUTIR * 3), 3).setUsage(DynamicDrawUsage));
    this.gambar(0);
  }

  gambar(detik: number): void {
    if (!this.garis.length) return;
    this.t = (this.t + detik / DETIK) % 1;
    const a = this.titik.geometry.getAttribute('position') as BufferAttribute;
    const isi = a.array as Float32Array;
    for (let g = 0; g < this.garis.length; g++) for (let b = 0; b < BUTIR; b++) {
      const maju = ((this.t + b / BUTIR + g * 0.137) % 1) * RUAS;
      const ruas = Math.min(RUAS - 1, Math.floor(maju));
      const sisa = maju - ruas;
      const dari = (g * RUAS + ruas) * 6;
      for (let k = 0; k < 3; k++) isi[(g * BUTIR + b) * 3 + k] = this.alur[dari + k] + (this.alur[dari + 3 + k] - this.alur[dari + k]) * sisa;
    }
    a.needsUpdate = true;
  }

  lepas(): void {
    this.layar.remove(this.titik);
    this.titik.geometry.dispose();
    this.titik.material.map?.dispose();
    this.titik.material.dispose();
  }
}
