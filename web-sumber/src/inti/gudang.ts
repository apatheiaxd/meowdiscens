import {
  adaKarakterKontrol,
  alasanTeksTakSah,
  BATAS,
  byteJson,
  isoDenganOffset,
  kunciBidang,
  kunciJudul,
  normalisasiTeks,
  panjangTeks,
  uuidV4,
} from './aturan';
import { KAP_APP, type HasilItem, type Peristiwa } from './api';
import { gantiBidang } from './bidang';
import { namaAlasanHapus } from './masalah';
import { benarKah, durasiMs, isiSesi, kunciUji, type SesiKuis } from './kuis';
import {
  JENIS_ITEM,
  kosongkanAkun,
  type AturSemangat,
  type BidangDihapus,
  type BidangIsi,
  type DataAplikasi,
  type HasilAi,
  type ItemAntrean,
  type ItemInbox,
  type JenisHasil,
  type Pengaturan,
  type Penghitung,
  type Soal,
  type Topik,
} from './model';
import type { RingkasKuis } from './putaran19';
import { lupakan } from './riwayat';
import type { CatatanAntrean, Penyimpanan } from './simpan';
import { dataBaru } from './simpan';

const BATAS_RIWAYAT_KIRIM = 100;
const BATAS_INBOX = 50;
const BATAS_HASIL = 600;

type Pendengar = () => void;

/**
 * Keadaan lokal dan satu-satunya pintu mutasi. Tiap mutasi pengguna menambah item
 * antrean kirim (FIFO) dan menyimpan. Mutasi mengembalikan null bila berhasil,
 * atau kode alasan penolakan.
 */
export class Gudang {
  data: DataAplikasi;
  /** Naik tiap ada perubahan; dipakai layar untuk tahu perlu menggambar ulang. */
  versi = 0;
  /** Penulisan ke peramban gagal: perubahan terbaru hanya hidup selama halaman ini terbuka. */
  gagalSimpan = false;
  /** Kiriman dari sesi sebelumnya yang dipasang lagi sesudah masuk (untuk pemberitahuan di layar). */
  dipulihkan = 0;
  /** Kiriman yang menunggu akunnya masuk lagi (dipakai layar masuk). */
  titipan = 0;
  private pendengar = new Set<Pendengar>();
  private kotor = false;
  private menulis = false;
  private janji: Promise<void> | null = null;
  /** Perubahan antrean yang belum tertulis: catatan yang ditaruh dan id yang dibuang. */
  private taruh = new Map<string, CatatanAntrean>();
  private buang = new Set<string>();
  private urut = new Map<string, number>();
  private urutAkhir = 0;

  constructor(
    private readonly penyimpanan: Penyimpanan,
    data: DataAplikasi,
    private token: string | null,
    private readonly simpanToken: (t: string | null) => void,
    private readonly sekarang: () => Date = () => new Date(),
  ) {
    this.data = data;
  }

  /** Melempar bila penyimpanan tidak bisa dibaca; pemanggil tidak boleh melanjutkan dengan data kosong di atasnya. */
  static async buka(
    penyimpanan: Penyimpanan,
    token: string | null,
    simpanToken: (t: string | null) => void,
    sekarang?: () => Date,
  ): Promise<Gudang> {
    let d = await penyimpanan.muat();
    const baru = d === null;
    d ??= dataBaru();
    // Token hilang tetapi data akun masih ada: keadaannya dilepas. Antreannya tetap tersimpan bertanda akun itu.
    if (token === null && d.akun_id !== null) d = kosongkanAkun(d);
    // Kemampuan klien berubah (mis. mulai menerima soal kuis): tarik ulang penuh sekali.
    const kapBerubah = d.kap_sinkron !== KAP_APP;
    if (kapBerubah) {
      d.kursor = null;
      d.kap_sinkron = KAP_APP;
    }
    const g = new Gudang(penyimpanan, d, token, simpanToken, sekarang);
    if (d.akun_id !== null) await g.pasangDariPenyimpanan();
    else g.titipan = await penyimpanan.jumlahTitipan().catch(() => 0);
    if (baru || kapBerubah) await g.simpanSemua();
    return g;
  }

  // ── pengamatan ───────────────────────────────────────────────────────────
  langgan(f: Pendengar): () => void {
    this.pendengar.add(f);
    return () => this.pendengar.delete(f);
  }
  private beri(): void {
    this.versi++;
    for (const f of [...this.pendengar]) f();
  }

  // ── sesi ─────────────────────────────────────────────────────────────────
  get tokenAktif(): string | null {
    return this.token;
  }
  get sudahMasuk(): boolean {
    return this.token !== null && this.data.akun_id !== null;
  }
  get menunggu(): number {
    return this.data.antrean.length;
  }

  async simpanSesi(token: string, akunId: string, zonaWaktu: string): Promise<void> {
    lupakan();
    if (this.data.akun_id !== null && this.data.akun_id !== akunId) this.data = kosongkanAkun(this.data);
    if (this.data.milik !== akunId) Object.assign(this.data, { milik: akunId, tur: {}, semangat: { mati: false, sembunyi: [], ditutup: null } });
    this.token = token;
    this.data.akun_id = akunId;
    this.data.zona_waktu = zonaWaktu;
    this.data.kap_sinkron = KAP_APP;
    this.simpanToken(token);
    // Kiriman yang tertinggal dari sesi sebelumnya milik akun yang sama dipasang lagi.
    await this.pasangDariPenyimpanan();
    this.dipulihkan = this.data.antrean.length;
    this.titipan = 0;
    await this.simpanSemua();
    this.beri();
  }

