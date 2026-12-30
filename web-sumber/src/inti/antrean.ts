import { kunciBidang } from './aturan';
import type { Pengaturan, Soal, Topik } from './model';

// Antrean di perangkat. DETERMINISTIK: dua perangkat dengan data sama menampilkan
// hal yang sama, karena pengacakan memakai kunci_acak dari server.

const banding = (a: Topik, b: Topik) => {
  const c = Date.parse(a.dibuat) - Date.parse(b.dibuat);
  return c !== 0 ? c : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};
const bandingAcak = (a: Topik, b: Topik) => {
  const c = a.kunci_acak - b.kunci_acak;
  return c !== 0 ? c : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** Learning List dari Bank Topik yang belum selesai. Focus Mode mendahulukan bidang pilihan. */
export function antreanTopik(bank: readonly Topik[], p: Pengaturan): Topik[] {
  const aktif = bank.filter((t) => t.status === 'antre').sort(banding); // yang selesai dan yang dilaporkan (#102) tidak tampil
  if (!p.mode_fokus || p.fokus_bidang.length === 0) return aktif;
  const fokus = new Set(p.fokus_bidang.map(kunciBidang).filter((e) => e !== ''));
  if (fokus.size === 0) return aktif;
  const kena = (t: Topik) => t.bidang.some((b) => fokus.has(kunciBidang(b)));
  const depan = aktif.filter(kena).sort(bandingAcak);
  const belakang = aktif.filter((t) => !kena(t));
  return [...depan, ...belakang];
}

/** Arsip: topik yang dihapus dari Learning List, terbaru dulu (#135). Yang dilaporkan (#102) tidak termasuk. */
export const topikArsip = (bank: readonly Topik[]): Topik[] => bank.filter((t) => t.status === 'ditahan' && t.dihapus).sort((a, b) => Date.parse(b.dihapus!) - Date.parse(a.dihapus!));

/** Yang tampil: hanya jumlah_tampil teratas. */
export function topikTampil(bank: readonly Topik[], p: Pengaturan): Topik[] {
  const n = Math.min(50, Math.max(1, p.jumlah_tampil));
  return antreanTopik(bank, p).slice(0, n);
}

/** Satu soal aktif per jenis, diurut menurut nama jenis. */
export function soalAktif(soal: readonly Soal[]): Soal[] {
  const perJenis = new Map<string, Soal>();
  for (const s of soal) {
    if (s.status === 'dijawab') continue;
    const ada = perJenis.get(s.jenis_assessment);
    if (!ada || s.urutan < ada.urutan || (s.urutan === ada.urutan && s.id < ada.id)) {
      perJenis.set(s.jenis_assessment, s);
    }
  }
  return [...perJenis.values()].sort((a, b) => (a.jenis_assessment < b.jenis_assessment ? -1 : 1));
}

/** Bilangan semu-acak tetap dari (id, benih): acakan sama di tiap muat ulang. */
function kunciAcak(id: string, benih: number): number {
  let h = (benih >>> 0) ^ 0x9e3779b9;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return (Math.imul(h, 0xc2b2ae35) ^ (h >>> 16)) >>> 0;
}

/**
 * Antrean Assessment di perangkat (putaran 16): SELURUH bank soal yang belum dijawab,
 * disaring menurut jenis, lalu urut bank atau acakan tetap dari benih. Bidang di `utama` (Focus Mode) didahulukan.
 */
export function soalAntrean(soal: readonly Soal[], acak: number | null, jenis: readonly string[], utama: ReadonlySet<string> = new Set()): Soal[] {
  const f = new Set(jenis);
  const depan = (s: Soal) => Number(utama.has(kunciBidang(s.bidang ?? '')));
  const sisa = soal.filter((s) => s.status === 'antre' && s.tipe !== 'kuis' && (f.size === 0 || f.has(s.jenis_assessment)));
  if (acak === null) {
    return sisa.sort((a, b) => depan(b) - depan(a) || a.urutan - b.urutan || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  const k = new Map(sisa.map((s) => [s.id, kunciAcak(s.id, acak)]));
  return sisa.sort((a, b) => depan(b) - depan(a) || k.get(a.id)! - k.get(b.id)! || (a.id < b.id ? -1 : 1));
}

/** Jenis soal menulis yang ada di bank (belum dijawab), diurut abjad, dengan jumlahnya. */
export function jenisSoal(soal: readonly Soal[]): { jenis: string; nama: string; jumlah: number }[] {
  const m = new Map<string, { jenis: string; nama: string; jumlah: number }>();
  for (const s of soal) {
    if (s.status !== 'antre' || s.tipe === 'kuis') continue;
    const x = m.get(s.jenis_assessment) ?? { jenis: s.jenis_assessment, nama: namaJenis(s), jumlah: 0 };
    x.jumlah++;
    m.set(s.jenis_assessment, x);
  }
  return [...m.values()].sort((a, b) => (a.jenis < b.jenis ? -1 : 1));
}

/** Nama jenis soal untuk layar: dua bawaan dan yang ditambah dari konsol. Jenis lama tidak disebut lagi. */
export const namaJenis = (s: { jenis_assessment?: string; jenis_nama?: string; tipe?: string }): string => s.jenis_nama ?? (s.tipe === 'kuis' ? 'Kuis' : s.jenis_assessment === 'adiksimba' ? 'Adiksimba' : '');
