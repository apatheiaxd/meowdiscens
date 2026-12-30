// Nama titik di atas peta. Diserap dari OverlayManager.ts Galaxy View (MIT, lihat galaxy/LICENSE): bagian namanya saja,
// tanpa kartu catatan dan tanpa pembantu elemen milik Obsidian. Yang ditambah: nama titik terpilih selalu tampil, dan nama yang bolanya
// tertutup bola lain disembunyikan (uji sinar ke bola dari label-renderer.ts obsidian-3d-graph, Aryan Gupta, MIT).
// Juga tag di tengah garis (#143), seperti plugin Graph Link Types: hanya muncul bila garisnya cukup panjang di layar dan tidak menimpa tulisan lain.
import {
  ADAPTIVE_TIER_PX,
  MAX_ADAPTIVE_SCAN,
  adaptiveLabelBudget,
  adaptiveLabelTier,
  labelBox,
  labelBoxesOverlap,
  type LabelBox,
} from './galaxy/overlay/adaptiveLabels';
import { Vector3 } from 'three';
import type { AggregateRenderer } from './galaxy/render/AggregateRenderer';
import type { GraphData, GraphNode } from './galaxy/types';
import { TAG } from './hubungan';
import type { GarisMesin } from './pisah';

type Tingkat = 0 | 1 | 2 | 3 | 4;
/** Garis di peta, dibaca dari mesinnya. */
export interface SumberTag {
  garis: (i: number) => number[];
  semua: () => GarisMesin[];
  /** Tempat tag garis ke-k, dibaca dari titik `dari` (-1 = searah garisnya). */
  letak: (k: number, dari: number, v: Vector3) => Vector3;
}
/** Sampai sebanyak ini tiap garis dicoba diberi tag; di peta yang lebih besar hanya garis titik terpilih dan garis antar titik yang namanya sedang tampil. */
const TAG_SEMUA = 600;
const TAG_PX = 10;
/** Tag umum mengalah kepada yang khusus bila tempatnya berebut. */
const umum = (t: [string, string]) => t[0] === TAG[0][0];

export class Label {
  private readonly akar: HTMLElement;
  private readonly simpanan: HTMLElement[] = [];
  private tampil: { index: number; el: HTMLElement }[] = [];
  private readonly simpananTag: HTMLElement[] = [];
  private tampilTag: { k: number; dari: number; el: HTMLElement }[] = [];
  private urut: { index: number; node: GraphNode }[] = [];
  private radius = 200;
  private jatah = 14;
  private jatahTetangga = 20;
  private saring: ((i: number) => boolean) | null = null;
  private terpilih = -1;
  private tetangga: number[] = [];
  private melayang = -1;
  private terakhir = -Infinity;
  private readonly arah = new Vector3();
  private readonly lain = new Vector3();
  /** Banyaknya nama, 0 sampai 2; 1 = jatah asli Galaxy View, 0 = tanpa nama sama sekali, juga titik yang ditekan. */
  banyak = 0;
  tag = true;

  constructor(
    wadah: HTMLElement,
    private readonly gambar: AggregateRenderer,
    private readonly jariDunia: (i: number) => number,
    private readonly sumber: SumberTag,
  ) {
    this.akar = document.createElement('div');
    this.akar.className = 'gx-overlay';
    this.akar.setAttribute('aria-hidden', 'true');
    wadah.append(this.akar);
  }

  atur(jatah: number, jatahTetangga: number): void {
    this.jatah = jatah;
    this.jatahTetangga = jatahTetangga;
    this.segarkan();
  }

  muat(data: GraphData, radius: number): void {
    this.radius = radius;
    this.urut = [...data.nodes.entries()]
      .sort((a, b) => b[1].fileSize - a[1].fileSize || b[1].degree - a[1].degree || a[1].name.localeCompare(b[1].name))
      .map(([index, node]) => ({ index, node }));
    this.pilih(-1, [], null);
  }

