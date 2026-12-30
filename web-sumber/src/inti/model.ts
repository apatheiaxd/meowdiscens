// Bentuk data di browser. Nama kunci JSON mengikuti kontrak API v0.2 (sama dengan HP).

export interface Topik {
  id: string;
  judul: string;
  bidang: string[];
  status: 'antre' | 'selesai' | string;
  dibuat: string;
  kunci_acak: number;
  deskripsi?: string;
  /** Di Arsip (#135): kapan dan kenapa dihapus dari Learning List. */
  dihapus?: string;
  hapus_sebab?: string | null;
  hapus_alasan?: string | null;
  /** Lokal: nomor potret terakhir yang memuatnya. */
  g?: number;
}

export interface Soal {
  id: string;
  jenis_assessment: string;
  /** Nama jenis yang ditambah dari konsol; jenis bawaan tidak membawanya. */
  jenis_nama?: string;
  pertanyaan: string;
  dibuat: string;
  urutan: number;
  /** antre | dijawab | ditahan (dilaporkan bermasalah, keluar dari bank). */
  status: 'antre' | 'dijawab' | 'ditahan' | string;
  /** Putaran 19: essay (Assessment tulisan) atau kuis (pilihan ganda). */
  tipe?: 'kuis' | 'essay' | string;
  bidang?: string | null;
  /** Hanya kuis: A sampai D, urutan dari server (tidak diacak ulang). */
  pilihan?: Record<string, string>;
  kunci?: string;
  kelompok?: string;
  /** #47: soal yang pernah dikerjakan dan kini waktunya diulang. */
  ulangan?: boolean;
  /** Lokal: terakhir tampil di sesi kuis. */
  terakhir_tampil?: string;
  /** Lokal: nomor potret terakhir yang memuatnya. */
  g?: number;
}

/** Angka kuis yang dihitung di perangkat (dipakai saat luring). */
export interface StatKuis {
  dijawab: number;
  benar: number;
  total_jawab_ms: number;
  sesi: number;
  /** #47: dijawab (n) dan benar (b) per bidang dan jenis soal; kuncinya dari `kunciUji`. */
  per: Record<string, { n: number; b: number }>;
}

export interface PaketInbox {
  id: string;
  jenis: string;
  jumlah: number;
}

export interface ItemInbox {
  id: string;
  waktu: string;
  judul: string;
  isi: string;
  dibaca?: boolean;
  paket?: PaketInbox;
  /** Lokal di browser ini: paket sudah ditambahkan. */
  paketDitambahkan?: boolean;
  /** Lokal: nomor potret terakhir yang memuatnya. */
  g?: number;
}

/** #102: satu hasil kerja AI yang bisa dilaporkan. */
export type JenisHasil = 'topik' | 'soal' | 'polished' | 'hubungan' | 'nilai';
export interface HasilAi {
  id: string;
  jenis: JenisHasil | string;
  /** Apa yang dilaporkan: id topik, soal, catatan, atau entri Raw. */
  ref: string;
  judul: string;
  isi: string;
  waktu: string;
  status: 'baru' | 'dilaporkan' | string;
  g?: number;
}

/** #53: penyemangat harian, hanya di perangkat ini. */
export interface AturSemangat {
  mati: boolean;
  sembunyi: string[];
  /** Hari (YYYY-MM-DD) kartu terakhir ditutup. */
  ditutup: string | null;
}

export interface Penghitung {
  completed_topics_total: number;
  completed_topics_by_field: Record<string, number>;
}

export interface Pengaturan {
  jumlah_tampil: number;
  mode_fokus: boolean;
  fokus_bidang: string[];
  /** Ringkasan topik dan bidang ke Cecilia maks 1x sehari (putaran 16). */
  izin_rangkuman: boolean;
  /** Developer boleh membaca isi data akun ini di konsol; bawaan mati, dan mematikannya langsung berlaku. */
  izin_developer: boolean;
}

/** Bidang yang dihapus (#140): masih bisa dipulihkan beserta topiknya. */
/** Deskripsi bidang, selalu tulisan pemakai sendiri. */
export interface BidangIsi {
  nama: string;
  teks: string;
}

export interface BidangDihapus {
  nama: string;
  topik: number;
  waktu: string;
}

export const JENIS_ITEM = {
  hasilBelajar: 'hasil_belajar',
  selesaiTopik: 'selesai_topik',
  tambahTopik: 'tambah_topik',
  jawabanAssessment: 'jawaban_assessment',
  bacaInbox: 'baca_inbox',
  bacaInboxSemua: 'baca_inbox_semua',
  hapusInbox: 'hapus_inbox',
  ubahPengaturan: 'ubah_pengaturan',
  umpanBalik: 'umpan_balik',
  sesiKuis: 'sesi_kuis',
  editPolished: 'edit_polished',
  hapusRaw: 'hapus_raw',
  hapusTopik: 'hapus_topik',
  pulihkanTopik: 'pulihkan_topik',
  laporHasil: 'lapor_hasil',
  batalLapor: 'batal_lapor',
  isiBidang: 'isi_bidang',
  ubahBidang: 'ubah_bidang',
  hapusBidang: 'hapus_bidang',
  pulihkanBidang: 'pulihkan_bidang',
} as const;

export interface ItemAntrean {
  id: string;
  jenis: string;
  dibuat: string;
  isi: Record<string, unknown>;
}

