import { kunciBidang } from './aturan';
import type { Soal } from './model';

// Kuis (putaran 19, ide 57): pemilihan soal, timer, dan hasil di perangkat;
// sesi dikirim sekali lewat antrean (item `sesi_kuis`). Sama dengan HP.

export const BATAS_SOAL_SESI = 200;

export interface PengaturanKuis {
  baca_dtk: number;
  jawab_dtk: number;
  jeda_dtk: number;
  /** latihan = yang waktunya diulang dulu, lalu bidang yang paling sering keliru (#47). */
  mode: 'latihan' | 'acak' | 'bidang';
  bidang?: string;
  /** null = tanpa batas. */
  jumlah: number | null;
}

export const PENGATURAN_KUIS_AWAL: PengaturanKuis = { baca_dtk: 2, jawab_dtk: 13, jeda_dtk: 5, mode: 'acak', jumlah: 10 };

export function alasanKuisTakSah(p: PengaturanKuis): string | null {
  const bulat = (n: number) => Number.isInteger(n);
  if (!bulat(p.baca_dtk) || p.baca_dtk < 0 || p.baca_dtk > 60) return 'Waktu baca 0 sampai 60 detik.';
  if (!bulat(p.jawab_dtk) || p.jawab_dtk < 1 || p.jawab_dtk > 300) return 'Waktu jawab 1 sampai 300 detik.';
  if (!bulat(p.jeda_dtk) || p.jeda_dtk < 0 || p.jeda_dtk > 60) return 'Jeda 0 sampai 60 detik.';
  if (p.jumlah !== null && (!bulat(p.jumlah) || p.jumlah < 1 || p.jumlah > 500)) return 'Jumlah soal 1 sampai 500.';
  if (p.mode === 'bidang' && !p.bidang) return 'Pilih bidangnya.';
  return null;
}

export interface JawabanKuis {
  soal: Soal;
  tampil: number;
  pilihan_muncul: number | null;
  jawab_pada: number | null;
  pilihan: string | null;
}

export interface SesiKuis {
  id: string;
  mulai: number;
  selesai: number | null;
  pengaturan: PengaturanKuis;
  jawaban: JawabanKuis[];
}

export const benarKah = (j: JawabanKuis): boolean | null => (j.pilihan === null ? null : j.pilihan === j.soal.kunci);
export const durasiMs = (j: JawabanKuis): number | null =>
  j.jawab_pada === null || j.pilihan_muncul === null ? null : j.jawab_pada - j.pilihan_muncul;

export function ringkasSesi(s: SesiKuis) {
  const dijawab = s.jawaban.filter((j) => j.pilihan !== null);
  const d = dijawab.map(durasiMs).filter((x): x is number => x !== null);
  return {
    ditampilkan: s.jawaban.length,
    dijawab: dijawab.length,
    benar: dijawab.filter((j) => benarKah(j) === true).length,
    salah: dijawab.filter((j) => benarKah(j) === false).length,
    tidak_dijawab: s.jawaban.length - dijawab.length,
    total_ms: (s.selesai ?? s.mulai) - s.mulai,
    rata_jawab_ms: d.length === 0 ? null : Math.floor(d.reduce((a, b) => a + b, 0) / d.length),
  };
}

const iso = (t: number) => new Date(t).toISOString();

export function isiSesi(s: SesiKuis): Record<string, unknown> {
  const p = s.pengaturan;
  return {
    mulai: iso(s.mulai),
    selesai: iso(s.selesai ?? Date.now()),
    pengaturan: {
      baca_dtk: p.baca_dtk,
      jawab_dtk: p.jawab_dtk,
      jeda_dtk: p.jeda_dtk,
      mode: p.mode === 'latihan' ? 'acak' : p.mode, // bentuk sesi di server tidak berubah
      ...(p.mode === 'bidang' ? { bidang: p.bidang } : {}),
      jumlah: p.jumlah,
    },
    jawaban: s.jawaban.map((j) => ({
      soal_id: j.soal.id,
      tampil: iso(j.tampil),
      pilihan_muncul: iso(j.pilihan_muncul ?? j.tampil),
      jawab_pada: j.jawab_pada === null ? null : iso(j.jawab_pada),
      pilihan: j.pilihan,
      status: j.pilihan !== null ? 'dijawab' : 'habis',
    })),
  };
}

export function soalKuisTersedia(bank: readonly Soal[], bidang?: string): Soal[] {
  const b = bidang?.trim().toLowerCase();
  return bank.filter(
    (s) =>
      s.tipe === 'kuis' &&
      s.status === 'antre' &&
      s.pilihan !== undefined &&
      Object.keys(s.pilihan).length > 0 &&
      (!b || (s.bidang ?? '').toLowerCase() === b),
  );
}