  /**
   * Sesi berakhir (keluar, token mati, atau perangkat dicabut). Keadaan dikosongkan, tetapi kiriman yang belum sampai
   * tetap tersimpan bertanda akun ini dan dikirim saat akun yang sama masuk lagi. `buangAntrean` hanya atas pilihan pengguna.
   */
  async akhiriSesi(buangAntrean = false): Promise<void> {
    lupakan();
    if (buangAntrean) {
      for (const i of [...this.data.antrean.map((e) => e.id), ...this.data.ditolak.map((e) => e.item.id)]) this.lepas(i);
    }
    await this.simpanSemua().catch(() => undefined);
    this.token = null;
    this.data = kosongkanAkun(this.data);
    this.urut.clear();
    this.dipulihkan = 0;
    this.simpanToken(null);
    await this.simpanSemua().catch(() => undefined);
    this.titipan = await this.penyimpanan.jumlahTitipan().catch(() => 0);
    this.beri();
  }

  // ── antrean di penyimpanan ─────────────────────────────────────────────────
  private catat(item: ItemAntrean, tolak: CatatanAntrean['tolak'] = null): void {
    const akun = this.data.akun_id;
    if (akun === null) return;
    let u = this.urut.get(item.id);
    if (u === undefined) {
      u = Math.max(this.urutAkhir + 1, this.sekarang().getTime());
      this.urutAkhir = u;
      this.urut.set(item.id, u);
    }
    this.buang.delete(item.id);
    this.taruh.set(item.id, { id: item.id, akun, urut: u, item, tolak });
  }
  private lepas(id: string): void {
    this.taruh.delete(id);
    this.urut.delete(id);
    this.buang.add(id);
  }
  private pasang(daftar: CatatanAntrean[]): void {
    this.data.antrean = daftar.filter((c) => c.tolak === null).map((c) => c.item);
    this.data.ditolak = daftar.filter((c) => c.tolak !== null).map((c) => ({ item: c.item, kode: c.tolak!.kode, pesan: c.tolak!.pesan }));
    this.urut = new Map(daftar.map((c) => [c.id, c.urut]));
    for (const c of daftar) this.urutAkhir = Math.max(this.urutAkhir, c.urut);
    this.ulangLokal();
  }
  private async pasangDariPenyimpanan(): Promise<void> {
    const akun = this.data.akun_id;
    if (akun !== null) this.pasang(await this.penyimpanan.muatAntrean(akun));
  }

  /** Menyamakan antrean dengan penyimpanan: kiriman dari tab lain ikut, yang sudah dikirim tab lain hilang. */
  async segarkanAntrean(): Promise<void> {
    const akun = this.data.akun_id;
    if (akun === null) return;
    await this.tunggu().catch(() => undefined);
    const daftar = await this.penyimpanan.muatAntrean(akun).catch(() => null);
    // Ada perubahan sendiri yang belum tertulis (atau gagal ditulis): memori yang benar.
    if (daftar === null || this.taruh.size > 0 || this.buang.size > 0 || this.data.akun_id !== akun) return;
    const kini = [...this.data.antrean.map((e) => e.id), ...this.data.ditolak.map((e) => '!' + e.item.id)].sort().join();
    if (kini === daftar.map((c) => (c.tolak ? '!' : '') + c.id).sort().join()) return;
    this.pasang(daftar);
    this.beri();
  }

  /** Efek kiriman yang belum sampai diterapkan lagi di atas keadaan dari server atau dari penyimpanan. */
  private ulangLokal(): void {
    const d = this.data;
    const topik = new Map(d.topik.map((t) => [t.id, t]));
    const soal = new Map(d.soal.map((s) => [s.id, s]));
    let judulAda: Set<string> | null = null;
    for (const a of d.antrean) {
      const isi = a.isi;
      switch (a.jenis) {
        case JENIS_ITEM.selesaiTopik: {
          const t = topik.get(String(isi['topik_id']));
          if (t) t.status = 'selesai';
          break;
        }
        case JENIS_ITEM.hapusTopik:
        case JENIS_ITEM.pulihkanTopik: {
          const t = topik.get(String(isi['topik_id']));
          if (t && t.status !== 'selesai') {
            if (a.jenis === JENIS_ITEM.hapusTopik) keArsip(t, a.dibuat, isi['masalah'], isi['alasan']);
            else t.status = 'antre';
          }
          break;
        }
        case JENIS_ITEM.tambahTopik: {
          const judul = String(isi['judul'] ?? '');
          if (topik.has(a.id)) break;
          judulAda ??= new Set(d.topik.map((e) => kunciJudul(e.judul)));
          if (judulAda.has(kunciJudul(judul))) break;
          judulAda.add(kunciJudul(judul));
          const t = topikDariJson({ id: a.id, judul, bidang: isi['bidang'], deskripsi: isi['deskripsi'], status: 'antre', dibuat: a.dibuat })!;
          d.topik.push(t);
          topik.set(t.id, t);
          break;
        }
        case JENIS_ITEM.jawabanAssessment: {
          const s = soal.get(String(isi['soal_id']));
          if (s) s.status = 'dijawab';
          break;
        }
        case JENIS_ITEM.sesiKuis:
          for (const j of Array.isArray(isi['jawaban']) ? (isi['jawaban'] as Obj[]) : []) {
            const s = soal.get(String(j['soal_id']));
            if (s && j['pilihan'] !== null) s.status = 'dijawab';
          }
          break;
        case JENIS_ITEM.umpanBalik: {
          const s = soal.get(String(isi['soal_id']));
          if (s) s.status = 'ditahan';
          break;
        }
        case JENIS_ITEM.laporHasil:
        case JENIS_ITEM.batalLapor:
          this.tandaiLapor(String(isi['jenis']), String(isi['ref']), a.jenis === JENIS_ITEM.laporHasil);
          break;
        case JENIS_ITEM.bacaInbox: {
          const x = d.inbox.find((e) => e.id === isi['inbox_id']);
          if (x) x.dibaca = true;
          break;
        }
        case JENIS_ITEM.bacaInboxSemua:
          for (const x of d.inbox) if (Date.parse(x.waktu) <= Date.parse(String(isi['sampai']))) x.dibaca = true;
          break;
        case JENIS_ITEM.hapusInbox:
          d.inbox = d.inbox.filter((e) => e.id !== isi['inbox_id']);
          break;
        case JENIS_ITEM.ubahPengaturan:
          d.pengaturan = pengaturanDariJson({ ...d.pengaturan, ...isi });
          break;
        case JENIS_ITEM.isiBidang:
          this.simpanArti(String(isi['nama']), String(isi['teks'] ?? ''));
          break;
        case JENIS_ITEM.ubahBidang:
          gantiBidang(d, String(isi['dari']), String(isi['jadi']));
          break;
        case JENIS_ITEM.hapusBidang:
          this.lepasBidang(String(isi['nama']), a.dibuat);
          break;
        case JENIS_ITEM.pulihkanBidang:
          this.keluarkanDariDihapus(String(isi['nama']));
          break;
        default:
          break;
      }
    }
  }

