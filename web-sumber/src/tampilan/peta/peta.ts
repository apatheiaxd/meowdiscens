// Peta pengetahuan 3D (#141, #142), dipakai Meowdiscens dan konsol. Penggambar, fisika, kamera, jelajah, dan jalurnya adalah kode
// Galaxy View (MIT, folder galaxy/); bentuknya bola neuron (#143, bola.ts), bukan galaksi. Berkas ini menggantikan GraphController.ts-nya: urutan kerjanya sama, sumber datanya data kita, bukan Obsidian.
// Dari proyek lain: perbesar menuju kursor (obsidian-galaxy), denyut di garis (three-forcegraph), nama tertutup disembunyikan (obsidian-3d-graph).
// Tambahan kita: bentuk 2D, menekan bola besar di tepinya, berhenti menggambar saat diam, dan warna menurut bidang, hubungan, atau tanggal.
import { Color, Fog, TOUCH, MOUSE, Vector3 } from 'three';
import { buildAdjacency, neighborhood, shortestPath, type Adjacency } from './galaxy/graph/Adjacency';
import { seedPosition, seedRadius } from './galaxy/graph/seed';
import { FLY_TO } from './galaxy/constants';
import { CameraDirector } from './galaxy/interactions/CameraDirector';
import { MainThreadForceLayout } from './galaxy/layout/MainThreadForceLayout';
import { TIERS, type QualityTier } from './galaxy/quality/tiers';
import { AggregateRenderer } from './galaxy/render/AggregateRenderer';
import { DAYLIGHT, DEEP_SPACE } from './galaxy/render/presets';
import { CURVE_BOW } from './galaxy/render/linkCurves';
import { toLayoutParams } from './galaxy/settings';
import { elapsedFrameSeconds, frameDeltaSeconds } from './galaxy/timing/frameClock';
import { WindowFrameLoop } from './galaxy/timing/windowFrameLoop';
import { TourDirector } from './galaxy/tour/TourDirector';
import type { GraphData, GraphNode } from './galaxy/types';
import { fisikaBola, gayaBola, jariBola, jariKe, urutanJari } from './bola';
import { Denyut } from './denyut';
import { TAG } from './hubungan';
import { Label } from './label';
import { Latar } from './latar';
import { AWAL, warnaPalet, type PilihanPeta } from './pilihan';
import { SERAT, Serat } from './serat';
import { keluar, pisahkanGaris, type GarisMesin } from './pisah';
import { ALAT, setengahPandang } from './ukuran';

export * from './pilihan';
export { TAG } from './hubungan';
export { ukurPeta } from './ukuran';

export interface TitikPeta {
  nama: string;
  kelompok: string;
  /** Besar titik, 0 sampai 1. Kosong = menurut banyak hubungannya. */
  besar?: number;
  /** Tanggal, untuk warna "Terbaru". */
  hari?: string | null;
  /** Untuk warna "Jenis". */
  jenis?: string;
  /** Untuk warna "Hasil kuis"; kosong = belum diuji. */
  kuis?: 'benar' | 'salah';
  kosong?: boolean;
}
/** Dua titik dan tag hubungannya: nomor di TAG, atau [dilihat dari titik pertama, dilihat dari titik kedua]. */
export type GarisPeta = [number, number, (number | [string, string] | null)?];
interface Opsi {
  gelap: () => boolean;
  saatPilih: (i: number) => void;
  saatJelajah?: (jalan: boolean) => void;
  saatHilang?: () => void;
  /** Untuk pembaca layar. */
  nama?: string;
}

/** Sampai sebanyak ini titiknya disusun di peramban. Lebih dari itu, dan bila letaknya sudah dihitung server (tata.ts), peta langsung digambar. */
export const SUSUN_SENDIRI = 1500;
/** Di atas ini garisnya lurus, dan perangkat yang lambat hanya menggambar sebanyak ini selama peta bergerak; saat diam semuanya digambar. */
const GARIS_BANYAK = 30_000;
const REDUP = { diri: 1, satu: 1, dua: 0.45, lain: 0.12 };
const DIAM_MS = 2500;
/** Peta yang hanya berputar sendiri cukup 30 gambar per detik: HP lebih dingin, dan matanya hampir tidak melihat bedanya. */
const SANTAI_MS = 30;
const PISAH_MS = 700;
/** Banyaknya garis yang berdenyut selama tidak ada yang dipilih. */
const DENYUT_DIAM = 48;
const TEGAK = 14;
/** FRAMING_MARGIN di CameraDirector: jarak kamera = radius / sin(setengah sudut pandang) x angka ini. */
const PEMBINGKAI = 1.5;

/** Hijau benar, merah salah, abu-abu belum: [nama, warna gelap, warna terang]. */
const KUIS = { benar: ['Benar', '#4ade80', '#15803d'], salah: ['Salah', '#f87171', '#c81e1e'], belum: ['Belum diuji', '#7b8494', '#9aa1ad'] } as const;

