// Aturan yang harus SAMA dengan server dan aplikasi HP (kontrak API A1b).

// Putaran 16 server: batas 10 kata dan 20.000 karakter dicabut; teks hanya tidak boleh kosong.
/** Angka batas server (`src/app/rules.js` dan `sync.js`); dijaga sama oleh tests/meow-web-inti.test.js. */
export const BATAS = {
  itemKirim: 50,
  /** Batas badan permintaan di server. */
  byteBadan: 256 * 1024,
  /** Satu bungkusan kiriman dijaga di bawahnya, dengan ruang untuk pembungkus. */
  byteKirim: 200 * 1024,
  judul: 200,
  bidang: 60,
  jumlahBidang: 20,
  deskripsi: 2000,
  judulPolished: 120,
  alasanLapor: 500,
} as const;
export const BATAS_ITEM_KIRIM = BATAS.itemKirim;

/** Ukuran sebuah nilai sebagai JSON UTF-8. */
export const byteJson = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

/** NFC, lalu akhir baris (\r\n dan \r) jadi \n. */
export function normalisasiTeks(teks: string): string {
  return teks.normalize('NFC').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

const HURUF_ATAU_ANGKA = /[\p{L}\p{N}]/u;

/** Hanya token yang memuat huruf atau angka Unicode yang dihitung. */
export function hitungKata(teks: string): number {
  const t = normalisasiTeks(teks).trim();
  if (t === '') return 0;
  let n = 0;
  for (const token of t.split(/\s+/u)) if (HURUF_ATAU_ANGKA.test(token)) n++;
  return n;
}

/** Panjang dalam titik kode Unicode setelah normalisasi. */
export function panjangTeks(teks: string): number {
  return [...normalisasiTeks(teks)].length;
}

/** NUL dan karakter kontrol selain baris baru dan tab. */
export function adaKarakterKontrol(teks: string): boolean {
  for (const ch of normalisasiTeks(teks)) {
    const r = ch.codePointAt(0)!;
    if (r === 9 || r === 10) continue;
    if (r < 32 || r === 127 || (r >= 0x80 && r <= 0x9f)) return true;
  }
  return false;
}

/** Alasan teks tak sah, atau null bila sah. */
export function alasanTeksTakSah(teks: string): string | null {
  if (teks.trim() === '') return 'teks_kosong';
  if (adaKarakterKontrol(teks)) return 'permintaan_salah';
  return null;
}

/** Digit dengan kode negara tanpa '+'; awalan 0 jadi 62. */
export function normalisasiNomor(masukan: string): string {
  let d = masukan.replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}

export function nomorSah(n: string): boolean {
  return /^[1-9]\d{7,14}$/.test(n);
}

export function kunciJudul(judul: string): string {
  return normalisasiTeks(judul).trim().toLowerCase().replace(/\s+/gu, ' ');
}

export const kunciBidang = kunciJudul;

export function uuidV4(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10).join('')}`;
}

export function adalahUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
}

/** Waktu ISO 8601 DENGAN offset zona lokal (mis. 2026-11-22T08:15:00+08:00). */
export function isoDenganOffset(waktu: Date): string {
  const d2 = (n: number) => String(n).padStart(2, '0');
  const off = -waktu.getTimezoneOffset();
  const tanda = off < 0 ? '-' : '+';
  const m = Math.abs(off);
  return (
    `${String(waktu.getFullYear()).padStart(4, '0')}-${d2(waktu.getMonth() + 1)}-${d2(waktu.getDate())}` +
    `T${d2(waktu.getHours())}:${d2(waktu.getMinutes())}:${d2(waktu.getSeconds())}` +
    `${tanda}${d2(Math.floor(m / 60))}:${d2(m % 60)}`
  );
}
