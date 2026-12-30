import type { ItemAntrean } from './model';

// Klien API v0.2 dari browser. Origin sama dengan server (/v1), jadi tanpa CORS.
// Jangan kirim X-App-Versi (aturan sesi VPS untuk klien web).

/** Kemampuan klien: soal kuis ikut salinan bank, graf Polished berhierarki (putaran 19), hasil kerja AI yang bisa dilaporkan (#102). */
export const KAP_APP = 'kuis,hierarki,hasil';

export class GalatApi extends Error {
  constructor(
    readonly status: number,
    readonly kode: string,
    pesan: string,
    readonly rinci: Record<string, unknown> = {},
  ) {
    super(pesan);
  }
  get tidakTerhubung(): boolean {
    return this.status === 0;
  }
  get galatServer(): boolean {
    return this.status >= 500;
  }
  get ulangSetelahDetik(): number | null {
    const v = this.rinci['ulang_setelah_detik'];
    return typeof v === 'number' ? v : null;
  }
  get sisaPercobaan(): number | null {
    const v = this.rinci['sisa_percobaan'];
    return typeof v === 'number' ? v : null;
  }
}

export interface HasilMasuk {
  token: string;
  akunId: string;
  zonaWaktu: string;
}
export interface HasilMinta {
  berlakuDetik: number;
  ulangSetelahDetik: number;
}
export interface Peristiwa {
  id: string;
  jenis: string;
  waktu: string;
  data: Record<string, unknown>;
}
export interface HalamanTarik {
  kursor: string;
  adaLagi: boolean;
  peristiwa: Peristiwa[];
  /** Hanya pada tarikan penuh: halaman pertama dan terakhir potret. Server lama tidak mengirimnya. */
  potret?: { awal: boolean; akhir: boolean };
}
export interface HasilItem {
  id: string;
  status: string;
  /** Untuk `duplikat`: hasil saat butir ini pertama kali diproses. */
  asliStatus?: string;
  kode?: string;
  pesan?: string;
  topikId?: string;
}

export interface Perangkat {
  id: string;
  nama: string;
  dibuat: string;
  terakhir: string;
  ini: boolean;
}

// ── Raw dan penilaian (putaran 16) ─────────────────────────────────────────
/** Sesi kuis yang dirangkum menjadi satu entri Raw (#96). */
export interface JumlahKuis {
  benar: number;
  salah: number;
}
export type SumberRaw =
  | { jenis: 'learning_list'; topik_id: string; judul?: string; bidang?: string[] }
  | { jenis: 'assessment'; soal_id: string; jenis_assessment?: string; jenis_nama?: string; pertanyaan?: string }
  | { jenis: 'kuis'; soal_id: string; jenis_assessment?: string; pertanyaan?: string; bidang?: string; sesi_id?: string; jumlah?: JumlahKuis }
  | { jenis: 'bebas' };

/** Hasil pemeriksaan jawaban, urut seperti di layar: lima untuk soal menulis, dua untuk kuis, dan yang belum diperiksa. */
export const HASIL_JAWAB = [
  ['tepat', 'Tepat'],
  ['kurang_lengkap', 'Kurang lengkap'],
  ['bertentangan', 'Bertentangan'],
  ['tidak_menjawab', 'Tidak menjawab'],
  ['bukan_jawaban', 'Bukan jawaban'],
  ['menunggu', 'Belum diperiksa'],
  ['benar', 'Kuis benar'],
  ['salah', 'Kuis salah'],
] as const;
export type HasilJawab = (typeof HASIL_JAWAB)[number][0];
export const namaHasil = (h: HasilJawab): string => HASIL_JAWAB.find(([k]) => k === h)![1];
const hasilSah = (v: unknown): HasilJawab | null => HASIL_JAWAB.find(([k]) => k === v)?.[0] ?? null;
/** Kritik atas satu jawaban: apa yang kurang, sebabnya, dan cara memperbaikinya. */
export interface KritikJawaban {
  kurang: string | null;
  sebab: string | null;
  cara: string | null;
}
/** Satu poin kunci jawaban esai dan putusannya. */
export interface PoinEsai {
  poin: string;
  putusan: 'ya' | 'sebagian' | 'tidak' | 'bertentangan';
  kutipan: string | null;
}
export type NilaiRaw =
  | null
  | { jenis: 'assessment'; nilai: number; hasil?: HasilJawab; catatan?: string; poin?: PoinEsai[]; kritik?: KritikJawaban }
  | { jenis: 'kuis'; benar: boolean; jumlah?: JumlahKuis };