  // ── mutasi pengguna ──────────────────────────────────────────────────────
  tambahHasilBelajar(teks: string, topikId: string | null = null): string | null {
    const alasan = alasanTeksTakSah(teks);
    if (alasan) return alasan;
    this.antre(JENIS_ITEM.hasilBelajar, { teks: normalisasiTeks(teks), topik_id: topikId });
    return null;
  }

  selesaikanTopik(topikId: string, teks: string): string | null {
    const t = this.data.topik.find((e) => e.id === topikId);
    if (!t) return 'topik_tidak_ditemukan';
    if (t.status === 'selesai') return 'topik_sudah_selesai';
    const alasan = alasanTeksTakSah(teks);
    if (alasan) return alasan;
    t.status = 'selesai';
    this.antre(JENIS_ITEM.selesaiTopik, { topik_id: topikId, teks: normalisasiTeks(teks) });
    return null;
  }

  /** Tong sampah (#135): topik pindah ke Arsip beserta alasannya. "Lainnya" perlu penjelasan, karena tanpa itu tidak ada yang bisa dipelajari. */
  hapusTopik(topikId: string, masalah: string | null, alasan = ''): string | null {
    const t = this.data.topik.find((e) => e.id === topikId);
    if (!t) return 'topik_tidak_ditemukan';
    if (t.status === 'selesai') return 'topik_sudah_selesai';
    if (t.status === 'ditahan') return null;
    const a = normalisasiTeks(alasan).trim();
    if (!masalah || !namaAlasanHapus(masalah)) return 'alasan_belum_dipilih';
    if (masalah === 'lainnya' && !a) return 'alasan_kosong';
    if (panjangTeks(a) > BATAS.alasanLapor) return 'alasan_terlalu_panjang';
    if (adaKarakterKontrol(a)) return 'permintaan_salah';
    keArsip(t, isoDenganOffset(this.sekarang()), masalah, a);
    this.antre(JENIS_ITEM.hapusTopik, { topik_id: topikId, judul: t.judul, masalah, ...(a ? { alasan: a } : {}) });
    return null;
  }

  /** Banyak topik sekaligus (paket Learning List): satu simpan, satu pemberitahuan. */
  async tambahBanyakTopik(
    butir: Iterable<{ judul: string; bidang: string[]; deskripsi: string }>,
  ): Promise<{ ok: number; tolak: number }> {
    const indeks = this.indeksJudul();
    let ok = 0;
    let tolak = 0;
    for (const b of butir) {
      if (this.tambahTopikDalam(b.judul, b.bidang, b.deskripsi, indeks) === null) ok++;
      else tolak++;
    }
    await this.simpanSemua();
    this.beri();
    return { ok, tolak };
  }

  async tandaiPaketDitambahkan(inboxId: string): Promise<void> {
    const x = this.data.inbox.find((e) => e.id === inboxId);
    if (!x) return;
    x.paketDitambahkan = true;
    await this.simpanSemua();
    this.beri();
  }

  private indeksJudul(): Map<string, number> {
    return new Map(this.data.topik.map((t, i) => [kunciJudul(t.judul), i]));
  }

  private tambahTopikDalam(judul: string, bidang: string[], deskripsi: string, indeks: Map<string, number>): string | null {
    const j = normalisasiTeks(judul).trim().replace(/\s+/gu, ' ');
    if (j === '') return 'judul_kosong';
    if (panjangTeks(j) > BATAS.judul) return 'judul_terlalu_panjang';
    if (adaKarakterKontrol(j)) return 'permintaan_salah';
    const d = normalisasiTeks(deskripsi).trim();
    if (panjangTeks(d) > BATAS.deskripsi) return 'deskripsi_terlalu_panjang';
    if (adaKarakterKontrol(d)) return 'permintaan_salah';
    const b: string[] = [];
    for (const e of bidang) {
      if (b.length >= BATAS.jumlahBidang) break;
      const t = [...normalisasiTeks(e).trim()].slice(0, BATAS.bidang).join('').trim(); // satu bidang kepanjangan tidak menggagalkan topiknya
      if (t !== '' && !adaKarakterKontrol(t) && !b.some((x) => kunciBidang(x) === kunciBidang(t))) b.push(t);
    }
    const idItem = uuidV4();
    const ada = indeks.get(kunciJudul(j));
    if (ada !== undefined) {
      const t = this.data.topik[ada];
      for (const x of b) if (!t.bidang.some((y) => kunciBidang(y) === kunciBidang(x))) t.bidang = [...t.bidang, x];
      if (!t.deskripsi) t.deskripsi = d;
    } else {
      // ID topik = ID item (kontrak A3 butir 3); kunci_acak dari server.
      this.data.topik.push({
        id: idItem,
        judul: j,
        bidang: b,
        status: 'antre',
        dibuat: new Date(this.sekarang()).toISOString(),
        kunci_acak: 0.5,
        deskripsi: d,
      });
      indeks.set(kunciJudul(j), this.data.topik.length - 1);
    }
    this.antre(JENIS_ITEM.tambahTopik, { judul: j, bidang: b, ...(d !== '' ? { deskripsi: d } : {}) }, idItem, false);
    return null;
  }

