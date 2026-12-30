import { namaSimpanan } from './alamat';
import { dataKosong, normalkanData, type DataAplikasi, type ItemAntrean } from './model';
import { uuidV4 } from './aturan';

// Penyimpanan data di browser. Antarmuka kecil supaya gudang bisa diuji tanpa browser.
//
// Keadaan (topik, soal, Inbox, ...) disimpan sebagai satu catatan karena selalu bisa ditarik lagi dari server.
// Antrean kirim dan kiriman yang ditolak TIDAK bisa ditarik lagi, jadi disimpan satu per satu di basis data sendiri,
// bertanda akun: tab lain tidak bisa menimpanya, dan sesi yang berakhir tidak menghapusnya.

/** Satu kiriman yang belum sampai (tolak = null) atau yang ditolak server. */
export interface CatatanAntrean {
  id: string;
  akun: string;
  urut: number;
  item: ItemAntrean;
  tolak: { kode: string; pesan: string } | null;
}

export interface Penyimpanan {
  /** null = belum pernah ada data. MELEMPAR bila tidak bisa dibaca: gagal baca tidak boleh dianggap kosong. */
  muat(): Promise<DataAplikasi | null>;
  simpan(d: DataAplikasi): Promise<void>;
  muatAntrean(akun: string): Promise<CatatanAntrean[]>;
  simpanAntrean(taruh: CatatanAntrean[], buang: string[]): Promise<void>;
  /** Jumlah kiriman tersimpan dari semua akun di peramban ini (untuk layar masuk). */
  jumlahTitipan(): Promise<number>;
}

const tanpaAntrean = (d: DataAplikasi): DataAplikasi => ({ ...d, antrean: [], ditolak: [] });
const urutkan = (a: CatatanAntrean, b: CatatanAntrean) => a.urut - b.urut || (a.id < b.id ? -1 : 1);

/** Data versi lama menyimpan antrean di dalam keadaan; diubah menjadi catatan sendiri (urutan dipertahankan). */
export function catatanLama(d: DataAplikasi): CatatanAntrean[] {
  if (d.akun_id === null) return [];
  const akun = d.akun_id;
  return [
    ...d.antrean.map((item, i) => ({ id: item.id, akun, urut: i + 1, item, tolak: null })),
    ...d.ditolak.map((x, i) => ({ id: x.item.id, akun, urut: i + 1, item: x.item, tolak: { kode: x.kode, pesan: x.pesan } })),
  ];
}

export class PenyimpananMemori implements Penyimpanan {
  isi: string | null = null;
  antre = new Map<string, string>();
  async muat(): Promise<DataAplikasi | null> {
    if (this.isi === null) return null;
    const m: unknown = JSON.parse(this.isi);
    const id = typeof m === 'object' && m !== null && typeof (m as { device_id?: unknown }).device_id === 'string'
      ? (m as { device_id: string }).device_id
      : uuidV4();
    const d = normalkanData(m, id);
    const lama = catatanLama(d);
    if (lama.length > 0) await this.simpanAntrean(lama, []);
    return tanpaAntrean(d);
  }
  async simpan(d: DataAplikasi): Promise<void> {
    this.isi = JSON.stringify(tanpaAntrean(d));
  }
  async muatAntrean(akun: string): Promise<CatatanAntrean[]> {
    return [...this.antre.values()].map((x) => JSON.parse(x) as CatatanAntrean).filter((x) => x.akun === akun).sort(urutkan);
  }
  async simpanAntrean(taruh: CatatanAntrean[], buang: string[]): Promise<void> {
    for (const i of buang) this.antre.delete(i);
    for (const c of taruh) this.antre.set(c.id, JSON.stringify(c));
  }
  async jumlahTitipan(): Promise<number> {
    return [...this.antre.values()].filter((x) => (JSON.parse(x) as CatatanAntrean).tolak === null).length;
  }
}

const { db: NAMA_DB, antrean: NAMA_DB_ANTREAN, kunci } = namaSimpanan();
const NAMA_TOKO = 'kv';
const KUNCI_DATA = 'data';
const TOKO_ANTREAN = 'antrean';
const KUNCI_DEVICE = `${kunci}.device_id`;