export interface EntriRaw {
  id: string;
  jenis: string;
  hari: string;
  dibuat: string;
  teks: string;
  karakter: number;
  sumber: SumberRaw | null;
  nilai: NilaiRaw;
}
export interface HalamanRaw {
  entri: EntriRaw[];
  adaLagi: boolean;
  kursor: string | null;
}

export interface Ringkas {
  n: number;
  tertinggi: number;
  terendah: number;
  rata: number;
}
export interface EntriPenilaian {
  id: string;
  jenis: string;
  hari: string;
  dibuat: string;
  karakter: number;
  bidang: string[];
  topik_id: string | null;
}
export type HitungHasil = Record<HasilJawab, number>;
export interface Penilaian {
  entri: EntriPenilaian[];
  karakter: { semua: Ringkas; akhir_10: Ringkas; akhir_100: Ringkas };
  per_bidang: {
    bidang: string;
    hasil_belajar: number;
    jawaban: number;
    karakter_rata: number;
    hasil: HitungHasil;
  }[];
  hasil: HitungHasil;
  membaca: Membaca;
}
/** Lama membaca berkas di halaman Bacaan; harinya WIB, dan hari tanpa membaca tidak dikirim. */
export interface Membaca {
  hari_ini: string;
  total: number;
  per_hari: { hari: string; detik: number }[];
  per_berkas: { id: string; nama: string; detik: number; terakhir: string; terhapus: boolean; hal: number | null; halaman: number | null; selesai: boolean }[];
}

/** Antarmuka supaya penyinkron bisa diuji dengan klien palsu. */
export interface KlienApi {
  sehat(): Promise<boolean>;
  /** Keadaan AI menurut server saat pemeriksaan terakhir (siap, gateway_mati, ...); null bila tidak disebut. */
  readonly ai?: string | null;
  otpMinta(nomor: string, deviceId: string, namaPerangkat: string): Promise<HasilMinta>;
  otpPeriksa(nomor: string, deviceId: string, kode: string): Promise<HasilMasuk>;
  keluar(token: string): Promise<void>;
  kirim(token: string, items: ItemAntrean[]): Promise<HasilItem[]>;
  tarik(token: string, kursor: string | null, batas?: number): Promise<HalamanTarik>;
  paket(token: string, id: string): Promise<string>;
  graf(token: string, ruang: 'raw' | 'polished'): Promise<unknown>;
  raw(token: string, kursor: string | null, batas?: number): Promise<HalamanRaw>;
  penilaian(token: string): Promise<Penilaian>;
  perangkat(token: string): Promise<Perangkat[]>;
  cabutPerangkat(token: string, id: string): Promise<void>;
  /** Rute JSON berbearer lain (putaran 19: kuis, manual, cari, debat). */
  json(metode: string, jalur: string, token: string, opsi?: { badan?: unknown; biner?: Blob; query?: Record<string, string>; batasMs?: number; tahan?: boolean }): Promise<Record<string, unknown>>;
}

const angka = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const angkaAtauNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function ringkas(v: unknown): Ringkas {
  const o = adalahObj(v) ? v : {};
  return { n: angka(o['n']), tertinggi: angka(o['tertinggi']), terendah: angka(o['terendah']), rata: angka(o['rata']) };
}
const hitungHasil = (v: unknown): HitungHasil => {
  const o = adalahObj(v) ? v : {};
  return Object.fromEntries(HASIL_JAWAB.map(([k]) => [k, angka(o[k])])) as HitungHasil;
};

