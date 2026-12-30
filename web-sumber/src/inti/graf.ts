// Graf Visual (sama dengan aplikasi HP): RAW (catatan apa adanya dari pengguna) dan
// POLISHED (dirapikan AI tanpa pengetahuan luar). Keduanya graf simpul dan garis.

export type Ruang = 'raw' | 'polished';
export type JenisSimpul = 'catatan' | 'konsep' | 'bidang' | 'topik';

export interface Simpul {
  id: string;
  label: string;
  jenis: JenisSimpul;
  waktu?: string;
  isi: string;
  /** Id catatan RAW asal (untuk simpul POLISHED). */
  sumber: string[];
  /** Putaran 19: isi POLISHED pernah diubah pengguna. */
  diubah_manual?: boolean;
  /** Jumlah sumber RAW yang sudah dihapus pengguna. */
  sumber_hilang?: number;
  /** RAW: hasil_belajar (bahan) atau jawaban_assessment (hanya ditampilkan, #96). */
  jenis_raw?: string;
  /** RAW: bidang catatan ini, untuk warna di peta (#142). */
  bidang?: string;
  /** POLISHED: hasil kuis atas catatan ini (#96); hanya angka. */
  uji?: { benar: number; salah: number; terakhir: string | null };
}

export interface Garis {
  dari: string;
  ke: string;
  alasan: string;
  /** Tag garisnya (#143), satu kata sampai satu frasa: [dilihat dari `dari`, dilihat dari `ke`]. */
  tag?: [string, string];
  /** induk (hierarki bidang > topik > konsep) atau istilah (kaitan biasa). */
  jenis?: 'induk' | 'istilah' | string;
  /** Jumlah istilah yang sama; makin banyak makin tebal garisnya. */
  bobot?: number;
}

function jenisDari(s: unknown): JenisSimpul {
  return s === 'catatan' || s === 'konsep' || s === 'bidang' ? s : 'topik';
}

export class Graf {
  readonly simpul: Simpul[];
  readonly garis: Garis[];
  private peta = new Map<string, Simpul>();
  private tetanggaPeta = new Map<string, Set<string>>();

  constructor(simpul: Simpul[], garis: Garis[]) {
    this.simpul = simpul;
    for (const s of simpul) {
      this.peta.set(s.id, s);
      this.tetanggaPeta.set(s.id, new Set());
    }
    // Garis ke simpul yang tidak ada, ke diri sendiri, dan garis kembar dibuang.
    const lihat = new Set<string>();
    this.garis = [];
    for (const g of garis) {
      if (g.dari === g.ke || !this.peta.has(g.dari) || !this.peta.has(g.ke)) continue;
      const k = g.dari < g.ke ? `${g.dari}|${g.ke}` : `${g.ke}|${g.dari}`;
      if (lihat.has(k)) continue;
      lihat.add(k);
      this.garis.push(g);
      this.tetanggaPeta.get(g.dari)!.add(g.ke);
      this.tetanggaPeta.get(g.ke)!.add(g.dari);
    }
  }

  get kosong(): boolean {
    return this.simpul.length === 0;
  }

  cari(id: string): Simpul | undefined {
    return this.peta.get(id);
  }

  tetangga(id: string): Set<string> {
    return this.tetanggaPeta.get(id) ?? new Set();
  }

  derajat(id: string): number {
    return this.tetangga(id).size;
  }

  garisAntara(a: string, b: string): Garis | undefined {
    return this.garis.find((g) => (g.dari === a && g.ke === b) || (g.dari === b && g.ke === a));
  }

  /** Simpul yang labelnya memuat kata (abaikan huruf besar/kecil). */
  cocok(kata: string): Set<string> {
    const k = kata.trim().toLowerCase();
    if (k === '') return new Set();
    return new Set(this.simpul.filter((s) => s.label.toLowerCase().includes(k)).map((s) => s.id));
  }

  /** Id yang benar-benar ada di graf ini. */
  yangAda(ids: Iterable<string>): Set<string> {
    const h = new Set<string>();
    for (const i of ids) if (this.peta.has(i)) h.add(i);
    return h;
  }
}