  pilih(i: number, tetangga: number[], saring: ((i: number) => boolean) | null): void {
    this.terpilih = i;
    this.tetangga = tetangga;
    this.saring = saring;
    this.segarkan();
  }

  layang(i: number): void {
    if (i === this.melayang) return;
    this.melayang = i;
    this.segarkan();
  }

  segarkan(): void {
    this.terakhir = -Infinity;
  }

  /** Tertutup bila bola lain yang lebih dekat ke kamera dilewati garis pandang ke titik ini. */
  private tertutup(i: number): boolean {
    const mata = this.gambar.camera.position;
    const jauh = this.gambar.nodePosition(i, this.arah).sub(mata).length();
    this.arah.divideScalar(jauh || 1);
    for (const { index: j } of this.urut) {
      if (j === i) continue;
      const o = this.gambar.nodePosition(j, this.lain).sub(mata);
      const maju = o.dot(this.arah);
      if (maju <= 1 || maju >= jauh - 1) continue;
      const jari = this.jariDunia(j);
      if (o.lengthSq() - maju * maju <= jari * jari) return true;
    }
    return false;
  }

  /** Tiap 120 ms memilih nama yang muat tanpa bertumpuk; letaknya diperbarui tiap gambar. */
  private pilihNama(w: number, h: number, jarak: number, now: number, jari: (i: number) => number): void {
    if (now - this.terakhir < 120) return;
    this.terakhir = now;
    const zoom = Math.max(this.radius * 2.6, 1) / Math.max(jarak, 1);
    const jatah = Math.round(adaptiveLabelBudget(this.urut.length, this.jatah, zoom) * this.banyak);
    const isi: LabelBox[] = [];
    const hasil: { index: number; node: GraphNode; tingkat: Tingkat; utama: boolean }[] = [];
    const terbesar = this.urut[0]?.node.degree ?? 1;
    const dekat = new Set(this.tetangga.slice(0, this.jatahTetangga));
    const calon = this.banyak > 0 ? this.urut : [];
    const wajib = (i: number) => i === this.terpilih || i === this.melayang;
    const coba = (c: { index: number; node: GraphNode }, utama: boolean) => {
      const p = this.gambar.projectNode(c.index, w, h);
      if (p.behind || p.x < 4 || p.x > w - 4 || p.y < 24 || p.y > h - 4) return;
      const tingkat: Tingkat = wajib(c.index) ? 3 : adaptiveLabelTier(c.node.degree, terbesar);
      const kotak = labelBox(c.node.name, p.x, p.y, ADAPTIVE_TIER_PX[tingkat]);
      if (!wajib(c.index) && (isi.some((x) => labelBoxesOverlap(kotak, x)) || this.tertutup(c.index))) return;
      isi.push(kotak);
      hasil.push({ ...c, tingkat, utama });
    };
    for (const c of calon) if (wajib(c.index)) coba(c, true);
    for (const c of calon) if (dekat.has(c.index) && !wajib(c.index)) coba(c, false);
    const batas = Math.min(calon.length, MAX_ADAPTIVE_SCAN);
    for (let k = 0; k < batas && hasil.length < jatah; k++) {
      const c = calon[k];
      if (!c || wajib(c.index) || dekat.has(c.index) || (this.saring && !this.saring(c.index))) continue;
      coba(c, k < this.jatah);
    }
    const lama = new Map(this.tampil.map((x) => [x.index, x.el]));
    this.tampil = hasil.map(({ index, node, tingkat, utama }) => {
      const el = lama.get(index) ?? this.ambil();
      lama.delete(index);
      if (el.textContent !== node.name) el.textContent = node.name;
      el.className = `gx-label gx-label-t${tingkat}${utama ? ' gx-label-major' : ''}`;
      return { index, el };
    });
    for (const el of lama.values()) {
      el.hidden = true;
      this.simpanan.push(el);
    }
    this.pilihTag(w, h, isi, jari);
  }

