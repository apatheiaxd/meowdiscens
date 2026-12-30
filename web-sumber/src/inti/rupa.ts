// Pilihan tampilan peta (#142): gaya, warna, 2D atau 3D. Hanya selera tampilan, tanpa data pengguna; diingat di peramban ini saja.
const KUNCI = 'meow.peta';

/** Isinya belum dipercaya: `rapikan` di tampilan/peta/pilihan.ts yang memeriksanya. */
export function bacaRupaPeta(): Record<string, unknown> {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(KUNCI) ?? 'null');
    return typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function simpanRupaPeta(x: object): void {
  try {
    localStorage.setItem(KUNCI, JSON.stringify(x));
  } catch {
    // Peramban menolak menyimpan: pilihannya berlaku sampai halaman ditutup.
  }
}