function bukaDb(nama: string, siapkan: (db: IDBDatabase) => void): Promise<IDBDatabase> {
  return new Promise((ok, gagal) => {
    const r = indexedDB.open(nama, 1);
    r.onupgradeneeded = () => siapkan(r.result);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => gagal(r.error ?? new Error('penyimpanan tidak bisa dibuka'));
    r.onblocked = () => gagal(new Error('penyimpanan sedang dipakai'));
  });
}

function jalankan<T>(db: IDBDatabase, toko: string, mode: IDBTransactionMode, f: (t: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> {
  return new Promise((ok, gagal) => {
    const tx = db.transaction(toko, mode);
    const r = f(tx.objectStore(toko));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = () => gagal(tx.error);
    tx.onabort = () => gagal(tx.error);
  });
}

/** device_id disimpan PERMANEN di localStorage (juga ditiru ke data) agar tak berganti. */
export function idPerangkat(): string {
  try {
    const ada = localStorage.getItem(KUNCI_DEVICE);
    if (ada) return ada;
    const baru = uuidV4();
    localStorage.setItem(KUNCI_DEVICE, baru);
    return baru;
  } catch {
    return uuidV4();
  }
}

export class PenyimpananIdb implements Penyimpanan {
  private db: Promise<IDBDatabase> | null = null;
  private dbAntrean: Promise<IDBDatabase> | null = null;

  private buka(): Promise<IDBDatabase> {
    this.db ??= bukaDb(NAMA_DB, (d) => d.createObjectStore(NAMA_TOKO)).then((d) => {
      d.onclose = () => (this.db = null);
      return d;
    });
    this.db.catch(() => (this.db = null));
    return this.db;
  }
  private bukaAntrean(): Promise<IDBDatabase> {
    this.dbAntrean ??= bukaDb(NAMA_DB_ANTREAN, (d) => d.createObjectStore(TOKO_ANTREAN, { keyPath: 'id' }).createIndex('akun', 'akun')).then((d) => {
      d.onclose = () => (this.dbAntrean = null);
      return d;
    });
    this.dbAntrean.catch(() => (this.dbAntrean = null));
    return this.dbAntrean;
  }

  async muat(): Promise<DataAplikasi | null> {
    const db = await this.buka();
    const m = await jalankan(db, NAMA_TOKO, 'readonly', (t) => t.get(KUNCI_DATA));
    if (m === undefined) return null;
    const d = normalkanData(m, idPerangkat());
    const lama = catatanLama(d);
    if (lama.length > 0) {
      // Antrean dipindah dulu, baru dikosongkan dari keadaan: berhenti di tengah hanya berarti dipindah sekali lagi.
      await this.simpanAntrean(lama, []);
      await this.simpan(d);
    }
    return tanpaAntrean(d);
  }
  async simpan(d: DataAplikasi): Promise<void> {
    const db = await this.buka();
    await jalankan(db, NAMA_TOKO, 'readwrite', (t) => t.put(JSON.parse(JSON.stringify(tanpaAntrean(d))), KUNCI_DATA));
  }
  async muatAntrean(akun: string): Promise<CatatanAntrean[]> {
    const db = await this.bukaAntrean();
    const semua = await jalankan(db, TOKO_ANTREAN, 'readonly', (t) => t.index('akun').getAll(akun) as IDBRequest<CatatanAntrean[]>);
    return (semua ?? []).sort(urutkan);
  }
  async simpanAntrean(taruh: CatatanAntrean[], buang: string[]): Promise<void> {
    if (taruh.length === 0 && buang.length === 0) return;
    const db = await this.bukaAntrean();
    await jalankan(db, TOKO_ANTREAN, 'readwrite', (t) => {
      for (const i of buang) t.delete(i);
      for (const c of taruh) t.put(JSON.parse(JSON.stringify(c)));
      return null;
    });
  }
  async jumlahTitipan(): Promise<number> {
    const db = await this.bukaAntrean();
    const semua = await jalankan(db, TOKO_ANTREAN, 'readonly', (t) => t.getAll() as IDBRequest<CatatanAntrean[]>);
    return (semua ?? []).filter((c) => c.tolak === null).length;
  }
}

export function dataBaru(): DataAplikasi {
  return dataKosong(idPerangkat());
}
