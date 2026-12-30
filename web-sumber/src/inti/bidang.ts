import { kunciBidang } from './aturan';
import type { DataAplikasi, Pengaturan } from './model';

/** Satu bidang di halaman Bidang (#140): label pada topik dan soal, yang difokuskan, dan yang ditulis pemakai beserta deskripsinya. */
export interface BarisBidang {
  kunci: string;
  /** Tulisan yang paling sering dipakai; huruf besar dan kecil dianggap sama. */
  nama: string;
  topik: number;
  soal: number;
  fokus: boolean;
  arti: string;
}

/** Yang difokuskan dulu, lalu yang topiknya terbanyak. Topik di Arsip tidak dihitung. */
export function daftarBidang(d: Pick<DataAplikasi, 'topik' | 'soal' | 'pengaturan' | 'bidang_isi'>): BarisBidang[] {
  const per = new Map<string, BarisBidang & { ejaan: Map<string, number> }>();
  const ambil = (nama: string) => {
    const k = kunciBidang(nama);
    let b = per.get(k);
    if (!b) per.set(k, (b = { kunci: k, nama, topik: 0, soal: 0, fokus: false, arti: '', ejaan: new Map() }));
    return b;
  };
  for (const f of d.pengaturan.fokus_bidang) if (kunciBidang(f) !== '') ambil(f).fokus = true;
  for (const x of d.bidang_isi) if (kunciBidang(x.nama) !== '') ambil(x.nama).arti = x.teks;
  for (const t of d.topik) {
    if (t.status === 'ditahan') continue;
    for (const x of t.bidang) {
      const b = ambil(x);
      b.topik++;
      b.ejaan.set(x, (b.ejaan.get(x) ?? 0) + 1);
    }
  }
  // Soal tanpa bidang tersimpan sebagai `umum`; itu bukan bidang.
  for (const s of d.soal) if (s.status === 'antre' && s.bidang && s.bidang !== 'umum') ambil(s.bidang).soal++;
  return [...per.values()]
    .map(({ ejaan, ...b }) => ({ ...b, nama: [...ejaan].sort((x, y) => y[1] - x[1])[0]?.[0] ?? b.nama }))
    .sort((a, b) => Number(b.fokus) - Number(a.fokus) || b.topik - a.topik || b.soal - a.soal || a.nama.localeCompare(b.nama, 'id'));
}

/** Ejaan pemakai untuk bidang yang disimpan soal dalam huruf kecil; kosong bila soalnya belum punya bidang. */
export function ejaanBidang(d: Pick<DataAplikasi, 'bidang_isi'>, bidang: string | null | undefined): string {
  if (!bidang || bidang === 'umum') return '';
  return d.bidang_isi.find((x) => kunciBidang(x.nama) === kunciBidang(bidang))?.nama ?? bidang;
}

/** Bidang yang sedang didahulukan Focus Mode; kosong bila modenya mati. */
export const bidangFokus = (p: Pick<Pengaturan, 'mode_fokus' | 'fokus_bidang'>): Set<string> => new Set(p.mode_fokus ? p.fokus_bidang.map(kunciBidang).filter((x) => x !== '') : []);

function ganti(daftar: string[], kunci: string, jadi: string | null): string[] {
  const out: string[] = [];
  for (const x of daftar) {
    const y = kunciBidang(x) === kunci ? jadi : x;
    if (y !== null && !out.some((z) => kunciBidang(z) === kunciBidang(y))) out.push(y);
  }
  return out;
}

/** Ganti nama (atau hapus, bila `jadi` null) di semua topik, soal, dan fokus; sama dengan yang dilakukan server. */
export function gantiBidang(d: Pick<DataAplikasi, 'topik' | 'soal' | 'pengaturan' | 'bidang_isi'>, dari: string, jadi: string | null): void {
  const k = kunciBidang(dari);
  for (const t of d.topik) if (t.bidang.some((x) => kunciBidang(x) === k)) t.bidang = ganti(t.bidang, k, jadi);
  if (k !== 'umum') for (const s of d.soal) if (s.bidang && kunciBidang(s.bidang) === k) s.bidang = jadi === null ? 'umum' : kunciBidang(jadi);
  if (d.pengaturan.fokus_bidang.some((x) => kunciBidang(x) === k)) d.pengaturan = { ...d.pengaturan, fokus_bidang: ganti(d.pengaturan.fokus_bidang, k, jadi) };
  const isi = d.bidang_isi.find((x) => kunciBidang(x.nama) === k);
  if (!isi) return;
  const lain = d.bidang_isi.filter((x) => x !== isi);
  const tujuan = jadi === null ? undefined : lain.find((x) => kunciBidang(x.nama) === kunciBidang(jadi));
  if (jadi === null) d.bidang_isi = lain;
  else if (!tujuan) d.bidang_isi = [...lain, { nama: jadi, teks: isi.teks }];
  else d.bidang_isi = [...lain.filter((x) => x !== tujuan), { nama: jadi, teks: tujuan.teks && isi.teks && tujuan.teks !== isi.teks ? `${tujuan.teks}\n\n${isi.teks}` : tujuan.teks || isi.teks }];
}