  jawabSoal(soalId: string, teks: string): string | null {
    const s = this.data.soal.find((e) => e.id === soalId);
    if (!s) return 'soal_tidak_ditemukan';
    if (s.status !== 'antre') return 'soal_sudah_dijawab';
    const alasan = alasanTeksTakSah(teks);
    if (alasan) return alasan;
    s.status = 'dijawab';
    this.antre(JENIS_ITEM.jawabanAssessment, { soal_id: soalId, teks: normalisasiTeks(teks) });
    return null;
  }

  bacaInbox(inboxId: string): string | null {
    const x = this.data.inbox.find((e) => e.id === inboxId);
    if (!x) return 'tidak_ditemukan';
    if (x.dibaca) return null;
    x.dibaca = true;
    this.antre(JENIS_ITEM.bacaInbox, { inbox_id: inboxId });
    return null;
  }

  hapusInbox(inboxId: string): void {
    const sisa = this.data.inbox.filter((e) => e.id !== inboxId);
    if (sisa.length === this.data.inbox.length) return;
    this.data.inbox = sisa;
    this.antre(JENIS_ITEM.hapusInbox, { inbox_id: inboxId });
  }

  bacaSemuaInbox(): void {
    const belum = this.data.inbox.filter((e) => !e.dibaca);
    if (belum.length === 0) return;
    for (const e of belum) e.dibaca = true;
    // Hanya sampai pesan terbaru yang terlihat di sini: yang datang sesudahnya tetap belum dibaca.
    this.antre(JENIS_ITEM.bacaInboxSemua, { sampai: belum.reduce((a, e) => (Date.parse(e.waktu) > Date.parse(a) ? e.waktu : a), belum[0].waktu) });
  }

  ubahPengaturan(baru: Pengaturan): string | null {
    if (baru.jumlah_tampil < 1 || baru.jumlah_tampil > 50) return 'jumlah_tampil_di_luar_batas';
    if (baru.fokus_bidang.length > BATAS.jumlahBidang) return 'fokus_bidang_terlalu_banyak';
    if (baru.fokus_bidang.some((e) => panjangTeks(e) > BATAS.bidang)) return 'fokus_bidang_terlalu_panjang';
    this.data.pengaturan = { ...baru, fokus_bidang: [...baru.fokus_bidang] };
    this.antre(JENIS_ITEM.ubahPengaturan, { ...baru });
    return null;
  }

  // ── bidang (#140) ─────────────────────────────────────────────────────────

  /** Bidang baru beserta deskripsinya. Yang pernah dihapus dipulihkan beserta topiknya. */
  tambahBidang(nama: string, teks: string): string | null {
    const n = rapikanBidang(nama);
    const alasan = alasanBidangTakSah(n);
    if (alasan) return alasan;
    if (normalisasiTeks(teks).trim() === '') return 'deskripsi_kosong';
    if (panjangTeks(normalisasiTeks(teks).trim()) > BATAS.deskripsi) return 'deskripsi_terlalu_panjang';
    if (this.data.bidang_dihapus.some((x) => kunciBidang(x.nama) === kunciBidang(n))) this.pulihkanBidang(n);
    return this.isiBidang(n, teks);
  }

  /** Deskripsi bidang selalu tulisan pemakai: diketik, atau disalin dari Raw. Tanpa deskripsi, sebuah nama belum menjadi bidang. */
  isiBidang(nama: string, teks: string): string | null {
    const n = rapikanBidang(nama);
    const t = normalisasiTeks(teks).trim();
    const alasan = alasanBidangTakSah(n);
    if (alasan) return alasan;
    if (t === '') return 'deskripsi_kosong';
    if (panjangTeks(t) > BATAS.deskripsi) return 'deskripsi_terlalu_panjang';
    if (adaKarakterKontrol(t)) return 'permintaan_salah';
    this.simpanArti(n, t);
    this.antre(JENIS_ITEM.isiBidang, { nama: n, teks: t });
    return null;
  }

  private simpanArti(nama: string, teks: string): void {
    this.data.bidang_isi = [...this.data.bidang_isi.filter((x) => kunciBidang(x.nama) !== kunciBidang(nama)), { nama, teks }];
  }

  fokuskanBidang(nama: string, nyala: boolean): string | null {
    const p = this.data.pengaturan;
    const lain = p.fokus_bidang.filter((x) => kunciBidang(x) !== kunciBidang(nama));
    if (nyala && lain.length < p.fokus_bidang.length) return null;
    return this.ubahPengaturan({ ...p, fokus_bidang: nyala ? [...lain, nama] : lain });
  }

  /** Ganti nama di semua topik dan soal. Bila nama barunya sudah dipakai bidang lain, keduanya bergabung. */
  ubahBidang(dari: string, jadi: string): string | null {
    const n = rapikanBidang(jadi);
    const alasan = alasanBidangTakSah(n);
    if (alasan) return alasan;
    if (n === dari) return null;
    gantiBidang(this.data, dari, n);
    this.antre(JENIS_ITEM.ubahBidang, { dari, jadi: n });
    return null;
  }

  /** Topik dan soalnya tetap ada; hanya bidangnya yang lepas. */
  hapusBidang(nama: string): void {
    this.lepasBidang(nama, isoDenganOffset(this.sekarang()));
    this.antre(JENIS_ITEM.hapusBidang, { nama });
  }