export function penilaianDariJson(j: unknown): Penilaian {
  const o = adalahObj(j) ? j : {};
  const k = adalahObj(o['karakter']) ? o['karakter'] : {};
  const daftar = (v: unknown) => (Array.isArray(v) ? v.filter(adalahObj) : []);
  const teks = (v: unknown) => (typeof v === 'string' ? v : '');
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    entri: daftar(o['entri']).map((e) => ({
      id: teks(e['id']),
      jenis: teks(e['jenis']),
      hari: teks(e['hari']),
      dibuat: teks(e['dibuat']),
      karakter: angka(e['karakter']),
      bidang: strs(e['bidang']),
      topik_id: typeof e['topik_id'] === 'string' ? e['topik_id'] : null,
    })),
    karakter: { semua: ringkas(k['semua']), akhir_10: ringkas(k['akhir_10']), akhir_100: ringkas(k['akhir_100']) },
    per_bidang: daftar(o['per_bidang']).map((b) => ({
      bidang: teks(b['bidang']),
      hasil_belajar: angka(b['hasil_belajar']),
      jawaban: angka(b['jawaban']),
      karakter_rata: angka(b['karakter_rata']),
      hasil: hitungHasil(b['hasil']),
    })),
    hasil: hitungHasil(o['hasil']),
    membaca: membacaDariJson(o['membaca']),
  };
}
function membacaDariJson(v: unknown): Membaca {
  const o = adalahObj(v) ? v : {};
  const daftar = (x: unknown) => (Array.isArray(x) ? x.filter(adalahObj) : []);
  const teks = (x: unknown) => (typeof x === 'string' ? x : '');
  return {
    hari_ini: teks(o['hari_ini']),
    total: angka(o['total']),
    per_hari: daftar(o['per_hari']).map((x) => ({ hari: teks(x['hari']), detik: angka(x['detik']) })),
    per_berkas: daftar(o['per_berkas']).map((x) => ({
      id: teks(x['id']),
      nama: teks(x['nama']),
      detik: angka(x['detik']),
      terakhir: teks(x['terakhir']),
      terhapus: x['terhapus'] === true,
      hal: angkaAtauNull(x['hal']),
      halaman: angkaAtauNull(x['halaman']),
      selesai: x['selesai'] === true,
    })),
  };
}

function jumlahKuis(v: unknown): JumlahKuis | undefined {
  return adalahObj(v) && typeof v['benar'] === 'number' && typeof v['salah'] === 'number' ? { benar: v['benar'], salah: v['salah'] } : undefined;
}

function sumberDariJson(v: unknown): SumberRaw | null {
  if (!adalahObj(v) || typeof v['jenis'] !== 'string') return null;
  const { jumlah: j, ...sisa } = v;
  const jumlah = jumlahKuis(j);
  return { ...sisa, ...(jumlah ? { jumlah } : {}) } as SumberRaw;
}

const isiAtauNull = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null);
function poinDariJson(v: unknown): PoinEsai[] {
  const poin: PoinEsai[] = [];
  for (const p of Array.isArray(v) ? v.filter(adalahObj) : []) {
    const putusan = p['putusan'];
    if (typeof p['poin'] === 'string' && (putusan === 'ya' || putusan === 'sebagian' || putusan === 'tidak' || putusan === 'bertentangan')) poin.push({ poin: p['poin'], putusan, kutipan: isiAtauNull(p['kutipan']) });
  }
  return poin;
}
function kritikDariJson(v: unknown): KritikJawaban | null {
  if (!adalahObj(v)) return null;
  const k = { kurang: isiAtauNull(v['kurang']), sebab: isiAtauNull(v['sebab']), cara: isiAtauNull(v['cara']) };
  return k.kurang || k.sebab || k.cara ? k : null;
}

