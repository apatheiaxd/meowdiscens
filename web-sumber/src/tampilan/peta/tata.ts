// Letak peta besar, dihitung di server (#141): menyusun belasan ribu titik butuh beberapa menit, terlalu berat untuk HP. Kode fisika, benih, dan bentuk
// bolanya sama dengan yang dipakai peramban. Disusun `skrip/susun-peta.mjs` menjadi ../../../../../cecilia/src/knowledge/tata-peta.js.
import { fisikaBola, gayaBola, jariBola } from './bola';
import { seedPosition, seedRadius } from './galaxy/graph/seed';
import { MainThreadForceLayout } from './galaxy/layout/MainThreadForceLayout';
import { toLayoutParams } from './galaxy/settings';
import { AWAL } from './pilihan';

/** Sama dengan SUSUN_SENDIRI di peta.ts: sampai sebanyak ini peramban menyusunnya sendiri. */
export const PERLU_LETAK = 1500;
/** Ditulis di berkas peta. Letak lama hanya diteruskan bila bentuknya masih ini. */
export const BENTUK = 'bola-2';
/** Suhu untuk meneruskan letak kemarin: cukup untuk memberi tempat catatan baru, tidak sampai mengaduk peta. */
const HANGAT = 0.05;

/**
 * @param titik [nama, kelompok, banyak hubungan]
 * @param garis nomor titik berpasangan: a, b, a, b, ...
 * @param lama letak titik ini di peta sebelumnya; bila hampir semuanya ada, hitungannya diteruskan dari sana: lebih cepat, dan petanya tidak berganti rupa
 * @returns x, y, z tiap titik, dibulatkan
 */
export function tataLetak(titik: [string, string, number][], garis: ArrayLike<number>, { langkah = 300, lama = null as ((i: number) => ArrayLike<number> | null) | null } = {}): number[] {
  const nodes = titik.map(([name, folderTop, degree], i) => ({ id: String(i), name, folderTop, degree, inDegree: 0, outDegree: 0, tags: [], tag: false, unresolved: false, fileSize: 0 }));
  const links: { source: number; target: number }[] = [];
  for (let i = 0; i + 1 < garis.length; i += 2) links.push({ source: garis[i], target: garis[i + 1] });
  const benih = seedRadius(Math.max(nodes.length, 40));
  const posisi = new Float32Array(nodes.length * 3);
  const sebelumnya = nodes.map((_, i) => lama?.(i) ?? null);
  const terus = sebelumnya.filter(Boolean).length > nodes.length * 0.8;
  nodes.forEach((n, i) => posisi.set((terus && sebelumnya[i] ? Array.from(sebelumnya[i] as ArrayLike<number>, (v) => v / 2) : null) ?? seedPosition(`${n.folderTop}/${n.name}`, benih), i * 3));
  if (terus) {
    // Catatan baru mulai di tengah catatan yang berhubungan dengannya, jadi yang lama tidak perlu bergeser untuk menerimanya.
    const jumlah = new Map<number, number[]>();
    for (const { source, target } of links) for (const [baru, kenal] of [[source, target], [target, source]]) if (!sebelumnya[baru] && sebelumnya[kenal]) {
      const j = jumlah.get(baru) ?? jumlah.set(baru, [0, 0, 0, 0]).get(baru) as number[];
      for (let k = 0; k < 3; k++) j[k] += posisi[kenal * 3 + k];
      j[3]++;
    }
    for (const [i, j] of jumlah) for (let k = 0; k < 3; k++) posisi[i * 3 + k] = j[k] / j[3] + posisi[i * 3 + k] * 0.02;
  }
  const susunan = new MainThreadForceLayout();
  susunan.init({ nodes, links }, posisi, toLayoutParams(fisikaBola(AWAL.tolak, AWAL.jarak, false)), terus ? HANGAT : 1);
  susunan['sim']?.force('bola', gayaBola(jariBola(nodes.length, AWAL.tolak, AWAL.jarak, false), AWAL.rongga, false, nodes.map((n) => n.folderTop)));
  // Bolanya sudah dijaga gayaBola, jadi tolakan antar titik boleh dihitung lebih kasar. Jaraknya tidak dibatasi: tolakan jauh itulah yang menyebar bidang ke sekeliling bola.
  (susunan['sim']?.force('charge') as import('d3-force-3d').ManyBodyForce | undefined)?.theta(1.4);
  for (let k = 0; k < (terus ? langkah / 6 : langkah) && susunan.step(); k++);
  susunan.dispose();
  return Array.from(posisi, (v) => Math.round(v * 2));
}