  /** Topik yang dulu memakainya hanya diketahui server, jadi bidangnya muncul lagi di topik sesudah tersambung. */
  pulihkanBidang(nama: string): void {
    this.keluarkanDariDihapus(nama);
    this.antre(JENIS_ITEM.pulihkanBidang, { nama });
  }

  private lepasBidang(nama: string, waktu: string): void {
    const d = this.data;
    const k = kunciBidang(nama);
    const topik = d.topik.filter((t) => t.bidang.some((x) => kunciBidang(x) === k)).length;
    gantiBidang(d, nama, null);
    if (!d.bidang_dihapus.some((x) => kunciBidang(x.nama) === k)) d.bidang_dihapus = [{ nama, topik, waktu }, ...d.bidang_dihapus];
  }

  private keluarkanDariDihapus(nama: string): void {
    this.data.bidang_dihapus = this.data.bidang_dihapus.filter((x) => kunciBidang(x.nama) !== kunciBidang(nama));
  }

  // ── kuis, Polished, Raw (putaran 19) ───────────────────────────────────────

  /** Sesi kuis selesai: soal dijawab keluar dari bank, yang habis tetap; satu item antrean. */
  async simpanSesiKuis(sesi: SesiKuis): Promise<void> {
    if (sesi.jawaban.length === 0) return;
    for (const j of sesi.jawaban) {
      const s = this.data.soal.find((e) => e.id === j.soal.id);
      if (!s) continue;
      s.terakhir_tampil = new Date(j.tampil).toISOString();
      if (j.pilihan !== null) s.status = 'dijawab';
    }
    const st = this.data.stat_kuis;
    st.sesi++;
    for (const j of sesi.jawaban) {
      if (j.pilihan === null) continue;
      const u = (st.per[kunciUji(j.soal.bidang, j.soal.jenis_assessment)] ??= { n: 0, b: 0 });
      u.n++;
      st.dijawab++;
      if (benarKah(j)) {
        st.benar++;
        u.b++;
      }
      st.total_jawab_ms += Math.max(durasiMs(j) ?? 0, 0);
    }
    this.antre(JENIS_ITEM.sesiKuis, isiSesi(sesi), sesi.id, false);
    await this.simpanSemua();
    this.beri();
  }

  /** Angka kuis dari server (semua perangkat) menggantikan hitungan di perangkat ini, kecuali masih ada sesi yang belum terkirim. */
  async samakanStatKuis(r: RingkasKuis): Promise<void> {
    if (this.data.antrean.some((a) => a.jenis === JENIS_ITEM.sesiKuis)) return;
    const per = Object.fromEntries(r.per_jenis.map((x) => [kunciUji(x.bidang, x.jenis), { n: x.dijawab, b: x.benar }]));
    this.data.stat_kuis = { dijawab: r.dijawab, benar: r.benar, sesi: r.sesi, total_jawab_ms: (r.rata_jawab_ms ?? 0) * r.dijawab, per };
    await this.simpanSemua();
    this.beri();
  }

  editPolished(id: string, teks: string, judul?: string): string | null {
    const alasan = alasanTeksTakSah(teks);
    if (alasan) return alasan;
    const j = judul === undefined ? '' : normalisasiTeks(judul).trim();
    if (panjangTeks(j) > BATAS.judulPolished) return 'judul_terlalu_panjang';
    this.antre(JENIS_ITEM.editPolished, { id, teks: normalisasiTeks(teks), ...(j ? { judul: j } : {}) });
    return null;
  }

  /** #102: laporkan satu hasil kerja AI. Alasan dan tanda masalah boleh kosong. */
  laporHasil(jenis: JenisHasil, ref: string, masalah: string | null = null, alasan = ''): string | null {
    const t = normalisasiTeks(alasan).trim();
    if (panjangTeks(t) > BATAS.alasanLapor) return 'alasan_terlalu_panjang';
    if (adaKarakterKontrol(t)) return 'permintaan_salah';
    if (this.sudahDilaporkan(jenis, ref)) return 'sudah_dilaporkan';
    this.tandaiLapor(jenis, ref, true);
    this.antre(JENIS_ITEM.laporHasil, { jenis, ref, ...(masalah ? { masalah } : {}), ...(t ? { alasan: t } : {}) });
    return null;
  }

  /** Laporan bebas untuk developer, bukan tentang satu hasil AI. */
  laporkan(teks: string): string | null {
    const t = normalisasiTeks(teks).trim();
    if (t === '') return 'teks_kosong';
    if (panjangTeks(t) > BATAS.alasanLapor) return 'alasan_terlalu_panjang';
    if (adaKarakterKontrol(t)) return 'permintaan_salah';
    this.antre(JENIS_ITEM.umpanBalik, { teks: t });
    return null;
  }

  batalLapor(jenis: JenisHasil, ref: string): void {
    this.tandaiLapor(jenis, ref, false);
    this.antre(JENIS_ITEM.batalLapor, { jenis, ref });
  }

  sudahDilaporkan(jenis: string, ref: string): boolean {
    const h = this.data.hasil.find((e) => e.jenis === jenis && e.ref === ref);
    if (h) return h.status === 'dilaporkan';
    if (jenis === 'soal' && this.data.soal.some((s) => s.id === ref && s.status === 'ditahan')) return true;
    // Entri hasilnya belum sampai (mis. soal yang baru dikerjakan): yang menentukan tindakan terakhir di perangkat ini.
    const lapor = (a: ItemAntrean) => (a.jenis === JENIS_ITEM.laporHasil || a.jenis === JENIS_ITEM.batalLapor) && a.isi['jenis'] === jenis && a.isi['ref'] === ref;
    const akhir = this.data.antrean.filter(lapor).at(-1) ?? this.data.terkirim.find((t) => lapor(t.item))?.item;
    return akhir?.jenis === JENIS_ITEM.laporHasil;
  }