/** Satu soal yang sudah dijawab, dengan semua yang perlu untuk melihatnya lagi. */
export interface JawabanSoal {
  id: string;
  soal_id: string;
  /** memilih = kuis, menulis = jawaban dengan kata sendiri. */
  cara: 'memilih' | 'menulis';
  jenis: string;
  jenis_nama?: string;
  bidang: string | null;
  waktu: string;
  pertanyaan: string;
  hasil: HasilJawab;
  jawaban: string;
  poin: PoinEsai[];
  kritik: KritikJawaban | null;
  pilihan: Record<string, string>;
  dipilih: string | null;
  kunci: string | null;
}
export interface HalamanJawaban {
  butir: JawabanSoal[];
  kursor: string | null;
}
export function jawabanDariJson(j: unknown): HalamanJawaban {
  const o = adalahObj(j) ? j : {};
  const butir: JawabanSoal[] = [];
  for (const b of Array.isArray(o['butir']) ? o['butir'].filter(adalahObj) : []) {
    const hasil = hasilSah(b['hasil']);
    if (typeof b['id'] !== 'string' || typeof b['soal_id'] !== 'string' || hasil === null) continue;
    const nama = isiAtauNull(b['jenis_nama']);
    butir.push({
      id: b['id'],
      soal_id: b['soal_id'],
      cara: b['cara'] === 'memilih' ? 'memilih' : 'menulis',
      jenis: String(b['jenis'] ?? ''),
      ...(nama ? { jenis_nama: nama } : {}),
      bidang: isiAtauNull(b['bidang']),
      waktu: String(b['waktu'] ?? ''),
      pertanyaan: String(b['pertanyaan'] ?? ''),
      hasil,
      jawaban: String(b['jawaban'] ?? ''),
      poin: poinDariJson(b['poin']),
      kritik: kritikDariJson(b['kritik']),
      pilihan: adalahObj(b['pilihan']) ? Object.fromEntries(Object.entries(b['pilihan']).map(([k, v]) => [k, String(v ?? '')])) : {},
      dipilih: isiAtauNull(b['dipilih']),
      kunci: isiAtauNull(b['kunci']),
    });
  }
  return { butir, kursor: o['ada_lagi'] === true ? isiAtauNull(o['kursor']) : null };
}

/** Nilai yang bentuknya tidak dikenal dibuang, supaya satu data rusak tidak menjatuhkan layar. */
function nilaiDariJson(v: unknown): NilaiRaw {
  if (!adalahObj(v)) return null;
  const teks = isiAtauNull;
  if (v['jenis'] === 'assessment') {
    if (typeof v['nilai'] !== 'number') return null;
    const catatan = teks(v['catatan']);
    const poin = poinDariJson(v['poin']);
    const hasil = hasilSah(v['hasil']);
    const kritik = kritikDariJson(v['kritik']);
    return { jenis: 'assessment', nilai: v['nilai'], ...(hasil ? { hasil } : {}), ...(catatan ? { catatan } : {}), ...(poin.length > 0 ? { poin } : {}), ...(kritik ? { kritik } : {}) };
  }
  if (v['jenis'] === 'kuis') {
    const jumlah = jumlahKuis(v['jumlah']);
    return { jenis: 'kuis', benar: v['benar'] === true, ...(jumlah ? { jumlah } : {}) };
  }
  return null;
}

export function entriRawDariJson(e: Obj): EntriRaw {
  const teks = typeof e['teks'] === 'string' ? e['teks'] : '';
  return {
    id: String(e['id'] ?? ''),
    jenis: String(e['jenis'] ?? ''),
    hari: String(e['hari'] ?? ''),
    dibuat: String(e['dibuat'] ?? ''),
    teks,
    karakter: typeof e['karakter'] === 'number' ? e['karakter'] : [...teks].length,
    sumber: sumberDariJson(e['sumber']),
    nilai: nilaiDariJson(e['nilai']),
  };
}