export interface ItemDitolak {
  item: ItemAntrean;
  kode: string;
  pesan: string;
}

export interface ItemTerkirim {
  item: ItemAntrean;
  status: string;
  waktu: string;
}

export interface DataAplikasi {
  device_id: string;
  akun_id: string | null;
  zona_waktu: string;
  kursor: string | null;
  topik: Topik[];
  soal: Soal[];
  inbox: ItemInbox[];
  penghitung: Penghitung;
  pengaturan: Pengaturan;
  bidang_dihapus: BidangDihapus[];
  bidang_isi: BidangIsi[];
  antrean: ItemAntrean[];
  ditolak: ItemDitolak[];
  terkirim: ItemTerkirim[];
  assessment: AturAssessment;
  stat_kuis: StatKuis;
  /** x-app-kap pada tarikan terakhir; berbeda = tarik ulang penuh sekali. */
  kap_sinkron: string | null;
  /** #102: hasil kerja AI yang bisa dilaporkan. */
  hasil: HasilAi[];
  /** Nomor potret penuh; yang tidak ada di potret terbaru dibuang. */
  generasi: number;
  /** Potret penuh sedang ditarik (dimulai tetapi belum sampai halaman terakhir). */
  potret_jalan: boolean;
  /** #52: langkah tur yang sudah dilihat di perangkat ini, dengan versinya. */
  tur: Record<string, number>;
  semangat: AturSemangat;
  /** Navigasi di layar lebar tinggal ikon; pilihan perangkat ini saja. */
  sisi_ringkas: boolean;
  /** Akun terakhir di peramban ini: `tur` dan `semangat` miliknya bertahan sesudah keluar, dan kosong untuk akun lain. */
  milik: string | null;
}

export const PENGATURAN_AWAL: Pengaturan = { jumlah_tampil: 5, mode_fokus: false, fokus_bidang: [], izin_rangkuman: false, izin_developer: false };

/** Urutan Assessment di perangkat saja (tidak dikirim ke server). */
export interface AturAssessment {
  /** null = urutan bank; angka = acakan tetap sampai diacak lagi. */
  acak: number | null;
  /** Jenis yang difokuskan; kosong = semua. */
  fokus: string[];
}

export function dataKosong(deviceId: string): DataAplikasi {
  return {
    device_id: deviceId,
    akun_id: null,
    zona_waktu: 'Asia/Jakarta',
    kursor: null,
    topik: [],
    soal: [],
    inbox: [],
    penghitung: { completed_topics_total: 0, completed_topics_by_field: {} },
    pengaturan: { ...PENGATURAN_AWAL },
    bidang_dihapus: [],
    bidang_isi: [],
    antrean: [],
    ditolak: [],
    terkirim: [],
    assessment: { acak: null, fokus: [] },
    stat_kuis: { dijawab: 0, benar: 0, total_jawab_ms: 0, sesi: 0, per: {} },
    kap_sinkron: null,
    hasil: [],
    generasi: 0,
    potret_jalan: false,
    tur: {},
    semangat: { mati: false, sembunyi: [], ditutup: null },
    sisi_ringkas: false,
    milik: null,
  };
}

/** Membuang akun dari data tetapi mempertahankan id perangkat, serta pilihan tur dan penyemangat akun terakhir. */
export function kosongkanAkun(d: DataAplikasi): DataAplikasi {
  return { ...dataKosong(d.device_id), milik: d.akun_id ?? d.milik, tur: d.tur, semangat: d.semangat, sisi_ringkas: d.sisi_ringkas };
}

/** Melengkapi data lama atau sebagian dari penyimpanan. */
export function normalkanData(mentah: unknown, deviceId: string): DataAplikasi {
  const dasar = dataKosong(deviceId);
  if (typeof mentah !== 'object' || mentah === null) return dasar;
  const m = mentah as Partial<DataAplikasi>;
  const daftar = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    ...dasar,
    ...m,
    device_id: deviceId,
    topik: daftar<Topik>(m.topik),
    soal: daftar<Soal>(m.soal),
    inbox: daftar<ItemInbox>(m.inbox),
    antrean: daftar<ItemAntrean>(m.antrean),
    ditolak: daftar<ItemDitolak>(m.ditolak),
    terkirim: daftar<ItemTerkirim>(m.terkirim),
    penghitung: m.penghitung ?? dasar.penghitung,
    pengaturan: { ...PENGATURAN_AWAL, ...(m.pengaturan ?? {}) },
    bidang_dihapus: daftar<BidangDihapus>(m.bidang_dihapus),
    bidang_isi: daftar<BidangIsi>(m.bidang_isi),
    assessment: { acak: null, fokus: [], ...(m.assessment ?? {}) },
    stat_kuis: { ...dasar.stat_kuis, ...(m.stat_kuis ?? {}) },
    kap_sinkron: typeof m.kap_sinkron === 'string' ? m.kap_sinkron : null,
    hasil: daftar<HasilAi>(m.hasil),
    generasi: typeof m.generasi === 'number' ? m.generasi : 0,
    potret_jalan: m.potret_jalan === true,
    tur: typeof m.tur === 'object' && m.tur !== null ? m.tur : {},
    semangat: { ...dasar.semangat, ...(m.semangat ?? {}) },
    sisi_ringkas: m.sisi_ringkas === true,
    milik: typeof m.milik === 'string' ? m.milik : null,
  };
}