export function bidangKuis(bank: readonly Soal[]): { bidang: string; jumlah: number }[] {
  const m = new Map<string, number>();
  for (const s of soalKuisTersedia(bank)) {
    const b = (s.bidang ?? '').trim();
    if (b && b !== 'umum') m.set(b, (m.get(b) ?? 0) + 1);
  }
  return [...m].map(([bidang, jumlah]) => ({ bidang, jumlah })).sort((a, b) => (a.bidang < b.bidang ? -1 : 1));
}

function bandingLama(a: Soal, b: Soal): number {
  const ta = a.terakhir_tampil ?? '';
  const tb = b.terakhir_tampil ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.urutan - b.urutan || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Kelompok angka benar: bidang dan jenis soal (sama dengan `per_jenis` dari server). */
export const kunciUji = (bidang: string | null | undefined, jenis: string): string => `${(bidang || 'umum').trim().toLowerCase()}|${jenis}`;
export type AngkaUji = Record<string, { n: number; b: number }>;

/** Bagian benar yang dihaluskan: belum pernah diuji 0,5; sering keliru di bawahnya; sering benar di atasnya. */
function perkiraanBenar(per: AngkaUji, s: Soal): number {
  const a = per[kunciUji(s.bidang, s.jenis_assessment)];
  return ((a?.b ?? 0) + 1) / ((a?.n ?? 0) + 2);
}

/** Soal yang waktunya diulang (#47). */
export const soalUlangan = (bank: readonly Soal[]): Soal[] => soalKuisTersedia(bank).filter((s) => s.ulangan === true);

/** Keputusan 19.1e: maks 2 soal per kelompok, bergiliran, menurut urutan `banding`. */
function bergilir(calon: readonly Soal[], banding: (a: Soal, b: Soal) => number): Soal[] {
  const kel = new Map<string, Soal[]>();
  for (const s of calon) {
    const k = s.kelompok ?? `s:${s.id}`;
    kel.set(k, [...(kel.get(k) ?? []), s]);
  }
  const antre = [...kel.values()].map((g) => g.sort(banding).slice(0, 2)).sort((a, b) => banding(a[0], b[0]));
  const hasil: Soal[] = [];
  for (let putaran = 0; putaran < 2; putaran++) for (const g of antre) if (putaran < g.length) hasil.push(g[putaran]);
  return hasil;
}

/** Acak dan bidang: yang lama tidak tampil didahulukan. Latihan: yang waktunya diulang (terbit paling lama dulu), lalu bidang terlemah. Bidang di `utama` (Focus Mode) paling depan. */
export function pilihSoalKuis(bank: readonly Soal[], p: PengaturanKuis, per: AngkaUji = {}, utama: ReadonlySet<string> = new Set()): Soal[] {
  const calon = soalKuisTersedia(bank, p.mode === 'bidang' ? p.bidang : undefined);
  const hasil =
    p.mode !== 'latihan'
      ? bergilir(calon, bandingLama)
      : [
          ...calon.filter((s) => s.ulangan).sort((a, b) => (a.dibuat === b.dibuat ? a.urutan - b.urutan : a.dibuat < b.dibuat ? -1 : 1)),
          ...bergilir(calon.filter((s) => !s.ulangan), (a, b) => perkiraanBenar(per, a) - perkiraanBenar(per, b) || bandingLama(a, b)),
        ];
  const batas = Math.min(Math.max(p.jumlah ?? BATAS_SOAL_SESI, 1), BATAS_SOAL_SESI);
  const depan = (s: Soal) => Number(utama.has(kunciBidang(s.bidang ?? '')));
  return [...hasil].sort((a, b) => depan(b) - depan(a)).slice(0, batas);
}

export const formatDetik = (ms: number | null | undefined): string => (ms == null ? '-' : `${(ms / 1000).toFixed(1)} dtk`);
export function formatDurasi(ms: number): string {
  const d = Math.floor(ms / 1000);
  return d < 60 ? `${d} dtk` : `${Math.floor(d / 60)} mnt ${d % 60} dtk`;
}

/** Tanda sorotan ⟦ ⟧ dari pencarian server menjadi potongan tebal. */
export function pecahSorot(s: string): { teks: string; tebal: boolean }[] {
  const hasil: { teks: string; tebal: boolean }[] = [];
  let tebal = false;
  let b = '';
  for (const ch of s) {
    if (ch === '⟦' || ch === '⟧') {
      if (b) hasil.push({ teks: b, tebal });
      b = '';
      tebal = ch === '⟦';
    } else b += ch;
  }
  if (b) hasil.push({ teks: b, tebal });
  return hasil;
}
