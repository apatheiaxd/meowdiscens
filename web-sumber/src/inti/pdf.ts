// Pembaca PDF di peramban (pdf.js, berkasnya di public/pdfjs). Dimuat hanya saat ada PDF yang dibuka. Skrip di dalam PDF tidak pernah dijalankan.
const DASAR = '/v1/web/pdfjs/';

interface Halaman {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvas: HTMLCanvasElement; viewport: unknown; background?: string; intent?: 'print' }): { promise: Promise<void>; cancel(): void };
  getTextContent(): Promise<{ items: { str?: string }[] }>;
  cleanup(): void;
}
interface DokumenPdf {
  numPages: number;
  getPage(n: number): Promise<Halaman>;
}
interface Mesin {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: Record<string, unknown>): { promise: Promise<DokumenPdf>; destroy(): Promise<void> };
}

let mesin: Promise<Mesin> | null = null;
function muat(): Promise<Mesin> {
  mesin ??= (import(/* @vite-ignore */ `${DASAR}pdf.min.mjs`) as Promise<Mesin>).then(
    (m) => {
      m.GlobalWorkerOptions.workerSrc = `${DASAR}pdf.worker.min.mjs`;
      return m;
    },
    (e: unknown) => {
      mesin = null; // sambungan putus: dicoba lagi saat dibuka berikutnya
      throw e;
    },
  );
  return mesin;
}

export interface Pdf {
  halaman: number;
  /** Tinggi dibagi lebar. */
  bentuk(n: number): Promise<number>;
  /** Menggambar satu halaman selebar `piksel`. Bisa dibatalkan bila halamannya sudah lewat. `latar` = tidak untuk dilihat, jadi jalan walau tabnya tersembunyi. */
  gambar(n: number, kanvas: HTMLCanvasElement, piksel: number, latar?: boolean): { selesai: Promise<void>; batal(): void };
  teks(n: number): Promise<string>;
  tutup(): void;
}

/** Membuka PDF dari server; yang diunduh hanya bagian yang dilihat. */
export async function bukaPdf(jalur: string, token: string): Promise<Pdf> {
  const m = await muat();
  const tugas = m.getDocument({
    url: jalur,
    httpHeaders: { Authorization: `Bearer ${token}` },
    rangeChunkSize: 262144,
    disableAutoFetch: true,
    disableStream: true,
    useWasm: false,
    wasmUrl: DASAR,
    enableXfa: false,
  });
  let d: DokumenPdf;
  try {
    d = await tugas.promise;
  } catch (e) {
    void tugas.destroy();
    throw e;
  }
  return {
    halaman: d.numPages,
    async bentuk(n) {
      const v = (await d.getPage(n)).getViewport({ scale: 1 });
      return v.height / v.width;
    },
    gambar(n, kanvas, piksel, latar = false) {
      let batal = false;
      let kerja: { promise: Promise<void>; cancel(): void } | null = null;
      const selesai = (async () => {
        const h = await d.getPage(n);
        if (batal) return;
        const v = h.getViewport({ scale: piksel / h.getViewport({ scale: 1 }).width });
        kanvas.width = Math.round(v.width);
        kanvas.height = Math.round(v.height);
        kerja = h.render({ canvas: kanvas, viewport: v, background: '#ffffff', ...(latar ? { intent: 'print' as const } : {}) }); // gambar layar menunggu bingkai animasi, yang berhenti di tab tersembunyi
        await kerja.promise;
        h.cleanup();
      })().catch((e: unknown) => {
        if (!batal) throw e;
      });
      return {
        selesai,
        batal() {
          batal = true;
          kerja?.cancel();
        },
      };
    },
    async teks(n) {
      return (await (await d.getPage(n)).getTextContent()).items.map((x) => x.str ?? '').join(' ');
    },
    tutup() {
      void tugas.destroy();
    },
  };
}