  /** Akibat laporan di perangkat: hasil disisihkan, tidak dihapus. */
  private tandaiLapor(jenis: string, ref: string, lapor: boolean): void {
    const h = this.data.hasil.find((e) => e.jenis === jenis && e.ref === ref);
    if (h) h.status = lapor ? 'dilaporkan' : 'baru';
    if (jenis === 'soal') {
      const s = this.data.soal.find((e) => e.id === ref);
      if (s && s.status !== 'dijawab') s.status = lapor ? 'ditahan' : 'antre';
    } else if (jenis === 'topik') {
      const t = this.data.topik.find((e) => e.id === ref);
      if (t && t.status !== 'selesai') t.status = lapor ? 'ditahan' : 'antre';
    }
  }

  // ── tur dan penyemangat (hanya di perangkat ini) ───────────────────────────
  async tandaiTur(langkah: { id: string; versi: number }[]): Promise<void> {
    for (const l of langkah) this.data.tur[l.id] = Math.max(this.data.tur[l.id] ?? 0, l.versi);
    await this.simpanSemua();
    this.beri();
  }
  async aturSemangat(u: Partial<AturSemangat>): Promise<void> {
    this.data.semangat = { ...this.data.semangat, ...u };
    await this.simpanSemua();
    this.beri();
  }

  async aturSisi(ringkas: boolean): Promise<void> {
    this.data.sisi_ringkas = ringkas;
    await this.simpanSemua();
    this.beri();
  }

  hapusRaw(rawId: string): void {
    this.antre(JENIS_ITEM.hapusRaw, { raw_id: rawId });
  }

  /** Acakan dan fokus Assessment: lokal saja, tidak masuk antrean kirim. */
  async aturAssessment(acak: number | null, fokus: string[]): Promise<void> {
    this.data.assessment = { acak, fokus: [...fokus] };
    await this.simpanSemua();
    this.beri();
  }

  async bersihkanDitolak(): Promise<void> {
    for (const x of this.data.ditolak) this.lepas(x.item.id);
    this.data.ditolak = [];
    await this.simpanSemua();
    this.beri();
  }

  // ── dipakai penyinkron ───────────────────────────────────────────────────
  /** Kepala antrean: paling banyak n butir DAN paling banyak `byte`; selalu paling sedikit satu butir. */
  kepalaAntrean(n: number = BATAS.itemKirim, byte: number = BATAS.byteKirim): ItemAntrean[] {
    const maks = Math.min(Math.max(n, 1), BATAS.itemKirim);
    const out: ItemAntrean[] = [];
    let isi = 0;
    for (const i of this.data.antrean) {
      if (out.length >= maks) break;
      const b = byteJson(i) + 1;
      if (out.length > 0 && isi + b > byte) break;
      out.push(i);
      isi += b;
    }
    return out;
  }

  /** Butir yang tidak mungkin terkirim dipindah ke daftar ditolak dengan isinya utuh, supaya yang lain bisa jalan. */
  async tolakSendiri(id: string, kode: string, pesan: string): Promise<void> {
    const i = this.data.antrean.findIndex((e) => e.id === id);
    if (i < 0) return;
    const [item] = this.data.antrean.splice(i, 1);
    this.tolak(item, kode, pesan);
    await this.simpanSemua();
    this.beri();
  }
  private tolak(item: ItemAntrean, kode: string, pesan: string): void {
    this.data.ditolak.push({ item, kode, pesan });
    this.catat(item, { kode, pesan });
    // Perubahan yang sudah tampil di layar tetapi tidak diterima server dibatalkan lewat tarik ulang penuh.
    if (item.jenis !== JENIS_ITEM.hasilBelajar) this.data.kursor = null;
  }

  async terapkanHasil(hasil: HasilItem[]): Promise<void> {
    for (const h of hasil) {
      const i = this.data.antrean.findIndex((e) => e.id === h.id);
      if (i < 0) continue;
      const [item] = this.data.antrean.splice(i, 1);
      // Topik lokal yang di server digabung ke topik lain: salinan lokal dibuang.
      if (item.jenis === JENIS_ITEM.tambahTopik && h.topikId && h.topikId !== item.id) {
        this.data.topik = this.data.topik.filter((t) => t.id !== item.id);
      }
      // `duplikat` berarti sudah pernah diproses; yang menentukan adalah hasilnya waktu itu.
      const status = h.status === 'duplikat' && h.asliStatus ? h.asliStatus : h.status;
      if (status === 'ditolak' && h.kode !== 'soal_sudah_dijawab') {
        this.tolak(item, h.kode ?? 'ditolak', h.pesan ?? '');
        continue;
      }
      this.lepas(item.id);
      if (status === 'ditolak') {
        const s = this.data.soal.find((e) => e.id === item.isi['soal_id']);
        if (s) s.status = 'dijawab';
      }
      // Jawaban kedua untuk soal yang sama tidak dipakai server, tetapi teksnya tetap terlihat di riwayat.
      this.data.terkirim.unshift({ item, status: status === 'ditolak' ? 'tidak_dipakai' : h.status, waktu: new Date().toISOString() });
      if (this.data.terkirim.length > BATAS_RIWAYAT_KIRIM) this.data.terkirim.length = BATAS_RIWAYAT_KIRIM;
    }
    await this.simpanSemua();
    this.beri();
  }

  async setKursor(kursor: string | null): Promise<void> {
    if (this.data.kursor === kursor) return;
    this.data.kursor = kursor;
    await this.simpanSemua();
  }

