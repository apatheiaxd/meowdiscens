Kode Galaxy View (Longwind1984/galaxy-view, versi 578b57e, MIT, lihat LICENSE). Dibiarkan seperti aslinya, kecuali tiga hal:
1. Folder data-nya bernama graph di sini, karena folder bernama data tidak ikut tersimpan di riwayat git kita.
2. Satu kata kunci dibuang di render/starfield.ts supaya lolos pemeriksaan tipe kita.
3. fillLinkPositions di render/linkCurves.ts menerima arah lengkung tiap garis (`tekuk`, dari ../pisah.ts); tanpa itu ia tetap menjauhi pusat.
Tesnya di tests/, dengan alamat impor yang disesuaikan.
