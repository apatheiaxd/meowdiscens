// Garis yang saling menjauh di ruang 3D (#143), supaya hubungan yang searah dan berdekatan tidak bertumpuk menjadi satu: puncak lengkungnya saling
// mendorong, dan bola catatan lain ikut mendorong, jadi garis tidak menembus catatan yang bukan ujungnya.
import { CURVE_BOW } from './galaxy/render/linkCurves';

export interface GarisMesin {
  source: number;
  target: number;
  /** [dilihat dari source, dilihat dari target], lihat hubungan.ts. */
  tag?: [string, string];
  /** Arah lengkungnya di ruang peta, dalam satuan tinggi lengkung. Kosong = cara Galaxy View: menjauhi pusat. */
  tekuk?: number[];
}

/** Lebih banyak dari ini tidak dipisahkan satu per satu; tiap garis hanya mendapat arahnya sendiri. */
export const PISAH_MAKS = 2500;
const PUTARAN = 28;
const EMAS = 2.399963;

/** Arah lengkung bawaan Galaxy View (menjauhi pusat), dipakai sebagai awal supaya garis tidak melompat saat dipisahkan. */
export function keluar(p: ArrayLike<number>, a: number, b: number): [number, number, number] {
  const x = (p[a] + p[b]) / 2, y = (p[a + 1] + p[b + 1]) / 2, z = (p[a + 2] + p[b + 2]) / 2;
  const r = Math.hypot(x, y, z);
  if (r > 1e-3) return [x / r, y / r, z / r];
  const ex = p[b] - p[a], ez = p[b + 2] - p[a + 2], l = Math.hypot(ex, ez);
  return l > 1e-6 ? [ez / l, 0, -ex / l] : [1, 0, 0];
}

/**
 * @param posisi x, y, z tiap titik
 * @param lengkung nilai penggeser "Lengkung garis"
 * @param datar peta 2D: garis hanya boleh melengkung di bidangnya (y tetap 0)
 * @returns `tekuk` tiap garis
 */
export function pisahkanGaris(posisi: ArrayLike<number>, garis: readonly GarisMesin[], lengkung: number, datar = false): number[][] {
  const n = garis.length;
  const m = new Float64Array(n * 3), e = new Float64Array(n * 3), o = new Float64Array(n * 3), L = new Float64Array(n);
  /** Membuang bagian yang searah garisnya, lalu menjaga besarnya: terlalu lurus bertumpuk lagi, terlalu bengkok menjauh dari ujungnya. */
  const rapikan = (i: number, kecil: number, besar: number) => {
    const k = i * 3;
    if (datar) o[k + 1] = 0;
    const d = o[k] * e[k] + o[k + 1] * e[k + 1] + o[k + 2] * e[k + 2];
    for (let c = 0; c < 3; c++) o[k + c] -= d * e[k + c];
    let r = Math.hypot(o[k], o[k + 1], o[k + 2]);
    if (r < 1e-6) {
      // Persis searah: ambil sembarang arah tegak lurus.
      o[k] = -e[k + 2];
      o[k + 1] = 0;
      o[k + 2] = e[k];
      r = Math.hypot(o[k], o[k + 2]);
      if (r < 1e-6) {
        o[k] = 1;
        r = 1;
      }
    }
    const s = Math.min(besar, Math.max(kecil, r)) / r;
    for (let c = 0; c < 3; c++) o[k + c] *= s;
  };
  for (let i = 0; i < n; i++) {
    const a = garis[i].source * 3, b = garis[i].target * 3, k = i * 3;
    const l = (L[i] = Math.max(Math.hypot(posisi[b] - posisi[a], posisi[b + 1] - posisi[a + 1], posisi[b + 2] - posisi[a + 2]), 1e-6));
    for (let c = 0; c < 3; c++) {
      m[k + c] = (posisi[a + c] + posisi[b + c]) / 2;
      e[k + c] = (posisi[b + c] - posisi[a + c]) / l;
    }
    o.set(keluar(posisi, a, b), k);
    rapikan(i, 0.7, 0.7);
    // Tiap garis diputar sedikit mengelilingi dirinya sendiri dengan sudut emas, jadi dua garis yang sama persis pun berpisah.
    const s = datar ? (i % 2 ? Math.PI : 0) : ((i * EMAS) % 6.283185) * 0.5 - 1.5708;
    const cs = Math.cos(s), sn = Math.sin(s), x = o[k], y = o[k + 1], z = o[k + 2];
    o[k] = x * cs + (e[k + 1] * z - e[k + 2] * y) * sn;
    o[k + 1] = y * cs + (e[k + 2] * x - e[k] * z) * sn;
    o[k + 2] = z * cs + (e[k] * y - e[k + 1] * x) * sn;
    rapikan(i, 0.7, 0.7);
  }
  if (n <= PISAH_MAKS) dorong(posisi, garis, lengkung, { n, m, e, o, L, rapikan });
  return Array.from({ length: n }, (_, i) => [o[i * 3], o[i * 3 + 1], o[i * 3 + 2]]);
}