const bulat = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Membaca JSON dari server; bidang yang tidak dikenal diabaikan. */
export function grafDariJson(j: unknown): Graf {
  const o = (typeof j === 'object' && j !== null ? j : {}) as Record<string, unknown>;
  const simpul: Simpul[] = [];
  if (Array.isArray(o.simpul)) {
    for (const s of o.simpul) {
      if (typeof s !== 'object' || s === null) continue;
      const r = s as Record<string, unknown>;
      if (typeof r.id !== 'string') continue;
      const u = typeof r.uji === 'object' && r.uji !== null ? (r.uji as Record<string, unknown>) : null;
      const uji = u ? { benar: bulat(u.benar), salah: bulat(u.salah), terakhir: typeof u.terakhir === 'string' ? u.terakhir : null } : null;
      simpul.push({
        id: r.id,
        label: typeof r.label === 'string' ? r.label : '',
        jenis: jenisDari(r.jenis),
        waktu: typeof r.waktu === 'string' ? r.waktu : undefined,
        isi: typeof r.isi === 'string' ? r.isi : '',
        sumber: Array.isArray(r.sumber) ? r.sumber.filter((x): x is string => typeof x === 'string') : [],
        ...(r.diubah_manual === true ? { diubah_manual: true } : {}),
        ...(typeof r.sumber_hilang === 'number' && r.sumber_hilang > 0 ? { sumber_hilang: r.sumber_hilang } : {}),
        ...(typeof r.jenis_raw === 'string' ? { jenis_raw: r.jenis_raw } : {}),
        ...(typeof r.bidang === 'string' ? { bidang: r.bidang } : {}),
        ...(uji && uji.benar + uji.salah > 0 ? { uji } : {}),
      });
    }
  }
  const garis: Garis[] = [];
  if (Array.isArray(o.garis)) {
    for (const g of o.garis) {
      if (typeof g !== 'object' || g === null) continue;
      const r = g as Record<string, unknown>;
      if (typeof r.dari !== 'string' || typeof r.ke !== 'string') continue;
      const bobot = bulat(r.bobot);
      const tag = Array.isArray(r.tag) && r.tag.length === 2 && r.tag.every((x) => typeof x === 'string' && x !== '' && x.length <= 40) ? (r.tag as [string, string]) : null;
      garis.push({
        dari: r.dari,
        ke: r.ke,
        alasan: typeof r.alasan === 'string' ? r.alasan : '',
        jenis: typeof r.jenis === 'string' ? r.jenis : 'istilah',
        ...(bobot > 0 ? { bobot } : {}),
        ...(tag ? { tag } : {}),
      });
    }
  }
  return new Graf(simpul, garis);
}

/** Jari-jari dasar menurut tingkat: bidang paling besar, lalu topik, lalu konsep dan catatan. */
export function jariDasar(j: JenisSimpul): number {
  switch (j) {
    case 'bidang':
      return 12;
    case 'topik':
      return 8;
    default:
      return 5;
  }
}

/** Jari-jari simpul: dasar per tingkat ditambah derajat, seperti Obsidian. */
export function jariSimpul(g: Graf, id: string): number {
  const s = g.cari(id);
  const dasar = s ? jariDasar(s.jenis) : 5;
  return dasar + Math.min(Math.sqrt(g.derajat(id)) * 2, 10);
}

const namaBidang = (s: string) => s.trim().replace(/^./, (h) => h.toUpperCase()) || 'Umum';

/** Bidang tiap simpul: RAW membawanya dari server, POLISHED mewarisinya lewat garis induk (bidang > topik > konsep). */
export function bidangSimpul(g: Graf): Map<string, string> {
  const h = new Map<string, string>();
  const anak = new Map<string, string[]>();
  for (const x of g.garis) if (x.jenis === 'induk') anak.set(x.dari, [...(anak.get(x.dari) ?? []), x.ke]);
  for (const b of g.simpul.filter((s) => s.jenis === 'bidang')) {
    const antre = [b.id];
    for (let id = antre.pop(); id !== undefined; id = antre.pop()) {
      if (h.has(id)) continue;
      h.set(id, namaBidang(b.label));
      antre.push(...(anak.get(id) ?? []));
    }
  }
  for (const s of g.simpul) if (!h.has(s.id)) h.set(s.id, namaBidang(s.bidang ?? ''));
  return h;
}
