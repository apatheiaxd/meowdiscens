import { jawabanDariJson, type EntriRaw, type HalamanJawaban, type HasilJawab, type KlienApi, type Penilaian } from './api';

// Cache Raw dan penilaian selama halaman terbuka: Raw dan dashboard memakai data yang sama
// (isi tulisan ada di Raw, ringkasan ada di /v1/penilaian).

let raw: EntriRaw[] | null = null;
let rawJanji: Promise<EntriRaw[]> | null = null;
let nilai: Penilaian | null = null;
/** Naik tiap sesi berganti: tarikan yang dimulai di sesi lama tidak boleh mengisi cache sesi baru. */
let sesi = 0;

export function rawTersimpan(): EntriRaw[] | null {
  return raw;
}
export function penilaianTersimpan(): Penilaian | null {
  return nilai;
}

/** Semua entri Raw, terbaru dulu. Ditarik per 500 mengikuti kursor. */
export function muatRaw(api: KlienApi, token: string, segar = false): Promise<EntriRaw[]> {
  if (!segar && raw) return Promise.resolve(raw);
  if (!segar && rawJanji) return rawJanji;
  const s = sesi;
  const janji = (async () => {
    const semua: EntriRaw[] = [];
    let kursor: string | null = null;
    for (let i = 0; i < 1000; i++) {
      const h = await api.raw(token, kursor, 500);
      semua.push(...h.entri);
      if (!h.adaLagi || !h.kursor || h.kursor === kursor) break;
      kursor = h.kursor;
    }
    semua.reverse();
    if (s === sesi) raw = semua;
    return semua;
  })();
  rawJanji = janji;
  janji.catch(() => undefined).finally(() => {
    if (rawJanji === janji) rawJanji = null;
  });
  return janji;
}

export async function muatPenilaian(api: KlienApi, token: string): Promise<Penilaian> {
  const s = sesi;
  const n = await api.penilaian(token);
  if (s === sesi) nilai = n;
  return n;
}

/** Satu halaman soal yang sudah dijawab, terbaru dulu; `hasil` kosong = semua. */
export async function ambilJawaban(api: KlienApi, token: string, hasil: HasilJawab | null, kursor: string | null): Promise<HalamanJawaban> {
  return jawabanDariJson(await api.json('GET', '/jawaban', token, { query: { batas: '20', ...(hasil ? { hasil } : {}), ...(kursor ? { kursor } : {}) } }));
}

/** Ringkasan sebaris: tertinggi, terendah, rata-rata dari angka. */
export function ringkasAngka(xs: number[]): { n: number; tertinggi: number; terendah: number; rata: number } {
  if (xs.length === 0) return { n: 0, tertinggi: 0, terendah: 0, rata: 0 };
  let t = -Infinity;
  let r = Infinity;
  let j = 0;
  for (const x of xs) {
    t = Math.max(t, x);
    r = Math.min(r, x);
    j += x;
  }
  return { n: xs.length, tertinggi: t, terendah: r, rata: j / xs.length };
}

/** Dipanggil gudang saat sesi mulai dan berakhir: catatan satu akun tidak boleh terlihat akun berikutnya. */
export function lupakan(): void {
  sesi++;
  raw = null;
  rawJanji = null;
  nilai = null;
}

/** Entri Raw yang dihapus pengguna dibuang dari cache halaman ini. */
export function buangRawTersimpan(id: string): void {
  if (raw) raw = raw.filter((e) => e.id !== id);
}