  /**
   * Peristiwa dari server. Perubahan lokal yang belum terkirim diterapkan lagi di atasnya. Pada tarikan penuh (`potret`)
   * server yang berwenang: yang tidak ada di potret dibuang di halaman terakhir.
   */
  async terapkanPeristiwa(peristiwa: Peristiwa[], potret?: { awal: boolean; akhir: boolean }): Promise<void> {
    if (peristiwa.length === 0 && !potret) return;
    const d = this.data;
    if (potret?.awal) {
      d.generasi++;
      d.potret_jalan = true;
    }
    const penuh = potret !== undefined && d.potret_jalan;
    const g = d.generasi;
    const iTopik = new Map(d.topik.map((e, i) => [e.id, i]));
    const iSoal = new Map(d.soal.map((e, i) => [e.id, i]));

    for (const p of peristiwa) {
      switch (p.jenis) {
        case 'topik': {
          const t = topikDariJson(p.data);
          if (!t) break;
          t.g = g;
          const i = iTopik.get(t.id);
          if (i !== undefined && !t.deskripsi) t.deskripsi = d.topik[i].deskripsi;
          if (i === undefined) iTopik.set(t.id, d.topik.push(t) - 1);
          else d.topik[i] = t;
          break;
        }
        case 'soal': {
          const s = soalDariJson(p.data);
          if (!s) break;
          s.g = g;
          const i = iSoal.get(s.id);
          if (i !== undefined) {
            const lama = d.soal[i];
            // Yang dijawab atau dilaporkan lokal tidak hidup lagi karena salinan lama, kecuali server memang menghidupkannya.
            if (!penuh && lama.status !== 'antre' && s.status === 'antre' && p.data['hidup_lagi'] !== true) s.status = lama.status;
            if (lama.terakhir_tampil) s.terakhir_tampil = lama.terakhir_tampil;
          }
          if (i === undefined) iSoal.set(s.id, d.soal.push(s) - 1);
          else d.soal[i] = s;
          break;
        }
        case 'inbox': {
          const x = inboxDariJson(p.data);
          if (!x) break;
          x.g = g;
          const i = d.inbox.findIndex((e) => e.id === x.id);
          if (i >= 0 && d.inbox[i].dibaca) x.dibaca = true;
          if (i >= 0 && d.inbox[i].paketDitambahkan) x.paketDitambahkan = true;
          if (i < 0) d.inbox.push(x);
          else d.inbox[i] = x;
          break;
        }
        case 'inbox_hapus':
          d.inbox = d.inbox.filter((e) => e.id !== p.data['id']);
          break;
        case 'hasil': {
          const h = hasilDariJson(p.data);
          if (!h) break;
          h.g = g;
          const i = d.hasil.findIndex((e) => e.id === h.id);
          if (i < 0) d.hasil.push(h);
          else d.hasil[i] = h;
          break;
        }
        case 'penghitung':
          d.penghitung = penghitungDariJson(p.data);
          break;
        case 'pengaturan':
          d.pengaturan = pengaturanDariJson(p.data);
          d.bidang_dihapus = bidangDihapusDariJson(p.data['bidang_dihapus']);
          d.bidang_isi = bidangIsiDariJson(p.data['bidang_isi']);
          break;
        default:
          break; // jenis baru dari server diabaikan
      }
    }
    if (potret?.akhir && d.potret_jalan) {
      d.topik = d.topik.filter((e) => e.g === g);
      d.soal = d.soal.filter((e) => e.g === g);
      d.inbox = d.inbox.filter((e) => e.g === g);
      d.hasil = d.hasil.filter((e) => e.g === g);
      d.potret_jalan = false;
    }
    this.ulangLokal();
    // Pesan berpaket yang belum ditambahkan tidak ikut dibuang saat Inbox penuh.
    if (d.inbox.length > BATAS_INBOX) {
      d.inbox.sort((a, b) => Date.parse(b.waktu) - Date.parse(a.waktu));
      let n = 0;
      d.inbox = d.inbox.filter((x) => (x.paket && !x.paketDitambahkan) || ++n <= BATAS_INBOX);
    }
    if (d.hasil.length > BATAS_HASIL) d.hasil = d.hasil.sort((a, b) => Date.parse(b.waktu) - Date.parse(a.waktu)).slice(0, BATAS_HASIL);
    await this.simpanSemua();
    this.beri();
  }

  // ── dalam ────────────────────────────────────────────────────────────────
  private antre(jenis: string, isi: Record<string, unknown>, id?: string, simpan = true): ItemAntrean {
    const item: ItemAntrean = { id: id ?? uuidV4(), jenis, dibuat: isoDenganOffset(this.sekarang()), isi };
    this.data.antrean.push(item);
    this.catat(item);
    if (simpan) {
      void this.simpanSemua().catch(() => undefined);
      this.beri();
    }
    return item;
  }

  /** Penyimpanan digabung: perubahan beruntun ditulis sekali sesudah penulisan berjalan. */
  simpanSemua(): Promise<void> {
    this.kotor = true;
    if (!this.menulis) {
      this.menulis = true;
      this.janji = Promise.resolve().then(() => this.tulisSampaiBersih());
    }
    return this.janji!;
  }

  private async tulisSampaiBersih(): Promise<void> {
    try {
      while (this.kotor) {
        this.kotor = false;
        const taruh = [...this.taruh.values()];
        const buang = [...this.buang];
        this.taruh.clear();
        this.buang.clear();
        try {
          // Antrean dulu: bila berhenti di tengah, kiriman tersimpan dan keadaannya dibentuk ulang saat dibuka.
          await this.penyimpanan.simpanAntrean(taruh, buang);
          await this.penyimpanan.simpan(this.data);
        } catch (e) {
          for (const c of taruh) if (!this.taruh.has(c.id) && !this.buang.has(c.id)) this.taruh.set(c.id, c);
          for (const i of buang) if (!this.taruh.has(i)) this.buang.add(i);
          if (!this.gagalSimpan) {
            this.gagalSimpan = true;
            this.beri();
          }
          throw e;
        }
        if (this.gagalSimpan) {
          this.gagalSimpan = false;
          this.beri();
        }
      }
    } finally {
      this.menulis = false;
    }
  }

  tunggu(): Promise<void> {
    return this.janji ?? Promise.resolve();
  }
}