  /** Garis yang dicoba, dan dari ujung mana tagnya dibaca (-1 = searah garisnya). */
  private calonTag(): [number, number][] {
    const semua = this.sumber.semua();
    const pusat = this.terpilih >= 0 ? this.terpilih : this.melayang;
    if (pusat >= 0) return this.sumber.garis(pusat).map((k) => [k, pusat]);
    const lolos = (g: GarisMesin) => !this.saring || (this.saring(g.source) && this.saring(g.target));
    if (semua.length <= TAG_SEMUA) return semua.flatMap((g, k): [number, number][] => (lolos(g) ? [[k, -1]] : []));
    const ada = new Set(this.tampil.map((x) => x.index));
    return [...new Set([...ada].flatMap((i) => this.sumber.garis(i)))].filter((k) => ada.has(semua[k].source) && ada.has(semua[k].target) && lolos(semua[k])).map((k) => [k, -1]);
  }

  private pilihTag(w: number, h: number, isi: LabelBox[], jari: (i: number) => number): void {
    const semua = this.sumber.semua();
    const lama = new Map(this.tampilTag.map((x) => [x.k, x.el]));
    this.tampilTag = [];
    const calon = this.tag ? this.calonTag().filter(([k]) => semua[k]?.tag) : [];
    const nilai = ([k]: [number, number]) => (umum(semua[k].tag as [string, string]) ? 1 : 0);
    for (const [k, dari] of calon.sort((a, b) => nilai(a) - nilai(b))) {
      const g = semua[k];
      const teks = (g.tag as [string, string])[dari === g.target ? 1 : 0];
      const a = this.gambar.projectNode(g.source, w, h), b = this.gambar.projectNode(g.target, w, h);
      if (a.behind || b.behind) continue;
      const lebar = teks.length * TAG_PX * 0.56 + 8;
      const p = this.keLayar(k, dari, w, h);
      if (Math.hypot(a.x - b.x, a.y - b.y) - jari(g.source) - jari(g.target) < lebar || p.x < lebar / 2 || p.x > w - lebar / 2 || p.y < 12 || p.y > h - 12) continue;
      const kotak = { left: p.x - lebar / 2, right: p.x + lebar / 2, top: p.y - 8, bottom: p.y + 8 };
      if (isi.some((x) => labelBoxesOverlap(kotak, x))) continue;
      isi.push(kotak);
      let el = lama.get(k);
      if (el) lama.delete(k);
      else {
        el = this.simpananTag.pop() ?? this.akar.appendChild(document.createElement('div'));
        el.className = 'gx-tag';
        el.hidden = false;
      }
      if (el.textContent !== teks) el.textContent = teks;
      this.tampilTag.push({ k, dari, el });
    }
    for (const el of lama.values()) {
      el.hidden = true;
      this.simpananTag.push(el);
    }
  }

  private keLayar(k: number, dari: number, w: number, h: number): { x: number; y: number; behind: boolean } {
    const v = this.sumber.letak(k, dari, this.lain).project(this.gambar.camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, behind: v.z > 1 };
  }

  private ambil(): HTMLElement {
    const el = this.simpanan.pop() ?? this.akar.appendChild(document.createElement('div'));
    el.hidden = false;
    return el;
  }

  gambarUlang(w: number, h: number, jarak: number, now: number, jari: (i: number) => number): void {
    this.pilihNama(w, h, jarak, now, jari);
    for (const { k, dari, el } of this.tampilTag) {
      const p = this.keLayar(k, dari, w, h);
      el.style.opacity = p.behind ? '0' : '1';
      if (!p.behind) el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
    for (const { index, el } of this.tampil) {
      const p = this.gambar.projectNode(index, w, h);
      el.style.opacity = p.behind ? '0' : '1';
      if (!p.behind) el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${(p.y - Math.max(8, jari(index) * 0.8)).toFixed(1)}px, 0)`;
    }
  }

  lepas(): void {
    this.akar.remove();
    this.tampil = [];
    this.tampilTag = [];
  }
}
