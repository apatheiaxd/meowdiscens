/** Kalimat untuk kode alasan lokal dan kode galat server. Tanpa tanda pisah panjang. */
export function pesanKode(kode: string): string {
  switch (kode) {
    case 'teks_kosong':
      return 'Tulis isinya dulu.';
    case 'permintaan_salah':
      return 'Teks memuat karakter yang tidak diizinkan.';
    case 'topik_tidak_ditemukan':
      return 'Topik ini sudah tidak ada.';
    case 'topik_sudah_selesai':
      return 'Topik ini sudah selesai.';
    case 'judul_kosong':
      return 'Tulis judul topiknya.';
    case 'judul_terlalu_panjang':
      return 'Judul terlalu panjang (maksimal 200 karakter).';
    case 'deskripsi_terlalu_panjang':
      return 'Deskripsi terlalu panjang (maksimal 2.000 karakter).';
    case 'alasan_belum_dipilih':
      return 'Pilih dulu alasannya.';
    case 'alasan_kosong':
      return 'Tulis dulu alasannya.';
    case 'alasan_terlalu_panjang':
      return 'Alasan terlalu panjang (maksimal 500 karakter).';
    case 'sudah_dilaporkan':
      return 'Ini sudah kamu laporkan.';
    case 'tidak_dilaporkan':
      return 'Laporannya sudah dibatalkan.';
    case 'sudah_diganti':
      return 'AI sudah membuat gantinya, jadi yang lama tidak bisa dikembalikan.';
    case 'tidak_ditemukan':
      return 'Yang dituju sudah tidak ada.';
    case 'bidang_kosong':
      return 'Tulis nama bidangnya.';
    case 'deskripsi_kosong':
      return 'Tulis deskripsinya dulu. Tanpa deskripsi, namanya belum menjadi bidang.';
    case 'fokus_bidang_terlalu_banyak':
      return 'Bidang fokus paling banyak 20.';
    case 'fokus_bidang_terlalu_panjang':
      return 'Nama bidang paling panjang 60 karakter.';
    case 'soal_tidak_ditemukan':
      return 'Soal ini sudah tidak ada.';
    case 'soal_sudah_dijawab':
      return 'Soal ini sudah dijawab dari perangkat lain.';
    case 'jumlah_tampil_di_luar_batas':
      return 'Jumlah tampil harus 1 sampai 50.';
    case 'tidak_terhubung':
      return 'Tidak bisa terhubung ke server. Coba lagi nanti.';
    case 'terlalu_sering':
      return 'Tunggu sebentar sebelum meminta kode lagi.';
    case 'kode_salah':
      return 'Kode salah.';
    case 'kode_kedaluwarsa':
      return 'Kode sudah kedaluwarsa. Minta kode baru.';
    case 'validasi_gagal':
      return 'Isian tidak sah.';
    case 'galat_server':
      return 'Server sedang bermasalah. Coba lagi nanti.';
    case 'layanan_tidak_tersedia':
      return 'Server sedang tidak tersedia. Coba lagi nanti.';
    case 'kuota_cecilia_harian':
      return 'Batas debat dengan AI hari ini sudah tercapai. Coba lagi besok.';
    case 'cecilia_tidak_tersedia':
      return 'AI sedang istirahat. Coba lagi nanti.';
    case 'bukan_giliranmu':
      return 'Sekarang giliran AI.';
    case 'batas_harian':
      return 'Batas harian tercapai. Coba lagi besok.';
    case 'sesi_berjalan':
      return 'Masih ada sesi yang berjalan.';
    case 'status_tidak_cocok':
      return 'Keadaan item sudah berubah. Muat ulang lalu coba lagi.';
    case 'badan_terlalu_besar':
    case 'terlalu_besar':
      return 'Terlalu besar untuk dikirim. Salin teksnya, lalu kirim lagi dalam beberapa bagian.';
    case 'tanpa_kemajuan':
      return 'Server belum menerima kirimannya.';
    case 'jenis_tidak_dikenal':
      return 'Jenis data tidak dikenal server.';
    default:
      return `Gagal (${kode}).`;
  }
}

/**
 * Keadaan AI menurut server (#123): satu kalimat untuk halaman yang menunggu AI. null = tidak perlu ditulis
 * (siap, atau keadaan yang tidak dikenal). Tulisan pengguna tidak pernah menunggu AI, jadi kalimatnya bukan galat.
 */
export function kalimatAi(ai: string | null | undefined): string | null {
  switch (ai) {
    case 'tanpa_kunci':
      return 'AI belum menyala. Tulisanmu tersimpan dan dikerjakan begitu AI menyala.';
    case 'gateway_mati':
      return 'AI sedang istirahat. Tulisanmu tersimpan dan dilanjutkan sendiri.';
    case 'jatah_habis':
      return 'Jatah AI hari ini sudah habis. Dilanjutkan sendiri besok.';
    case 'dimatikan':
      return 'AI sedang dimatikan. Tulisanmu tetap tersimpan.';
    default:
      return null;
  }
}
/** Sebab debat belum bisa dimulai; null = bisa. */
export function kalimatDebat(ai: string | null | undefined): string | null {
  switch (ai) {
    case 'tanpa_kunci':
      return 'AI belum menyala, jadi debat belum bisa dimulai.';
    case 'gateway_mati':
      return 'AI sedang istirahat, jadi debat belum bisa dimulai. Coba lagi nanti.';
    case 'jatah_habis':
      return 'Jatah AI hari ini sudah habis. Debat bisa dimulai lagi besok.';
    case 'dimatikan':
      return 'AI sedang dimatikan, jadi debat belum bisa dimulai.';
    default:
      return null;
  }
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** Waktu singkat dalam WIB: "14.05", "Kemarin 14.05", "3 Nov 14.05", "3 Nov 2025". */
export function waktuSingkat(iso: string, kini: Date = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const w = new Date(t + 7 * 3600_000);
  const k = new Date(kini.getTime() + 7 * 3600_000);
  const dua = (n: number) => String(n).padStart(2, '0');
  const jam = `${dua(w.getUTCHours())}.${dua(w.getUTCMinutes())}`;
  const hariW = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate());
  const hariK = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate());
  const selisih = Math.round((hariK - hariW) / 86_400_000);
  if (selisih === 0) return jam;
  if (selisih === 1) return `Kemarin ${jam}`;
  if (w.getUTCFullYear() === k.getUTCFullYear()) return `${w.getUTCDate()} ${BULAN[w.getUTCMonth()]} ${jam}`;
  return `${w.getUTCDate()} ${BULAN[w.getUTCMonth()]} ${w.getUTCFullYear()}`;
}

/** Hari dalam WIB untuk judul kelompok: "Hari ini", "Kemarin", "3 Nov", "3 Nov 2025". */
export function hariSingkat(iso: string, kini: Date = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'Tanpa tanggal';
  const w = new Date(t + 7 * 3600_000);
  const k = new Date(kini.getTime() + 7 * 3600_000);
  const selisih = Math.round((Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate())) / 86_400_000);
  if (selisih === 0) return 'Hari ini';
  if (selisih === 1) return 'Kemarin';
  const tanggal = `${w.getUTCDate()} ${BULAN[w.getUTCMonth()]}`;
  return w.getUTCFullYear() === k.getUTCFullYear() ? tanggal : `${tanggal} ${w.getUTCFullYear()}`;
}