/** Rona tiap kelompok berjarak sudut emas, jadi dua puluhan bidang tetap berbeda. */
export const ronaKelompok = (i: number, gelap: boolean) => `hsl(${Math.round((i * 137.5 + 262) % 360)}, ${gelap ? '64%, 66%' : '58%, 40%'})`;
/** Satu rona dari redup ke terang (0 sampai 1), untuk "Banyak hubungan" dan "Terbaru". */
export const ronaTingkat = (t: number, gelap: boolean) => `hsl(262, ${Math.round(30 + 50 * t)}%, ${Math.round(gelap ? 30 + 48 * t : 78 - 46 * t)}%)`;
/** Peringkat 0 sampai 1 tiap nilai; nilai yang sama mendapat peringkat yang sama. */
export function peringkat(nilai: (number | string)[]): number[] {
  const urut = [...new Set(nilai)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const letak = new Map(urut.map((v, i) => [v, urut.length > 1 ? i / (urut.length - 1) : 1]));
  return nilai.map((v) => letak.get(v) ?? 0);
}

export class Peta {
  /** Bisakah peramban ini menggambar peta? */
  static bisa(): boolean {
    try {
      return document.createElement('canvas').getContext('webgl2') !== null;
    } catch {
      return false;
    }
  }

  pilihan: PilihanPeta;
  terpilih = -1;
  private readonly kanvas: HTMLElement;
  private readonly gambar: AggregateRenderer;
  private readonly kamera: CameraDirector;
  private readonly label: Label;
  private readonly denyut: Denyut;
  private readonly serat: Serat;
  private readonly latar: Latar;
  private readonly jelajahan: TourDirector;
  private readonly putaran: WindowFrameLoop;
  private readonly tenang = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly lepasan: (() => void)[] = [];
  private tataLetak = new MainThreadForceLayout();
  private titik: TitikPeta[] = [];
  private garis: GarisPeta[] = [];
  private derajat: number[] = [];
  private kelompok: string[] = [];
  private urutan: string[] = [];
  private warna: Color[] = [];
  private data: GraphData = { nodes: [], links: [] };
  private posisi: Float32Array = new Float32Array(0);
  private letakLama = new Map<number, [number, number, number]>();
  /** Letak semua titik yang sudah dihitung server, x y z berurutan. */
  private letakJadi: ArrayLike<number> | null = null;
  /** Peta sekarang memakai letak dari server, tanpa simulasi. */
  private jadi = false;
  /** Perangkatnya lambat untuk peta sebesar ini: tidak berputar sendiri, dan garisnya digambar sebagian selama bergerak. */
  private ringan = false;
  private readonly kameraLalu = new Vector3();
  private tetangga: Adjacency = buildAdjacency({ nodes: [], links: [] });
  private luar: number[] = [];
  private dalam = new Map<number, number>();
  private radius = 60;
  private rapat = 1;
  private tipis = 1;
  private tingkat: QualityTier = TIERS.high;
  private turun = false;
  private lambat = 0;
  private bingkai: number[] = [];
  private cekTerakhir = 0;
  private sudahTenang = true;
  private terlihat = true;
  private tanda = new Set<number>();
  private geser = 0;
  private tunggu: ReturnType<typeof setTimeout> | undefined;
  /** Sesudah susunannya tenang, peta dibingkai sekali lagi kecuali pengguna sudah menggerakkannya (cara obsidian-galaxy). */
  private bingkaiUlang = false;
  private berdenyut: { garis: number[]; asal: number | number[] } = { garis: [], asal: -1 };
  private aktifSampai = 0;
  private digambar = 0;
  /** Peralihan dari lengkung sebelumnya ke garis yang sudah dipisahkan. */
  private memisah: { dari: number[][]; ke: number[][]; mulai: number } | null = null;
  private w = 0;
  private h = 0;

  constructor(
    private readonly wadah: HTMLElement,
    pilihan: PilihanPeta,
    private readonly opsi: Opsi,
  ) {
    this.pilihan = { ...AWAL, ...pilihan };
    this.gambar = new AggregateRenderer(wadah, this.radius);
    this.kanvas = this.gambar.renderer.domElement;
    this.kanvas.setAttribute('role', 'application');
    this.kanvas.setAttribute('aria-label', opsi.nama ?? 'Peta pengetahuan');
    this.kamera = new CameraDirector(this.gambar.camera, this.kanvas, {
      onFlyToSelected: () => this.terbang(this.terpilih),
      onResetView: () => this.pas(),
    });
    this.kamera['controls'].zoomToCursor = true;
    this.label = new Label(wadah, this.gambar, (i) => this.jariDunia(i), {
      garis: (i) => Array.from(this.tetangga.linkOf.subarray(this.tetangga.offset[i], this.tetangga.offset[i + 1])),
      semua: () => (this.data.links as GarisMesin[]),
      letak: (k, dari, v) => this.letakTag(k, dari, v),
    });
    this.denyut = new Denyut(this.gambar['scene']);
    this.serat = new Serat(this.gambar);
    this.latar = new Latar(this.gambar['scene']);
    this.gambar['scene'].fog = new Fog(0, 1, 2);                                          // kedalaman: garis yang jauh memudar ke latar
    this.gambar.setColorFn((n) => this.warna[Number(n.id)] ?? new Color('#9aa4b2'));
    this.jelajahan = new TourDirector({
      nodeCount: () => this.data.nodes.length,
      degreeOf: (i) => this.data.nodes[i]?.degree ?? 0,
      nodePosition: (i, out) => this.gambar.nodePosition(i, out),
      graphRadius: () => this.radius,
      selectNode: (i) => this.pilih(this.luar[i] ?? -1, true, true),
      clearSelection: () => this.pilih(-1, false, true),
      recenter: () => this.pas(),
      flyPath: (wp, dur, o) => this.kamera.flyPath(wp, dur, o),
      beginIdleOrbit: () => this.kamera.beginFocusOrbit(null),
      onPath: () => this.kamera.onPath,
      onStateChange: (jalan) => {
        this.kamera.tourActive = jalan;
        this.bangun();
        this.opsi.saatJelajah?.(jalan);
      },
    });
    this.pasangSentuhan();
    this.pasangUkuran();
    this.tema();
    this.terapkan();
    this.putaran = new WindowFrameLoop((now, sebelum) => this.langkah(now, sebelum));
    this.putaran.setOwner(window);
  }

  // ---------- data ----------

  /** `urutan` = daftar kelompok yang tetap, supaya warna satu bidang sama di semua tampilan. `letak` = hasil hitungan server untuk peta besar. */
  muat(titik: TitikPeta[], garis: GarisPeta[], urutan: string[] = [], letak: ArrayLike<number> | null = null): void {
    this.letakJadi = letak && letak.length === titik.length * 3 ? letak : null;
    this.titik = titik;
    this.garis = garis;
    this.derajat = titik.map(() => 0);
    for (const [a, b] of garis) {
      this.derajat[a]++;
      this.derajat[b]++;
    }
    this.letakLama.clear();
    const banyak = new Map<string, number>();
    for (const t of titik) banyak.set(t.kelompok, (banyak.get(t.kelompok) ?? 0) + 1);
    this.kelompok = [...banyak].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
    this.urutan = [...new Set([...urutan, ...this.kelompok])];
    this.saring(null, true);
  }

  /** Golongan titik ini menurut pilihan warna sekarang: bidangnya, jenisnya, atau hasil kuisnya. */
  golongan(luar: number): string {
    const t = this.titik[luar];
    if (this.pilihan.warna === 'kuis') return KUIS[t.kuis ?? 'belum'][0];
    return this.pilihan.warna === 'jenis' ? (t.jenis ?? t.kelompok) : t.kelompok;
  }

  /** Golongan, terbanyak dulu, beserta warnanya di peta: dipakai legenda. */
  legenda(): { nama: string; banyak: number; warna: string }[] {
    const banyak = new Map<string, number>();
    this.titik.forEach((_, i) => banyak.set(this.golongan(i), (banyak.get(this.golongan(i)) ?? 0) + 1));
    return [...banyak].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([nama, n]) => ({ nama, banyak: n, warna: this.warnaGolongan(nama) }));
  }

  private warnaGolongan(nama: string): string {
    const gelap = this.opsi.gelap();
    if (this.pilihan.warna === 'kuis') return Object.values(KUIS).find((k) => k[0] === nama)?.[gelap ? 1 : 2] ?? KUIS.belum[1];
    if (this.pilihan.warna === 'jenis') return ronaKelompok([...new Set(this.titik.map((t) => t.jenis ?? t.kelompok))].sort().indexOf(nama), gelap);
    const i = this.urutan.indexOf(nama);
    const p = warnaPalet(this.pilihan.palet);
    return p ? p[i % p.length] : ronaKelompok(i, this.opsi.gelap());
  }

  private warnai(): void {
    const { warna } = this.pilihan;
    const gelap = this.opsi.gelap();
    const skala = warna === 'terbaru' ? peringkat(this.titik.map((t) => t.hari ?? '')) : warna === 'hubungan' ? peringkat(this.derajat) : null;
    this.warna = this.titik.map((_, i) => new Color(skala ? ronaTingkat(skala[i], gelap) : this.warnaGolongan(this.golongan(i))));
  }

  /** Hanya titik di `hanya` yang digambar (null = semua). Titik yang tetap ada tidak pindah tempat. */
  saring(hanya: Set<number> | null, baru = false): void {
    this.jelajahan.abort();
    if (!this.jadi) this.data.nodes.forEach((_, i) => this.letakLama.set(this.luar[i], [this.posisi[i * 3], this.posisi[i * 3 + 1], this.posisi[i * 3 + 2]]));
    this.luar = this.titik.map((_, i) => i).filter((i) => !hanya || hanya.has(i));
    this.dalam = new Map(this.luar.map((l, i) => [l, i]));
    const links = this.garis
      .filter(([a, b]) => a !== b && this.dalam.has(a) && this.dalam.has(b))
      .map(([a, b, t]): GarisMesin => ({ source: this.dalam.get(a) as number, target: this.dalam.get(b) as number, ...(t == null ? {} : { tag: typeof t === 'number' ? TAG[t] : t }) }));
    this.memisah = null;
    const nodes: GraphNode[] = this.luar.map((l) => {
      const t = this.titik[l];
      return { id: String(l), name: t.nama, folderTop: t.kelompok, degree: this.derajat[l], inDegree: 0, outDegree: 0, tags: [], tag: false, unresolved: t.kosong === true, fileSize: t.besar === undefined ? 0 : 4096 * (0.6 + 4.2 * t.besar) ** 3 };
    });
    this.data = { nodes, links };
    this.tetangga = buildAdjacency(this.data);
    const benih = seedRadius(Math.max(nodes.length, 40));
    this.posisi = new Float32Array(nodes.length * 3);
    const sebelumnya = this.jadi;
    this.jadi = this.letakJadi !== null && nodes.length > SUSUN_SENDIRI;
    if (this.jadi) this.bentuk();
    else nodes.forEach((n, i) => this.posisi.set(this.letakLama.get(this.luar[i]) ?? seedPosition(`${n.folderTop}/${n.name}/${n.id}`, benih), i * 3));
    this.warnai();
    this.gambar.setSizeMode(nodes.some((n) => n.fileSize > 0) ? 'fileSize' : 'degree');
    this.terapkan();
    this.gambar.setData(this.data, this.posisi);
    this.label.muat(this.data, this.radius);
    this.terpilih = -1;
    this.lepasFokus();
    if (this.jadi) {
      this.tataLetak.dispose();
      this.sudahTenang = true;
      this.pisahkan();
    } else this.susun(baru || sebelumnya ? 1 : 0.3);
    if (baru) {
      const f = this.bingkaiSemua();
      this.kamera.setInitialFraming(f.pusat, f.radius);
      this.bingkaiUlang = true;
    }
    this.bangun();
  }

  private get jariPeta(): number {
    return jariBola(this.data.nodes.length, this.pilihan.tolak, this.pilihan.jarak, this.pilihan.dimensi === 2);
  }

  private fisika() {
    return toLayoutParams(fisikaBola(this.pilihan.tolak, this.pilihan.jarak, this.pilihan.dimensi === 2));
  }

  private pasangBola(): void {
    this.tataLetak['sim']?.force('bola', gayaBola(this.jariPeta, this.pilihan.rongga, this.pilihan.dimensi === 2, this.data.nodes.map((n) => n.folderTop)));
  }

  private susun(suhu: number): void {
    this.tataLetak.init(this.data, this.posisi, this.fisika(), suhu);
    this.pasangBola();
    this.sudahTenang = false;
    if (!this.tenang) return;
    const mulai = performance.now();                       // pengurang gerak: disusun dulu, baru ditampilkan
    while (this.tataLetak.step() && performance.now() - mulai < 700);
    this.ratakan();
    this.gambar.updatePositions();
  }

  /**
   * Letak dari server dibentuk menurut pilihan sekarang, tanpa menyusun ulang: arah tiap titik tetap, jaraknya dari pusat mengikuti besar bola, rongganya,
   * dan 2D atau 3D.
   */
  private bentuk(): void {
    const l = this.letakJadi;
    if (!l) return;
    const datar = this.pilihan.dimensi === 2, besar = this.jariPeta;
    const jari = (i: number) => {
      const o = this.luar[i] * 3;
      return Math.hypot(l[o], datar ? 0 : l[o + 1], l[o + 2]);
    };
    const u = urutanJari(this.luar.length, jari);
    this.luar.forEach((o, i) => {
      const s = (besar * jariKe(u[i], this.pilihan.rongga, datar)) / (jari(i) || 1);
      this.posisi[i * 3] = l[o * 3] * s;
      this.posisi[i * 3 + 1] = datar ? 0 : l[o * 3 + 1] * s;
      this.posisi[i * 3 + 2] = l[o * 3 + 2] * s;
    });
  }

  private ratakan(): void {
    if (this.pilihan.dimensi === 2) for (let i = 1; i < this.posisi.length; i += 3) this.posisi[i] = 0;
  }

  // ---------- garis ----------

  /** Lengkung yang dipakai sekarang; peta dengan sangat banyak garis memakai garis lurus. */
  private get lengkung(): number {
    return this.data.links.length > GARIS_BANYAK && this.pilihan.kualitas !== 'tinggi' ? 0 : this.pilihan.lengkung;
  }

  /** Sesudah titiknya diam, garis yang berdekatan saling menjauh di ruang 3D supaya tidak bertumpuk (pisah.ts). */
  private pisahkan(): void {
    const g = this.data.links as GarisMesin[];
    this.memisah = null;
    if (this.lengkung > 0 && g.length) {
      const ke = pisahkanGaris(this.posisi, g, this.lengkung, this.pilihan.dimensi === 2);
      if (this.tenang || g.length > 4000) g.forEach((x, i) => (x.tekuk = ke[i]));
      else this.memisah = { dari: g.map((x) => x.tekuk ?? keluar(this.posisi, x.source * 3, x.target * 3)), ke, mulai: performance.now() };
    }
    this.gambar.updatePositions();
    this.pasangDenyut();
    this.bangun();
  }

  private lanjutPisah(now: number): void {
    const m = this.memisah;
    if (!m) return;
    const maju = Math.min(1, Math.max(0, (now - m.mulai) / PISAH_MS));
    const t = maju * maju * (3 - 2 * maju);
    (this.data.links as GarisMesin[]).forEach((x, i) => (x.tekuk = m.ke[i].map((v, c) => m.dari[i][c] + (v - m.dari[i][c]) * t)));
    if (maju === 1) this.memisah = null;
    this.gambar.updatePositions();
    this.pasangDenyut();
  }

  /** Tempat tag sebuah garis: di tengah lengkungnya, atau agak ke ujung lain bila dibaca dari titik terpilih, karena di dekat titik itu garisnya berdesakan. */
  private letakTag(k: number, dari: number, v: Vector3): Vector3 {
    const g = this.data.links[k] as GarisMesin, a = g.source * 3, b = g.target * 3, p = this.posisi;
    const t = g.tekuk ?? keluar(p, a, b);
    const u = dari === g.source ? 0.64 : dari === g.target ? 0.36 : 0.5;
    const naik = 2 * u * (1 - u) * this.lengkung * CURVE_BOW * Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
    return v.set(p[a] + (p[b] - p[a]) * u + t[0] * naik, p[a + 1] + (p[b + 1] - p[a + 1]) * u + t[1] * naik, p[a + 2] + (p[b + 2] - p[a + 2]) * u + t[2] * naik);
  }

  // ---------- rupa ----------

  atur(baru: Partial<PilihanPeta>): void {
    const lama = this.pilihan;
    this.pilihan = { ...lama, ...baru };
    if (baru.putar || baru.kualitas) this.ringan = false;
    const berubah = (...k: (keyof PilihanPeta)[]) => k.some((x) => this.pilihan[x] !== lama[x]);
    this.terapkan();
    if (berubah('warna', 'palet')) this.tema();
    if (berubah('jarak', 'tolak', 'rongga', 'dimensi')) {
      if (this.jadi) {
        this.bentuk();
        this.pisahkan();
      } else {
        this.tataLetak.updateParams(this.fisika());
        this.pasangBola();
        this.sudahTenang = false;
      }
    } else if (berubah('lengkung', 'kualitas') && this.sudahTenang) this.pisahkan();
    if (berubah('dimensi')) this.pas();
    if (!this.sudahTenang) this.bingkaiUlang = true;
    this.bangun();
  }

  private terapkan(): void {
    const p = this.pilihan;
    const datar = p.dimensi === 2;
    this.rapat = Math.min(1, Math.sqrt(2000 / Math.max(this.data.nodes.length, 1)));      // peta padat: titik mengecil dan cahayanya turun, supaya tidak menjadi satu gumpalan putih
    this.gambar.setBloomParams({ radius: 0.35, threshold: 0.22, strength: p.cahaya * this.rapat });
    this.gambar.setNodeScale(p.titik * this.rapat);
    const m = this.data.links.length;
    this.tipis = datar && m > SERAT ? 0.3 : 1;                                             // bola yang digepengkan menumpuk semua garisnya di satu bidang
    this.gambar.setLinkOpacity(p.garis * this.tipis * Math.min(1, (6000 / Math.max(m, 1)) ** 0.9));      // makin banyak garisnya makin tipis, supaya titiknya tetap terlihat
    this.gambar.setLinkCurve(this.lengkung);
    this.gambar.setStarfieldEnabled(false);                                                // latarnya dari latar.ts
    this.gambar.setSpace({ nebula: 0, fieldStars: 0, clusterClouds: 0 });
    this.latar.atur(p.latar, p.terangLatar, this.opsi.gelap());
    this.kamera.cruiseEnabled = p.putar && !datar && !this.tenang && !this.ringan;
    this.kamera.setFramingElev(datar ? 89 : TEGAK);
    const c = this.kamera['controls'];
    c.enableRotate = !datar;
    c.minPolarAngle = 0;
    c.maxPolarAngle = datar ? 0 : Math.PI;
    c.touches.ONE = datar ? TOUCH.PAN : TOUCH.ROTATE;
    this.label.banyak = p.simpul ? p.nama : 0;
    this.label.tag = p.tag;
    this.label.segarkan();
    this.pilihTingkat();
  }

  private pilihTingkat(): void {
    const k = this.pilihan.kualitas;
    const hp = matchMedia('(pointer: coarse)').matches;
    const t = k === 'tinggi' ? TIERS.high : k === 'hemat' || hp ? TIERS.mobile : this.turun ? TIERS.low : TIERS.high;
    if (t === this.tingkat && this.w > 0) return;
    this.tingkat = t;
    this.gambar.applyTier(t, this.pilihan.cahaya * this.rapat);
    this.label.atur(t.hubLabels, t.neighborLabels);
  }

  /** Tema terang atau gelap, atau pilihan warna, berubah. */
  tema(): void {
    const gelap = this.opsi.gelap();
    this.wadah.classList.toggle('gx-daylight', !gelap);
    this.warnai();
    // Palet Galaxy View dibuat untuk latar gelap, jadi di tema terang digelapkan; rona kita sudah punya versi terangnya.
    const latar = new Color(getComputedStyle(this.wadah).getPropertyValue('--peta-latar').trim() || (gelap ? '#0c0b12' : '#ffffff')).multiplyScalar(gelap ? 3.1 : 1).getHex();      // di tema gelap penggambarnya menggelapkan bayangan sekitar tiga kali; diimbangi supaya sama dengan latar halaman
    this.gambar['scene'].fog?.color.set(latar);
    this.gambar.applyTokens(gelap ? { ...DEEP_SPACE, background: latar, starfield: false, space: false } : { ...DAYLIGHT, background: latar, motes: false, linkOpacityScale: 1.2, nodeLightness: warnaPalet(this.pilihan.palet) && this.pilihan.warna === 'bidang' ? DAYLIGHT.nodeLightness : null }, this.pilihan.cahaya * this.rapat);
    this.latar.atur(this.pilihan.latar, this.pilihan.terangLatar, gelap);
    this.pasangDenyut();
    this.bangun();
  }

  // ---------- memilih ----------

  /** Memilih satu titik (nomor asli) dan menerangi yang dua langkah darinya; -1 melepas. */
  pilih(luar: number, terbang: boolean, dariJelajah = false): void {
    if (!dariJelajah) this.jelajahan.abort();
    const i = this.dalam.get(luar) ?? -1;
    this.terpilih = i < 0 ? -1 : luar;
    if (i < 0) {
      this.lepasFokus();
    } else {
      const { depthOf, linkTier1, linkTier2 } = neighborhood(this.tetangga, i, 2);
      const satu = [...depthOf].filter(([, d]) => d === 1).map(([x]) => x);
      const jauh = REDUP.lain * this.rapat, dua = REDUP.dua * Math.min(1, 300 / depthOf.size);      // titik ramai di peta padat bisa punya ribuan tetangga dua langkah
      this.gambar.setFocus((x) => [REDUP.diri, REDUP.satu, dua][depthOf.get(x) ?? 3] ?? jauh);
      this.terangi(linkTier1, linkTier2.length > 600 ? [] : linkTier2, i);
      this.label.pilih(i, satu.sort((a, b) => (this.data.nodes[b]?.degree ?? 0) - (this.data.nodes[a]?.degree ?? 0)), (x) => depthOf.has(x));
      if (terbang) this.terbang(luar);
      this.bingkaiUlang = false;
    }
    this.bangun(this.denyut.jalan ? 12000 : DIAM_MS);
    this.opsi.saatPilih(this.terpilih);
  }

  /** Titik yang tetap terang selama tidak ada yang dipilih: hasil pencarian atau sumber sebuah catatan. */
  tandai(luar: number[]): void {
    const ada = this.tanda.size > 0;
    this.tanda = new Set(luar);
    if (this.terpilih < 0) this.lepasFokus();
    clearTimeout(this.tunggu);
    // Kamera menunggu pengguna selesai mengetik, lalu membingkai yang ditandai.
    if (ada || luar.length) this.tunggu = setTimeout(() => this.terpilih < 0 && this.pas(luar.length ? luar.map((l) => this.dalam.get(l) ?? -1).filter((i) => i >= 0) : undefined), 400);
    this.bangun();
  }

  private lepasFokus(): void {
    const di = (i: number) => this.tanda.has(this.luar[i]);
    this.gambar.setFocus(this.tanda.size ? (i) => (di(i) ? REDUP.diri : REDUP.lain * this.rapat) : null);
    this.terangi([], []);
    this.label.pilih(-1, this.tanda.size ? this.luar.map((_, i) => i).filter(di) : [], this.tanda.size ? di : null);
  }

  /** Menggeser tengah peta ke atas sebanyak `px`, bila tepi bawahnya tertutup lembar rincian. Tanpa itu, tengahnya di atas tombol alat. */
  geserTengah(px: number): void {
    this.geser = px;
    if (this.w > 0) this.gambar.camera.setViewOffset(this.w, this.h, 0, px > 0 ? px : Math.min(ALAT, this.h * 0.4) / 2, this.w, this.h);
    this.label.segarkan();
    this.bangun();
  }

  /** Menerangi garis; yang pertama berdenyut, menjauh dari titik terpilih atau searah jalur. */
  private terangi(satu: number[], dua: number[], asal: number | number[] = -1): void {
    this.gambar.setSelectedLinks(satu, dua);
    this.berdenyut = { garis: satu, asal };
    this.pasangDenyut();
  }

  private pasangDenyut(): void {
    const { garis, asal } = this.berdenyut;
    const urut = Array.isArray(asal) ? new Map(asal.map((x, k) => [x, k])) : null;
    const dari = (x: number) => (urut ? (urut.get(x) ?? 0) : x === asal ? 0 : 1);
    const v = new Vector3();
    const semua = this.data.links as GarisMesin[];
    // Tidak ada yang dipilih: beberapa garis di seluruh bola tetap berdenyut, seperti neuron yang saling memberi sinyal.
    const diam = !garis.length && !this.tanda.size;
    const isi = diam ? Array.from({ length: Math.min(DENYUT_DIAM, Math.ceil(semua.length / 3)) }, (_, k, n = Math.min(DENYUT_DIAM, Math.ceil(semua.length / 3))) => semua[Math.floor((k * semua.length) / n)]) : garis.slice(0, 160).map((k) => semua[k]);
    this.denyut.atur(
      this.tenang ? [] : diam ? isi : isi.map((l) => (dari(l.source) <= dari(l.target) ? l : { ...l, source: l.target, target: l.source })),
      (i) => this.gambar.nodePosition(i, v).toArray() as [number, number, number],
      this.lengkung,
      this.opsi.gelap() ? '#ffffff' : '#4c1d95',
      diam ? 0.6 : 1,
    );
  }

  private terbang(luar: number): void {
    const i = this.dalam.get(luar) ?? -1;
    if (i < 0) return;
    // Cukup jauh supaya kebanyakan tetangganya ikut terlihat; flyTo tetap menjepitnya ke batas terdekat dan terjauh Galaxy View.
    const letak = this.gambar.nodePosition(i, new Vector3());
    const jauh = [...neighborhood(this.tetangga, i, 1).depthOf.keys()].map((x) => this.gambar.nodePosition(x, new Vector3()).distanceTo(letak)).sort((a, b) => a - b);
    const lebar = (jauh[Math.floor(jauh.length * 0.75)] ?? 0) / (Math.tan((this.gambar.camera.fov * Math.PI) / 360) * Math.min(1, this.w / Math.max(this.h, 1)));
    this.kamera.flyTo(letak, Math.max(this.gambar.nodeRadius(i), lebar / FLY_TO.distancePerRadius), () => this.kamera.beginFocusOrbit(null));
    this.bangun();
  }

  /** Titik di sekitar satu titik (nomor asli, termasuk dirinya): dua langkah, atau satu langkah bila yang dua langkah sudah ratusan. */
  sekitar(luar: number): number[] {
    const i = this.dalam.get(luar);
    if (i === undefined) return [];
    const { depthOf } = neighborhood(this.tetangga, i, 2);
    return [...depthOf].filter(([, d]) => depthOf.size <= 300 || d < 2).map(([x]) => this.luar[x]);
  }

  /** Jalur terpendek antara dua titik, diterangi di peta. Kosong bila tidak tersambung. */
  jalur(dari: number, ke: number): number[] {
    const a = this.dalam.get(dari), b = this.dalam.get(ke);
    if (a === undefined || b === undefined) return [];
    const j = shortestPath(this.tetangga, a, b);
    if (j.length < 2) return [];
    const di = new Set(j);
    const langkah = new Set(j.slice(1).map((x, k) => [Math.min(x, j[k]), Math.max(x, j[k])].join()));
    const garis = this.data.links.map((l, k) => (langkah.has([Math.min(l.source, l.target), Math.max(l.source, l.target)].join()) ? k : -1)).filter((k) => k >= 0);
    this.gambar.setFocus((x) => (di.has(x) ? REDUP.diri : REDUP.lain * this.rapat));
    this.terangi(garis, [], j);
    this.label.pilih(-1, j, (x) => di.has(x));
    this.terpilih = -1;
    const titik = j.map((x) => this.gambar.nodePosition(x, new Vector3()));
    const pusat = titik.reduce((s, p) => s.add(p), new Vector3()).divideScalar(titik.length);
    this.kamera.resetView(pusat, Math.max(12, ...titik.map((p) => p.distanceTo(pusat))));
    this.bangun();
    return j.map((x) => this.luar[x]);
  }

  /** Kamera berkeliling sendiri: dari titik ke titik, atau menyusuri jalur. */
  jelajah(jalur?: number[]): void {
    if (this.jelajahan.isRunning) this.jelajahan.stop();
    else if (jalur) this.jelajahan.startGuided(jalur.map((l) => this.dalam.get(l) ?? -1).filter((i) => i >= 0), 1);
    else this.jelajahan.startWander(1);
    this.bangun();
  }

  // ---------- kamera ----------

  private get sempit(): number {
    return setengahPandang(this.gambar.camera.fov, this.w || 1, this.h || 1);
  }

  /** Layarnya berubah ukuran atau diputar: jarak kamera ikut, jadi bolanya tetap sebesar tadi dibanding kanvasnya. */
  private sesuaikan(sebelum: number): void {
    const u = this.pilihan.dimensi === 2 ? Math.tan : Math.sin;
    if (this.kamera.onPath) {
      if (this.terpilih >= 0) this.terbang(this.terpilih);
      else if (!this.jelajahan.isRunning) this.pas();
      return;
    }
    const t = this.kamera.target;
    this.gambar.camera.position.sub(t).multiplyScalar(u(sebelum) / u(this.sempit)).add(t);
  }

  /** Pusat dan radius yang menampung semua titik, atau hanya yang disebut (jalur). */
  private bingkaiSemua(hanya?: number[]): { pusat: Vector3; radius: number } {
    const isi = hanya ?? this.data.nodes.map((_, i) => i);
    const n = isi.length;
    const pusat = new Vector3();
    if (!n) return { pusat, radius: this.radius };
    const p = isi.map((i) => this.gambar.nodePosition(i, new Vector3()));
    for (const x of p) pusat.add(x);
    pusat.divideScalar(n);
    const separuh = (this.gambar.camera.fov * Math.PI) / 360, sempit = this.sempit;
    if (!hanya && (this.pilihan.dimensi === 3 || !this.sudahTenang)) {
      // Bola utuh: dari arah mana pun diputar, seluruhnya tetap di dalam layar. Selama masih menyusun, yang dibingkai ukuran akhirnya.
      if (!this.sudahTenang) pusat.set(0, 0, 0);
      const r = !this.sudahTenang ? this.jariPeta : p.map((x) => x.distanceTo(pusat)).sort((a, b) => a - b)[Math.min(n - 1, n < 1000 ? n - 1 : Math.floor(n * 0.98))];
      const jauh = (Math.max(r, 12) * 1.08) / Math.sin(sempit);
      return { pusat, radius: (jauh * Math.sin(separuh)) / PEMBINGKAI };
    }
    // Jarak kamera yang pas menampung tiap titik, dihitung dari letaknya di layar. Peta 3D bisa berputar, jadi lebarnya diukur mengelilingi sumbu tegak.
    const datar = this.pilihan.dimensi === 2;
    const tegak = datar ? Math.PI / 2 : (TEGAK * Math.PI) / 180;
    const bebas = this.h > 0 ? Math.tan(setengahPandang(this.gambar.camera.fov, Infinity, this.h)) : Math.tan(separuh);
    const rasio = this.w > 0 && this.h > 0 ? (this.w / this.h) * (Math.tan(separuh) / bebas) : 1;
    const perlu = p.map((x) => {
      const d = x.sub(pusat);
      const samping = datar ? Math.abs(d.z) : Math.hypot(d.x, d.z);
      const atas = datar ? Math.abs(d.x) : Math.abs(d.y) * Math.cos(tegak) + samping * Math.sin(tegak);
      return Math.max(atas, samping / rasio) / bebas + (datar ? 0 : samping * 0.5);
    }).sort((a, b) => a - b);
    const jarak = Math.max(perlu[Math.min(n - 1, Math.floor(n * 0.97))] * (hanya ? 1.35 : 1.14), hanya ? 40 : this.radius);
    return { pusat, radius: (jarak * Math.sin(separuh)) / PEMBINGKAI };
  }

  pas(hanya?: number[]): void {
    this.bingkaiUlang = false;
    const f = this.bingkaiSemua(hanya);
    this.kamera.resetView(f.pusat, f.radius, () => this.kamera.beginFocusOrbit(null));
    this.bangun();
  }

  perbesar(kali: number): void {
    this.bingkaiUlang = false;
    const t = this.kamera.target;
    this.kamera.cancelMotion();
    this.gambar.camera.position.sub(t).multiplyScalar(1 / kali).add(t);
    this.bangun();
  }

  // ---------- sentuhan ----------

  /** Jari-jari bola di ruang peta: shader Galaxy View memakai ukuran titik sebagai garis tengahnya. */
  private jariDunia(i: number): number {
    return this.gambar.nodeRadius(i) * this.pilihan.titik * this.rapat * 0.46;
  }

  /** Jari-jari bola di layar, dalam piksel. */
  private jariLayar(i: number): number {
    return (this.jariDunia(i) * this.h) / (2 * Math.tan((this.gambar.camera.fov * Math.PI) / 360) * Math.max(this.gambar.cameraDistanceTo(i), 1));
  }

  /** Titik yang ditekan: bola yang kena (terdekat ke kamera), atau pusat terdekat dalam `sela` piksel. */
  private diBawah(x: number, y: number, sela: number): number {
    let kena = -1;
    let jauh = Infinity;
    for (let i = 0; i < this.data.nodes.length; i++) {
      const p = this.gambar.projectNode(i, this.w, this.h);
      if (p.behind || Math.hypot(p.x - x, p.y - y) > this.jariLayar(i)) continue;
      const d = this.gambar.cameraDistanceTo(i);
      if (d < jauh) {
        jauh = d;
        kena = i;
      }
    }
    return kena >= 0 ? kena : this.gambar.pickNearest(x, y, this.w, this.h, sela);
  }

  private dengar<K extends keyof HTMLElementEventMap>(jenis: K, fn: (e: HTMLElementEventMap[K]) => void, opsi?: AddEventListenerOptions): void {
    this.kanvas.addEventListener(jenis, fn, opsi);
    this.lepasan.push(() => this.kanvas.removeEventListener(jenis, fn, opsi));
  }

  private pasangSentuhan(): void {
    let x0 = 0;
    let y0 = 0;
    let jari = 0;
    const letak = (e: MouseEvent) => {
      const k = this.kanvas.getBoundingClientRect();
      return [e.clientX - k.left, e.clientY - k.top] as const;
    };
    this.dengar('pointerdown', (e) => {
      jari = e.isPrimary ? 1 : jari + 1;
      [x0, y0] = [e.clientX, e.clientY];
      this.bingkaiUlang = false;
      if (this.pilihan.dimensi === 2) this.kamera['controls'].mouseButtons.LEFT = MOUSE.PAN;
      this.bangun();
    }, { capture: true });
    this.dengar('pointerup', (e) => {
      if (jari !== 1 || e.button !== 0 || e.ctrlKey || e.metaKey || Math.hypot(e.clientX - x0, e.clientY - y0) > (e.pointerType === 'touch' ? 10 : 5)) return;
      const [x, y] = letak(e);
      const i = this.diBawah(x, y, e.pointerType === 'touch' ? 22 : 14);
      this.pilih(i < 0 ? -1 : this.luar[i], true);
    });
    let sibuk = false;
    this.dengar('pointermove', (e) => {
      if (e.buttons) this.bangun();
      if (e.pointerType !== 'mouse' || sibuk) return;
      sibuk = true;
      setTimeout(() => {
        sibuk = false;
        const [x, y] = letak(e);
        const i = this.diBawah(x, y, 10);
        this.kanvas.style.cursor = i >= 0 ? 'pointer' : 'grab';
        this.label.layang(i);
        this.bangun(300);
      }, 30);
    });
    this.dengar('touchmove', () => this.bangun(), { passive: true });
    this.dengar('wheel', () => this.bangun(), { passive: true });
    this.dengar('keydown', (e) => {
      if (e.key === 'Escape' && this.terpilih >= 0) {
        this.pilih(-1, false);
        e.stopPropagation();
      } else if (e.key === '+' || e.key === '=') this.perbesar(1.25);
      else if (e.key === '-') this.perbesar(0.8);
      this.bangun();
    });
    const hilang = (e: Event) => {
      e.preventDefault();
      this.opsi.saatHilang?.();
    };
    this.kanvas.addEventListener('webglcontextlost', hilang);
    this.lepasan.push(() => this.kanvas.removeEventListener('webglcontextlost', hilang));
  }

  private pasangUkuran(): void {
    const ukur = () => {
      const { clientWidth: w, clientHeight: h } = this.wadah;
      if (w < 2 || h < 2 || (w === this.w && h === this.h)) return;
      const pertama = this.w === 0, sebelum = this.sempit;
      [this.w, this.h] = [w, h];
      this.gambar.resize(w, h);
      this.geserTengah(this.geser);
      if (this.data.nodes.length) {
        if (pertama) {
          const f = this.bingkaiSemua();
          this.kamera.setInitialFraming(f.pusat, f.radius);
        } else this.sesuaikan(sebelum);
      }
      this.bangun();
    };
    const ro = new ResizeObserver(ukur);
    ro.observe(this.wadah);
    const io = new IntersectionObserver((e) => {
      this.terlihat = e[e.length - 1].isIntersecting;
      this.putaran.resetClock();
    });
    io.observe(this.wadah);
    this.lepasan.push(() => ro.disconnect(), () => io.disconnect());
    ukur();
  }

  // ---------- putaran gambar ----------

  /** Menggambar paling tidak selama `ms` lagi. */
  private bangun(ms = DIAM_MS): void {
    this.aktifSampai = Math.max(this.aktifSampai, performance.now() + ms);
  }

  private langkah(now: number, sebelum: number | null): void {
    if (!this.terlihat || document.hidden || this.w < 2) return;
    const bergerak = !this.sudahTenang || this.jelajahan.isRunning || this.kamera.cruiseEnabled || this.kamera.onPath || this.gambar.revealing;
    if (!bergerak && now > this.aktifSampai) return;
    const santai = this.sudahTenang && now > this.aktifSampai && !this.jelajahan.isRunning && !this.kamera.onPath && !this.memisah;
    if (santai && now - this.digambar < SANTAI_MS) return;
    const dari = sebelum !== null && sebelum - this.digambar < SANTAI_MS * 2 ? Math.min(sebelum, this.digambar) : sebelum;      // gambar yang dilewati ikut dihitung waktunya
    this.digambar = now;
    const lewat = elapsedFrameSeconds(now, dari);
    const beda = frameDeltaSeconds(now, dari);
    // Beberapa langkah tiap gambar selama masih sempat, jadi bolanya terbentuk dalam satu sampai dua detik.
    let menyusun = this.tataLetak.step();
    for (let k = 0, batas = performance.now() + 8; menyusun && k < 3 && performance.now() < batas; k++) menyusun = this.tataLetak.step();
    if (menyusun) {
      this.ratakan();
      this.gambar.updatePositions();
      if (this.denyut.jalan) this.pasangDenyut();
    } else if (!this.sudahTenang) {
      this.sudahTenang = true;
      this.pisahkan();
      if (this.bingkaiUlang) this.pas();
      this.bangun();
    }
    this.lanjutPisah(now);
    this.jelajahan.tick(lewat);
    this.kamera.update(now, lewat, beda);
    this.denyut.gambar(beda);
    const c = this.gambar.camera.position;
    const pindah = c.distanceTo(this.kameraLalu) > 0.0005 * c.distanceTo(this.kamera.target);
    this.kameraLalu.copy(c);
    // Garisnya berurutan dari yang terkuat, jadi yang tidak digambar selalu yang paling lemah.
    const m = this.data.links.length, tampil = Math.ceil(m * this.pilihan.banyak);
    this.gambar['linkGeometry']?.setDrawRange(0, (this.ringan && pindah ? Math.min(tampil, GARIS_BANYAK) : tampil) * 2 * this.gambar['linkK']);
    this.serat.selaras(m, tampil, this.pilihan.garis * this.tipis, this.gambar['focusActive']);
    const jauh = c.distanceTo(this.kamera.target);
    const kabut = this.gambar['scene'].fog as Fog;
    kabut.near = Math.max(0, jauh - this.jariPeta);
    kabut.far = jauh + this.jariPeta * (0.7 + this.rapat);                               // peta padat: sisi belakang bolanya hilang, supaya yang depan terbaca
    this.latar.selaras(this.gambar.camera, this.kamera.target, this.jariPeta, this.kanvas.clientHeight * this.gambar.renderer.getPixelRatio(), beda, this.kamera.cruiseEnabled);
    this.gambar.render(beda, lewat);
    this.label.gambarUlang(this.w, this.h, this.gambar.camera.position.distanceTo(this.kamera.target), now, (i) => this.jariLayar(i));
    this.jaga(now, santai);
  }

  /** Laptop yang terus di bawah 30 gambar per detik turun ke mutu rendah; pada peta besar, perangkat apa pun di bawah 20 menggambar lebih ringan. */
  private jaga(now: number, santai: boolean): void {
    this.bingkai.push(now);
    if (!this.ringan && this.pilihan.kualitas !== 'tinggi' && this.data.links.length > GARIS_BANYAK && this.bingkai.length > 24) {
      const b = this.bingkai.slice(-24);
      if (now - b[0] > 1150 && now - b[0] < 60_000) {
        this.ringan = true;
        this.terapkan();
      }
    }
    while (this.bingkai.length > 24 && this.bingkai[0] < now - 1000) this.bingkai.shift();
    if (now - this.cekTerakhir < 5000) return;
    this.cekTerakhir = now;
    if (this.turun || !this.sudahTenang || santai || this.pilihan.kualitas !== 'otomatis') return;
    this.lambat = this.bingkai.filter((t) => t > now - 1000).length < 30 ? this.lambat + 1 : 0;
    if (this.lambat < 3) return;
    this.turun = true;
    this.pilihTingkat();
  }

  lepas(): void {
    clearTimeout(this.tunggu);
    this.putaran.dispose();
    for (const fn of this.lepasan) fn();
    this.jelajahan.abort();
    this.tataLetak.dispose();
    this.label.lepas();
    this.denyut.lepas();
    this.serat.lepas();
    this.latar.lepas();
    this.kamera.dispose();
    this.gambar.dispose();
  }
}
