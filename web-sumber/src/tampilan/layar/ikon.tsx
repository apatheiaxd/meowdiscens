// Ikon garis buatan sendiri, satu gaya: kotak 24, garis 1.75, warnanya mengikuti tulisan di sekitarnya.
const GAMBAR = {
  menu: 'M4 6.5h16M4 12h16M4 17.5h16',
  tutup: 'M6 6l12 12M18 6L6 18',
  belajar: 'M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2zM12 6.5v14',
  assessment: 'M8.5 4.5H5v16h14v-16h-3.5M8.5 3h7v3.5h-7zM8.5 13.5l2.5 2.5 4.5-5',
  debat: 'M3 4h12v8.5H8.5L5.5 15v-2.5H3zM18 8.5h3V17h-2v2.5L16 17h-5.5v-1.5',
  cari: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM15.3 15.3L21 21',
  inbox: 'M3 13l3-8.5h12l3 8.5v6.5H3zM3 13h5l1.5 3h5l1.5-3h5',
  raw: 'M6 3h8.5L18 6.5V21H6zM14 3v4h4M9 12h6M9 16h6',
  penilaian: 'M3.5 20.5h17M7 20.5v-7M12 20.5V5M17 20.5v-10',
  visual: 'M8.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM12.5 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM8.5 6.3l7 1.3M6.9 8.3l2.2 7.3M16.5 10l-5 6',
  bacaan: 'M5 19.5V5.5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h12M10 3.5v8l2.5-2 2.5 2v-8',
  audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 13.5h3.5v6.5H5.5A1.5 1.5 0 0 1 4 18.5zM20 13.5h-3.5v6.5h2a1.5 1.5 0 0 0 1.5-1.5z',
  main: 'M7 4.5v15l12-7.5z',
  jeda: 'M7.5 5v14M16.5 5v14',
  tanya: 'M4 4.5h16v12h-8.5L7 20.5v-4H4zM8 9h8M8 12.5h5',
  arsip: 'M3.5 4.5h17v4h-17zM5 8.5v11h14v-11M10 12.5h4',
  bidang: 'M3.5 12V4.5H11l9.5 9.5-7.5 7.5zM8.3 9.3a1 1 0 1 1-2 0 1 1 0 0 1 2 0z',
  edit: 'M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5zM13.5 7l3.5 3.5',
  kiriman: 'M3 11.5L21 4l-6 17-4-7.5zM11 13.5L21 4',
  lainnya: 'M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20M17.5 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM11.5 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  sampah: 'M4 6.5h16M9 6.5V4h6v2.5M6 6.5L7 20.5h10l1-14M10 10.5v6M14 10.5v6',
  penuh: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  ciut: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  gelap: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  terang: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4',
} as const;

export type NamaIkon = keyof typeof GAMBAR;

export function Ikon({ nama }: { nama: NamaIkon }) {
  return (
    <svg class="ikon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={GAMBAR[nama]} />
    </svg>
  );
}