interface Keadaan {
  n: number;
  m: Float64Array;
  e: Float64Array;
  o: Float64Array;
  L: Float64Array;
  rapikan: (i: number, kecil: number, besar: number) => void;
}

function dorong(posisi: ArrayLike<number>, garis: readonly GarisMesin[], lengkung: number, { n, m, e, o, L, rapikan }: Keadaan): void {
  const tinggi = Math.max(lengkung, 0.05) * CURVE_BOW;
  // Pasangan yang bisa bertumpuk: hampir searah (sudutnya di bawah 45 derajat) dan tengahnya berdekatan.
  const pa: number[] = [], pb: number[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const p = i * 3, q = j * 3;
    if (Math.hypot(m[p] - m[q], m[p + 1] - m[q + 1], m[p + 2] - m[q + 2]) > (L[i] + L[j]) * 0.3) continue;
    if (Math.abs(e[p] * e[q] + e[p + 1] * e[q + 1] + e[p + 2] * e[q + 2]) < 0.7) continue;
    pa.push(i);
    pb.push(j);
  }
  // Bola lain yang dekat dengan garis lurusnya.
  const ga: number[] = [], gb: number[] = [];
  const titik = posisi.length / 3;
  for (let i = 0; i < n; i++) for (let t = 0; t < titik; t++) {
    if (t === garis[i].source || t === garis[i].target) continue;
    const k = i * 3, q = t * 3;
    const x = posisi[q] - m[k], y = posisi[q + 1] - m[k + 1], z = posisi[q + 2] - m[k + 2];
    const s = x * e[k] + y * e[k + 1] + z * e[k + 2];
    if (Math.abs(s) < L[i] * 0.45 && Math.hypot(x - s * e[k], y - s * e[k + 1], z - s * e[k + 2]) < L[i] * tinggi) {
      ga.push(i);
      gb.push(t);
    }
  }
  const g = new Float64Array(n * 3);
  for (let putar = 0; putar < PUTARAN; putar++) {
    const kuat = 0.9 * (1 - putar / PUTARAN) + 0.1;
    g.fill(0);
    for (let x = 0; x < pa.length; x++) {
      const i = pa[x] * 3, j = pb[x] * 3, hi = tinggi * L[pa[x]], hj = tinggi * L[pb[x]];
      const dx = m[i] + o[i] * hi - m[j] - o[j] * hj, dy = m[i + 1] + o[i + 1] * hi - m[j + 1] - o[j + 1] * hj, dz = m[i + 2] + o[i + 2] * hi - m[j + 2] - o[j + 2] * hj;
      const r = Math.hypot(dx, dy, dz) || 1e-6;
      const sela = (hi + hj) * 0.9;                        // jarak yang diinginkan antara dua puncak lengkung
      if (r >= sela) continue;
      const f = ((1 - r / sela) * kuat) / r;
      g[i] += dx * f;
      g[i + 1] += dy * f;
      g[i + 2] += dz * f;
      g[j] -= dx * f;
      g[j + 1] -= dy * f;
      g[j + 2] -= dz * f;
    }
    for (let x = 0; x < ga.length; x++) {
      const k = ga[x] * 3, q = gb[x] * 3, h = tinggi * L[ga[x]];
      const px = posisi[q] - m[k], py = posisi[q + 1] - m[k + 1], pz = posisi[q + 2] - m[k + 2];
      const s = px * e[k] + py * e[k + 1] + pz * e[k + 2];
      const naik = 0.5 * (1 - (2 * s / L[ga[x]]) ** 2) * h;                    // tinggi lengkung di tempat bola itu
      const dx = o[k] * naik + s * e[k] - px, dy = o[k + 1] * naik + s * e[k + 1] - py, dz = o[k + 2] * naik + s * e[k + 2] - pz;
      const r = Math.hypot(dx, dy, dz) || 1e-6;
      const sela = h * 0.6;
      if (r >= sela) continue;
      const f = ((1 - r / sela) * kuat * 1.5) / r;
      g[k] += dx * f;
      g[k + 1] += dy * f;
      g[k + 2] += dz * f;
    }
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const r = Math.hypot(g[k], g[k + 1], g[k + 2]);
      const s = r > 0.5 ? 0.5 / r : 1;                                          // satu langkah tidak boleh melompat
      for (let c = 0; c < 3; c++) o[k + c] += g[k + c] * s;
      rapikan(i, 0.35, 1.7);
    }
  }
}
