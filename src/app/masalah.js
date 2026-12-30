// Jenis masalah laporan (#102, #73, #103): satu daftar untuk tombol lapor, pengelompokan malam, dan tinjauan prompt. Modul daun tanpa impor.
export const MASALAH = Object.freeze({
  topik: Object.freeze({ sudah_didefinisikan: 'sudah dijelaskan di catatan', bukan_topik: 'bukan topik belajar', terlalu_umum: 'terlalu umum atau terlalu luas', gabungan: 'beberapa topik digabung', lainnya: 'lainnya' }),
  soal: Object.freeze({ kunci_salah: 'kunci jawabannya salah', jawaban_ganda: 'lebih dari satu jawaban benar', tidak_jelas: 'pertanyaannya tidak jelas', di_luar_catatan: 'tidak ada di catatan', pengecoh_mudah: 'pengecohnya terlalu mudah', lainnya: 'lainnya' }),
  polished: Object.freeze({ isi_hilang: 'ada isi yang hilang', isi_salah: 'isinya berubah arti', tergabung_salah: 'menggabungkan hal yang berbeda', tidak_rapi: 'kurang rapi', lainnya: 'lainnya' }),
  hubungan: Object.freeze({ tidak_berkaitan: 'kedua catatan tidak berkaitan', lainnya: 'lainnya' }),
  nilai: Object.freeze({ terlalu_tinggi: 'nilainya terlalu tinggi', terlalu_rendah: 'nilainya terlalu rendah', bukti_salah: 'buktinya tidak tepat', lainnya: 'lainnya' }),
});
/** Alasan menghapus topik dari Learning List (#135). Dibaca web untuk pilihannya, dan AI untuk usulan berikutnya. */
export const ALASAN_HAPUS = Object.freeze({ sudah_paham: 'sudah kupahami', tidak_perlu: 'tidak kubutuhkan', bukan_topik: 'bukan topik belajar', terlalu_umum: 'terlalu umum', kembar: 'sama dengan topik lain', lainnya: 'lainnya' });
/** Alasan yang menunjuk mutu usulan, bukan pilihan pribadi: hanya ini yang ikut dihitung tinjauan malam. */
export const HAPUS_MUTU = Object.freeze(['bukan_topik', 'terlalu_umum', 'kembar']);