type Obj = Record<string, unknown>;
const adalahObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export class KlienApiHttp implements KlienApi {
  ai: string | null = null;
  constructor(
    private readonly dasar = '/v1',
    private readonly batasMs = 15000,
    private readonly ambil: typeof fetch = (...a) => fetch(...a),
  ) {}

  private async minta(
    metode: string,
    jalur: string,
    opsi: { token?: string; badan?: unknown; biner?: Blob; query?: Record<string, string>; batasMs?: number; teks?: boolean; tahan?: boolean } = {},
  ): Promise<{ json: Obj; teks: string }> {
    const q = opsi.query ? '?' + new URLSearchParams(opsi.query).toString() : '';
    const kendali = new AbortController();
    const waktu = setTimeout(() => kendali.abort(), opsi.batasMs ?? this.batasMs);
    const kepala: Record<string, string> = { Accept: opsi.teks ? 'text/plain' : 'application/json', 'x-app-kap': KAP_APP };
    if (opsi.token) kepala['Authorization'] = `Bearer ${opsi.token}`;
    if (opsi.badan !== undefined) kepala['Content-Type'] = 'application/json; charset=utf-8';
    if (opsi.biner) kepala['Content-Type'] = 'application/octet-stream';
    let res: Response;
    let teks: string;
    try {
      res = await this.ambil(this.dasar + jalur + q, {
        method: metode,
        headers: kepala,
        body: opsi.biner ?? (opsi.badan !== undefined ? JSON.stringify(opsi.badan) : undefined),
        signal: kendali.signal,
        cache: 'no-store',
        ...(opsi.tahan ? { keepalive: true } : {}), // tetap terkirim walau halamannya sedang ditutup
      });
      teks = await res.text();
    } catch {
      throw new GalatApi(0, 'tidak_terhubung', 'Tidak bisa terhubung ke server.');
    } finally {
      clearTimeout(waktu);
    }
    let json: Obj = {};
    if (!opsi.teks || !res.ok) {
      if (teks.trim() !== '') {
        try {
          const j: unknown = JSON.parse(teks);
          if (adalahObj(j)) json = j;
        } catch {
          if (res.ok) throw new GalatApi(res.status, 'galat_server', 'Jawaban server tidak terbaca.');
        }
      }
    }
    if (res.ok) return { json, teks };
    throw new GalatApi(
      res.status,
      typeof json['kode'] === 'string' ? json['kode'] : res.status >= 500 ? 'galat_server' : 'permintaan_salah',
      typeof json['pesan'] === 'string' ? json['pesan'] : `Permintaan gagal (${res.status}).`,
      adalahObj(json['rinci']) ? json['rinci'] : {},
    );
  }

  async sehat(): Promise<boolean> {
    try {
      const { json } = await this.minta('GET', '/health', { batasMs: 3000 });
      this.ai = typeof json['ai'] === 'string' ? json['ai'] : null;
      return json['ok'] === true;
    } catch {
      return false;
    }
  }

  async otpMinta(nomor: string, deviceId: string, namaPerangkat: string): Promise<HasilMinta> {
    const { json } = await this.minta('POST', '/auth/otp/minta', {
      badan: { nomor, device_id: deviceId, nama_perangkat: namaPerangkat },
    });
    return {
      berlakuDetik: typeof json['berlaku_detik'] === 'number' ? json['berlaku_detik'] : 600,
      ulangSetelahDetik: typeof json['ulang_setelah_detik'] === 'number' ? json['ulang_setelah_detik'] : 600,
    };
  }

  async otpPeriksa(nomor: string, deviceId: string, kode: string): Promise<HasilMasuk> {
    const { json } = await this.minta('POST', '/auth/otp/periksa', {
      badan: { nomor, device_id: deviceId, kode },
    });
    const token = json['token_perangkat'];
    const akun = json['akun_id'];
    if (typeof token !== 'string' || typeof akun !== 'string') {
      throw new GalatApi(200, 'galat_server', 'Jawaban masuk tidak lengkap.');
    }
    return { token, akunId: akun, zonaWaktu: typeof json['zona_waktu'] === 'string' ? json['zona_waktu'] : 'Asia/Jakarta' };
  }

  async keluar(token: string): Promise<void> {
    await this.minta('POST', '/auth/keluar', { token });
  }

  async kirim(token: string, items: ItemAntrean[]): Promise<HasilItem[]> {
    const { json } = await this.minta('POST', '/sinkron/kirim', { token, badan: { items } });
    const hasil = json['hasil'];
    if (!Array.isArray(hasil)) return [];
    return hasil.filter(adalahObj).map((e) => ({
      id: String(e['id'] ?? ''),
      status: String(e['status'] ?? ''),
      asliStatus: typeof e['asli_status'] === 'string' ? e['asli_status'] : undefined,
      kode: typeof e['kode'] === 'string' ? e['kode'] : undefined,
      pesan: typeof e['pesan'] === 'string' ? e['pesan'] : undefined,
      topikId: typeof e['topik_id'] === 'string' ? e['topik_id'] : undefined,
    }));
  }

  async tarik(token: string, kursor: string | null, batas = 100): Promise<HalamanTarik> {
    const query: Record<string, string> = { batas: String(batas) };
    if (kursor) query['kursor'] = kursor;
    const { json } = await this.minta('GET', '/sinkron/tarik', { token, query });
    const daftar = Array.isArray(json['peristiwa']) ? json['peristiwa'] : [];
    const po = json['potret'];
    return {
      ...(adalahObj(po) ? { potret: { awal: po['awal'] === true, akhir: po['akhir'] === true } } : {}),
      kursor: typeof json['kursor'] === 'string' ? json['kursor'] : '',
      adaLagi: json['ada_lagi'] === true,
      peristiwa: daftar.filter(adalahObj).map((e) => ({
        id: String(e['id'] ?? ''),
        jenis: String(e['jenis'] ?? ''),
        waktu: String(e['waktu'] ?? ''),
        data: adalahObj(e['data']) ? e['data'] : {},
      })),
    };
  }

  async paket(token: string, id: string): Promise<string> {
    const { teks } = await this.minta('GET', `/paket/${encodeURIComponent(id)}`, { token, teks: true, batasMs: 60000 });
    return teks;
  }

  async graf(token: string, ruang: 'raw' | 'polished'): Promise<unknown> {
    const { json } = await this.minta('GET', '/visual/graf', { token, query: { ruang }, batasMs: 60000 });
    return json;
  }

  async raw(token: string, kursor: string | null, batas = 500): Promise<HalamanRaw> {
    const query: Record<string, string> = { batas: String(batas) };
    if (kursor) query['kursor'] = kursor;
    const { json } = await this.minta('GET', '/raw', { token, query, batasMs: 60000 });
    return {
      entri: (Array.isArray(json['entri']) ? json['entri'] : []).filter(adalahObj).map(entriRawDariJson),
      adaLagi: json['ada_lagi'] === true,
      kursor: typeof json['kursor'] === 'string' ? json['kursor'] : null,
    };
  }

  async json(
    metode: string,
    jalur: string,
    token: string,
    opsi: { badan?: unknown; biner?: Blob; query?: Record<string, string>; batasMs?: number; tahan?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    const { json } = await this.minta(metode, jalur, { token, badan: opsi.badan, biner: opsi.biner, query: opsi.query, batasMs: opsi.batasMs ?? 30000, tahan: opsi.tahan });
    return json;
  }

  async perangkat(token: string): Promise<Perangkat[]> {
    const { json } = await this.minta('GET', '/auth/perangkat', { token });
    return (Array.isArray(json['perangkat']) ? json['perangkat'] : []).filter(adalahObj).map((p) => ({
      id: String(p['id'] ?? ''),
      nama: typeof p['nama_perangkat'] === 'string' && p['nama_perangkat'] !== '' ? p['nama_perangkat'] : 'Perangkat tanpa nama',
      dibuat: String(p['dibuat'] ?? ''),
      terakhir: String(p['terakhir_dilihat'] ?? ''),
      ini: p['ini'] === true,
    }));
  }

  async cabutPerangkat(token: string, id: string): Promise<void> {
    await this.minta('DELETE', `/auth/perangkat/${encodeURIComponent(id)}`, { token });
  }

  async penilaian(token: string): Promise<Penilaian> {
    const { json } = await this.minta('GET', '/penilaian', { token, batasMs: 60000 });
    return penilaianDariJson(json);
  }
}