// ── pembaca JSON dari server ────────────────────────────────────────────────
type Obj = Record<string, unknown>;
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

export function topikDariJson(j: Obj): Topik | null {
  if (typeof j['id'] !== 'string') return null;
  return {
    id: j['id'],
    judul: str(j['judul']),
    bidang: Array.isArray(j['bidang']) ? j['bidang'].filter((x): x is string => typeof x === 'string') : [],
    status: str(j['status'], 'antre'),
    dibuat: str(j['dibuat']),
    kunci_acak: typeof j['kunci_acak'] === 'number' ? j['kunci_acak'] : 0.5,
    deskripsi: str(j['deskripsi']),
    ...(typeof j['dihapus'] === 'string' ? { dihapus: j['dihapus'], hapus_sebab: str(j['hapus_sebab']) || null, hapus_alasan: str(j['hapus_alasan']) || null } : {}),
  };
}

/** Topik di Arsip: statusnya sama dengan yang dari server, supaya tarikan berikutnya tidak mengubah tampilannya. */
function keArsip(t: Topik, waktu: string, sebab: unknown, alasan: unknown): void {
  Object.assign(t, { status: 'ditahan', dihapus: waktu, hapus_sebab: str(sebab) || null, hapus_alasan: str(alasan) || null });
}

export function soalDariJson(j: Obj): Soal | null {
  if (typeof j['id'] !== 'string') return null;
  return {
    id: j['id'],
    jenis_assessment: str(j['jenis_assessment']),
    ...(typeof j['jenis_nama'] === 'string' ? { jenis_nama: j['jenis_nama'] } : {}),
    pertanyaan: str(j['pertanyaan']),
    dibuat: str(j['dibuat']),
    urutan: typeof j['urutan'] === 'number' ? j['urutan'] : 0,
    status: str(j['status'], 'antre'),
    tipe: str(j['tipe'], 'essay'),
    bidang: typeof j['bidang'] === 'string' ? j['bidang'] : null,
    ...(typeof j['pilihan'] === 'object' && j['pilihan'] !== null
      ? { pilihan: Object.fromEntries(Object.entries(j['pilihan'] as Obj).map(([k, v]) => [k, String(v ?? '')])) }
      : {}),
    ...(typeof j['kunci'] === 'string' ? { kunci: j['kunci'] } : {}),
    ...(typeof j['kelompok'] === 'string' ? { kelompok: j['kelompok'] } : {}),
    ...(j['ulangan'] === true ? { ulangan: true } : {}),
  };
}

export function inboxDariJson(j: Obj): ItemInbox | null {
  if (typeof j['id'] !== 'string') return null;
  const x: ItemInbox = {
    id: j['id'],
    waktu: str(j['waktu']),
    judul: str(j['judul']),
    isi: str(j['isi']),
    dibaca: j['dibaca'] === true,
  };
  const p = j['paket'];
  if (typeof p === 'object' && p !== null) {
    const o = p as Obj;
    if (typeof o['id'] === 'string') {
      x.paket = { id: o['id'], jenis: str(o['jenis']), jumlah: typeof o['jumlah'] === 'number' ? o['jumlah'] : 0 };
    }
  }
  return x;
}

export function hasilDariJson(j: Obj): HasilAi | null {
  if (typeof j['id'] !== 'string' || typeof j['ref'] !== 'string') return null;
  return { id: j['id'], jenis: str(j['jenis']), ref: j['ref'], judul: str(j['judul']), isi: str(j['isi']), waktu: str(j['waktu']), status: str(j['status'], 'baru') };
}

export function penghitungDariJson(j: Obj): Penghitung {
  const per: Record<string, number> = {};
  const m = j['completed_topics_by_field'];
  if (typeof m === 'object' && m !== null) {
    for (const [k, v] of Object.entries(m as Obj)) if (typeof v === 'number') per[k] = v;
  }
  return {
    completed_topics_total: typeof j['completed_topics_total'] === 'number' ? j['completed_topics_total'] : 0,
    completed_topics_by_field: per,
  };
}

const rapikanBidang = (s: string) => normalisasiTeks(s).trim().replace(/\s+/gu, ' ');
function alasanBidangTakSah(n: string): string | null {
  if (n === '') return 'bidang_kosong';
  if (panjangTeks(n) > BATAS.bidang) return 'fokus_bidang_terlalu_panjang';
  return adaKarakterKontrol(n) ? 'permintaan_salah' : null;
}

export function bidangDihapusDariJson(v: unknown): BidangDihapus[] {
  if (!Array.isArray(v)) return [];
  return (v as Obj[])
    .filter((x) => typeof x === 'object' && x !== null && typeof x['nama'] === 'string')
    .map((x) => ({ nama: String(x['nama']), topik: typeof x['topik'] === 'number' ? x['topik'] : 0, waktu: typeof x['waktu'] === 'string' ? x['waktu'] : '' }));
}

export function bidangIsiDariJson(v: unknown): BidangIsi[] {
  if (!Array.isArray(v)) return [];
  return (v as Obj[])
    .filter((x) => typeof x === 'object' && x !== null && typeof x['nama'] === 'string')
    .map((x) => ({ nama: String(x['nama']), teks: typeof x['teks'] === 'string' ? x['teks'] : '' }));
}

export function pengaturanDariJson(j: Obj): Pengaturan {
  return {
    jumlah_tampil: typeof j['jumlah_tampil'] === 'number' ? j['jumlah_tampil'] : 5,
    mode_fokus: j['mode_fokus'] === true,
    fokus_bidang: Array.isArray(j['fokus_bidang']) ? j['fokus_bidang'].filter((x): x is string => typeof x === 'string') : [],
    izin_rangkuman: j['izin_rangkuman'] === true,
    izin_developer: j['izin_developer'] === true,
  };
}
