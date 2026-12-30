// Bentuk bola neuron. Fisika dan benihnya tetap kode Galaxy View; gaya di
// berkas ini menggantikan piringannya: titik mengisi bola merata, dan titik sebidang berkumpul di satu wilayah, seperti bagian-bagian otak.
import type { Force, SimNode } from 'd3-force-3d';
import type { PhysicsSettings } from './galaxy/settings';
import { AWAL } from './pilihan';

/** Jari-jari bola untuk n titik; di peta 2D jari-jari lingkarannya. "Renggang" dan "Panjang garis" membesarkan atau mengecilkannya. */
export const jariBola = (n: number, tolak: number, jarak: number, datar: boolean): number =>
  (datar ? 17 * Math.sqrt(Math.max(n, 8)) : 24 * Math.cbrt(Math.max(n, 8))) * Math.sqrt((tolak / AWAL.tolak) * (jarak / AWAL.jarak));
export const fisikaBola = (tolak: number, jarak: number, datar: boolean): PhysicsSettings => ({ repel: tolak, linkDistance: jarak, linkStrength: 1, centerPull: 0.02, flatten: datar ? 1 : 0, coreGravity: 0, spiral: 0 });

/** Jarak dari pusat untuk titik urutan ke-u (0 sampai 1), supaya isinya merata; `rongga` 0 = bola penuh, mendekati 1 = hanya kulitnya. */
export const jariKe = (u: number, rongga: number, datar: boolean): number => (datar ? Math.sqrt(rongga ** 2 + (1 - rongga ** 2) * u) : Math.cbrt(rongga ** 3 + (1 - rongga ** 3) * u));

/** Urutan tiap titik menurut jaraknya dari pusat, 0 sampai 1. */
export function urutanJari(n: number, jari: (i: number) => number): Float64Array {
  const r = Float64Array.from({ length: n }, (_, i) => jari(i));
  const h = new Float64Array(n);
  Array.from(r.keys()).sort((a, b) => r[a] - r[b]).forEach((i, k) => (h[i] = (k + 0.5) / n));
  return h;
}

/** Kuatnya tarikan sebuah bidang ke wilayahnya sendiri. */
const KUMPUL = 0.2;
/** Menarik tiap titik ke jaraknya di bola, dan tiap kelompok ke tengah wilayahnya. */
export function gayaBola(jari: number, rongga: number, datar: boolean, kelompok: readonly string[]): Force<SimNode> {
  let titik: SimNode[] = [];
  const gugus = new Map<string, number[]>();
  kelompok.forEach((k, i) => (gugus.get(k) ?? gugus.set(k, []).get(k))?.push(i));
  const wilayah = [...gugus.values()].filter((g) => g.length > 2 && gugus.size > 1);
  const gaya: Force<SimNode> = (alpha: number) => {
    const d = (b: SimNode) => Math.hypot(b.x ?? 0, datar ? 0 : (b.y ?? 0), b.z ?? 0);
    const u = urutanJari(titik.length, (i) => d(titik[i]));
    for (const g of wilayah) {
      let x = 0, y = 0, z = 0;
      for (const i of g) {
        x += (titik[i].x ?? 0) / g.length;
        y += (titik[i].y ?? 0) / g.length;
        z += (titik[i].z ?? 0) / g.length;
      }
      for (const i of g) {
        const b = titik[i];
        b.vx = (b.vx ?? 0) + (x - (b.x ?? 0)) * KUMPUL * alpha;
        b.vy = (b.vy ?? 0) + (y - (b.y ?? 0)) * KUMPUL * alpha;
        b.vz = (b.vz ?? 0) + (z - (b.z ?? 0)) * KUMPUL * alpha;
      }
    }
    const kuat = 0.5 * Math.min(1, alpha * 4);
    // Pusat berat seluruh titik ditarik ke pusat bola; tanpa ini wilayah-wilayahnya bisa berkumpul di satu sisi dan bolanya menjadi separuh.
    let px = 0, py = 0, pz = 0;
    for (const b of titik) {
      px += (b.x ?? 0) / titik.length;
      py += (b.y ?? 0) / titik.length;
      pz += (b.z ?? 0) / titik.length;
    }
    for (const b of titik) {
      b.vx = (b.vx ?? 0) - px * kuat;
      if (!datar) b.vy = (b.vy ?? 0) - py * kuat;
      b.vz = (b.vz ?? 0) - pz * kuat;
    }
    titik.forEach((b, i) => {
      const r = d(b) || 1e-6;
      const f = ((jari * jariKe(u[i], rongga, datar) - r) / r) * kuat;
      b.vx = (b.vx ?? 0) + (b.x ?? 0) * f;
      if (!datar) b.vy = (b.vy ?? 0) + (b.y ?? 0) * f;
      b.vz = (b.vz ?? 0) + (b.z ?? 0) * f;
    });
  };
  gaya.initialize = (t: SimNode[]) => {
    titik = t;
  };
  return gaya;
}
