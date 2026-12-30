import { useEffect, useRef, useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { ambilBacaan, bisaDibaca, cariBacaan, GOLONGAN_BACAAN, golonganBacaan, hapusBacaan, kirimBacaan, pasangBerkas, persenBaca, saringBacaan, SARING_BACAAN, siapkanBacaan, ubahBacaan, URUT_BACAAN, urutkanBacaan, type Berkas, type DaftarBacaan, type SaringBacaan, type UrutBacaan } from '../../inti/bacaan';
import { useLayanan } from '../../inti/konteks';
import { pesanKode } from '../pesan';
import { Dialog } from './dialog';
import { Ikon } from './ikon';
import { Pembaca } from './pembaca';

const angka = (n: number) => n.toLocaleString('id-ID');
const ukuran = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`);
const NAMA_SARING: Record<SaringBacaan, string> = { semua: 'Semua', sedang: 'Sedang dibaca', diperiksa: 'Sedang diperiksa', belum: 'Belum dibaca', terbaca: 'Terbaca', arsip: 'Arsip' };
const NAMA_URUT: Record<UrutBacaan, string> = { persen: 'Persen terbaca', terbaru: 'Terbaru', nama: 'Nama', pendek: 'Paling tipis' };
const KOSONG: Record<SaringBacaan, string> = { semua: 'Semua berkas ada di Arsip.', sedang: 'Tidak ada yang sedang dibaca.', diperiksa: 'Tidak ada yang sedang diperiksa.', belum: 'Tidak ada yang belum dibaca.', terbaca: 'Belum ada yang terbaca.', arsip: 'Arsip kosong.' };
const TERIMA = '.pdf,.docx,.doc,.odt,.rtf,.pptx,.ppt,.ppsx,.odp,.xlsx,.xls,.ods,.csv,.txt,.md,.jpg,.jpeg,.png,.webp';
const JEDA = 5000;
const JEDA_BANYAK = 60_000;
/** Baris kiriman yang tampil; selebihnya cukup jumlahnya, karena sekali memilih bisa ribuan berkas. */
const KIRIM_TAMPIL = 5;
const PENUH = ['tempat_penuh', 'server_penuh'];
const SEKALI = 50;

interface Kiriman {
  no: number;
  berkas: File;
  bagian: number;
  galat: string | null;
}
const alasan = (e: unknown): string => {
  if (!(e instanceof GalatApi)) return 'Berkas ini tidak bisa dibaca dari perangkatmu.';
  if (e.kode === 'sudah_ada' && typeof e.rinci['nama'] === 'string') return `Sudah ada${e.rinci['arsip'] === true ? ' di Arsip' : ''}: ${e.rinci['nama']}`;
  return e.tidakTerhubung ? pesanKode(e.kode) : e.message;
};
function keadaan(b: Berkas): { teks: string; kelas: string } | null {
  if (b.keadaan === 'ubah') return { teks: 'Menunggu diubah ke PDF', kelas: 'bacaan-proses' };
  if (b.keadaan === 'lihat' || b.keadaan === 'periksa') return { teks: 'Sedang diperiksa', kelas: 'bacaan-proses' };
  if (b.sebab === 'sandi') return { teks: 'Terkunci kata sandi', kelas: 'galat' };
  if (b.sebab === 'rusak') return { teks: 'Tidak bisa dibuka', kelas: 'galat' };
  if (b.keadaan === 'gagal') return { teks: 'Judulnya tidak terbaca', kelas: 'bacaan-ingat' };
  return null;
}

/** Tempat membaca: berkas ditambahkan, dinamai dari isinya oleh AI, dibaca, lalu ditandai, diarsipkan, atau dihapus. */
export function Bacaan({ aktif, awal = null }: { aktif: boolean; awal?: { cari: string } | null }) {
  const { gudang, api } = useLayanan();
  const token = gudang.tokenAktif;
  const [d, setD] = useState<DaftarBacaan | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [saring, setSaring] = useState<SaringBacaan>('semua');
  const [urut, setUrut] = useState<UrutBacaan>('persen');
  const [tampil, setTampil] = useState(SEKALI);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!awal) return;
    setQ(awal.cari);
    setSaring('semua');
  }, [awal]);
  const [kiriman, setKiriman] = useState<Kiriman[]>([]);
  const [dihapus, setDihapus] = useState<Berkas | null>(null);
  const [dibuka, setDibuka] = useState<Berkas | null>(null);
  const pilih = useRef<HTMLInputElement>(null);
  const nomor = useRef(0);
  const mengirim = useRef(false);
  const antre = useRef<Kiriman[]>([]);
  const menyiapkan = useRef(false);
  const gagalSiap = useRef(new Map<string, number>());

  const muat = async () => {
    if (!token) return;
    try {
      setD(await ambilBacaan(api, token));
      setGalat(null);
    } catch (e) {
      setGalat(alasan(e));
    }
  };
  const lakukan = async (kerja: (t: string) => Promise<unknown>) => {
    if (!token) return;
    try {
      await kerja(token);
    } catch (e) {
      setGalat(alasan(e));
      return;
    }
    await muat();
  };

  useEffect(() => {
    if (aktif) void muat();
  }, [aktif, token]);
  // Selama ada yang menunggu, daftarnya dilihat lagi tiap beberapa detik.
  useEffect(() => {
    if (!aktif || !d || d.menunggu === 0) return;
    const t = setTimeout(() => void muat(), d.menunggu > 20 ? JEDA_BANYAK : JEDA);
    return () => clearTimeout(t);
  }, [aktif, d]);
  // Halaman awal berkas yang baru masuk disiapkan di sini, satu per satu; server tidak menggambar PDF.
  useEffect(() => {
    const b = d?.berkas.find((x) => x.keadaan === 'lihat' && (gagalSiap.current.get(x.id) ?? 0) < 3);
    if (!b || !token || menyiapkan.current) return;
    menyiapkan.current = true;
    siapkanBacaan(api, token, b.id)
      .catch(() => {
        gagalSiap.current.set(b.id, (gagalSiap.current.get(b.id) ?? 0) + 1);
        return null;
      })
      .then((jadi) => {
        menyiapkan.current = false;
        taruh(jadi);
      });
  }, [d, token]);

  const taruh = (b: Berkas | null) => {
    if (b) setD((x) => (x ? pasangBerkas(x, b) : x));
    else void muat();
  };
  const ganti = (no: number, isi: Partial<Kiriman> | null) => setKiriman((k) => (isi === null ? k.filter((x) => x.no !== no) : k.map((x) => (x.no === no ? { ...x, ...isi } : x))));
  const tambah = async (daftar: File[]) => {
    const baru = daftar.map((berkas) => ({ no: ++nomor.current, berkas, bagian: 0, galat: null }));
    antre.current.push(...baru);
    setKiriman((k) => [...k, ...baru]);
    if (mengirim.current || !token) return;
    mengirim.current = true;
    for (let k = antre.current.shift(); k; k = antre.current.shift()) {
      const { no, berkas } = k;
      try {
        const jadi = await kirimBacaan(api, token, berkas, (bagian) => ganti(no, { bagian }));
        ganti(no, null);
        taruh(jadi);
      } catch (e) {
        const penuh = e instanceof GalatApi && PENUH.includes(e.kode);
        const sisa = new Set(penuh ? antre.current.splice(0).map((x) => x.no) : []); // sisanya pasti ditolak juga
        setKiriman((x) => x.filter((y) => !sisa.has(y.no)).map((y) => (y.no === no ? { ...y, galat: sisa.size > 0 ? `${alasan(e)} ${angka(sisa.size)} berkas lain tidak dikirim.` : alasan(e) } : y)));
      }
    }
    mengirim.current = false;
  };

  const semua = d?.berkas ?? [];
  const dikirim = kiriman.filter((k) => k.galat === null);
  const ditolak = kiriman.filter((k) => k.galat !== null);
  const jumlah = (s: SaringBacaan) => saringBacaan(semua, s).length;
  // Mencari dari "Semua" juga menemukan yang diarsipkan.
  const cocok = urutkanBacaan(cariBacaan(q.trim() && saring === 'semua' ? semua : saringBacaan(semua, saring), q), urut);
  const terlihat = cocok.slice(0, tampil);
  const bagian = saring === 'semua' && urut === 'persen' && !q.trim() ? GOLONGAN_BACAAN.map((g) => ({ g, isi: terlihat.filter((b) => golonganBacaan(b) === g) })).filter((x) => x.isi.length > 0) : [{ g: null, isi: terlihat }];
  const buka = (b: Berkas) => (b.hal < 1 ? 'Baca' : b.dibaca && (b.hal === 1 || (b.halaman && b.hal >= b.halaman)) ? 'Baca lagi' : `Lanjut hal. ${angka(b.hal)}`);
  return (
    <div>
      {galat && <p class="galat" role="alert">{galat}</p>}
      <section class="kartu" aria-labelledby="bacaan-daftar">
        <div class="kotak-kepala">
          <div class="bacaan-judul">
            <p class="subjudul" id="bacaan-daftar">Bacaan</p>
            {d && <p class="redup" role="status">{`${angka(jumlah('semua'))} berkas`}</p>}
          </div>
          <div class="bacaan-alat">
            <select
              aria-label="Filter"
              value={saring}
              onChange={(e) => {
                setSaring((e.target as HTMLSelectElement).value as SaringBacaan);
                setTampil(SEKALI);
              }}
            >
              {SARING_BACAAN.map((s) => <option key={s} value={s}>{`${NAMA_SARING[s]} (${angka(jumlah(s))})`}</option>)}
            </select>
            <select
              aria-label="Urutan"
              value={urut}
              onChange={(e) => {
                setUrut((e.target as HTMLSelectElement).value as UrutBacaan);
                setTampil(SEKALI);
              }}
            >
              {URUT_BACAAN.map((u) => <option key={u} value={u}>{NAMA_URUT[u]}</option>)}
            </select>
            <button type="button" class="utama" onClick={() => pilih.current?.click()}>Tambah berkas</button>
            <input
              ref={pilih}
              type="file"
              multiple
              hidden
              accept={TERIMA}
              onChange={(e) => {
                const i = e.target as HTMLInputElement;
                const f = [...(i.files ?? [])];
                i.value = '';
                if (f.length > 0) void tambah(f);
              }}
            />
          </div>
        </div>
        {semua.length > 0 && (
          <input
            type="search"
            class="bacaan-cari"
            aria-label="Cari berkas"
            placeholder="Cari judul atau penulis"
            value={q}
            onInput={(e) => {
              setQ((e.target as HTMLInputElement).value);
              setTampil(SEKALI);
            }}
          />
        )}
        {kiriman.length > 0 && (
          <ul class="daftar-topik bacaan-kirim">
            {[...dikirim.slice(0, KIRIM_TAMPIL), ...ditolak.slice(0, KIRIM_TAMPIL)].map((k) => (
              <li class="bidang-baris" key={k.no}>
                <div class="bidang-nama">
                  <p>{k.berkas.name}</p>
                  {k.galat === null ? <p class="bacaan-proses">{`Mengirim ${Math.floor(k.bagian * 100)}%`}</p> : <p class="galat" role="alert">{k.galat}</p>}
                </div>
                {k.galat !== null && <button type="button" class="tombol-ikon tombol-edit" aria-label={`Tutup pesan ${k.berkas.name}`} title="Tutup" onClick={() => ganti(k.no, null)}><Ikon nama="tutup" /></button>}
              </li>
            ))}
            {dikirim.length > KIRIM_TAMPIL && <li class="redup">{`${angka(dikirim.length - KIRIM_TAMPIL)} berkas lagi menunggu dikirim`}</li>}
            {ditolak.length > KIRIM_TAMPIL && (
              <li class="bidang-baris">
                <p class="redup">{`${angka(ditolak.length - KIRIM_TAMPIL)} berkas lain tidak dikirim`}</p>
                <button type="button" onClick={() => setKiriman(dikirim)}>Tutup semua</button>
              </li>
            )}
          </ul>
        )}
        {d === null ? (
          <p class="kosong">{galat ? 'Belum bisa dimuat.' : 'Memuat'}</p>
        ) : cocok.length === 0 ? (
          <p class="kosong">{semua.length === 0 ? 'Belum ada berkas.' : q.trim() ? 'Tidak ada yang cocok.' : KOSONG[saring]}</p>
        ) : (
          <ul class="daftar-topik">
            {bagian.flatMap(({ g, isi }) => [
              ...(g ? [<li class="bacaan-golongan" key={g}>{`${NAMA_SARING[g]} (${angka(jumlah(g))})`}</li>] : []),
              ...isi.map((b) => {
                const k = keadaan(b);
                return (
                  <li class="bacaan-baris" key={b.id}>
                    <div class="bidang-nama">
                      {bisaDibaca(b) ? <button type="button" class="tautan bacaan-buka" onClick={() => setDibuka(b)}>{b.nama}</button> : <p class="subjudul">{b.nama}</p>}
                      <p class="redup">{[b.jenis.toUpperCase(), ukuran(b.ukuran), ...(!b.dibaca && b.hal > 0 ? [`${b.halaman ? `${angka(b.hal)}/${angka(b.halaman)} · ` : ''}${persenBaca(b)}%`] : [])].join(' · ')}</p>
                      {k && <p class={k.kelas}>{k.teks}</p>}
                      {b.kembar && <p class="bacaan-ingat">{`Sepertinya sama dengan: ${b.kembar}`}</p>}
                    </div>
                    <div class="bidang-aksi">
                      {bisaDibaca(b) && <button type="button" class="chip-pilih bacaan-lanjut" aria-label={`${buka(b)}: ${b.nama}`} onClick={() => setDibuka(b)}>{buka(b)}</button>}
                      <button type="button" class={b.dibaca ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={b.dibaca !== null} aria-label={`Terbaca: ${b.nama}`} onClick={() => void lakukan((t) => ubahBacaan(api, t, b.id, { dibaca: !b.dibaca }))}>Terbaca</button>
                      <button type="button" class={b.arsip ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={b.arsip} aria-label={`Arsip: ${b.nama}`} onClick={() => void lakukan((t) => ubahBacaan(api, t, b.id, { arsip: !b.arsip }))}>Arsip</button>
                      <button type="button" class="tombol-ikon tombol-sampah" aria-label={`Hapus ${b.nama}`} title="Hapus" onClick={() => setDihapus(b)}><Ikon nama="sampah" /></button>
                    </div>
                  </li>
                );
              }),
            ])}
          </ul>
        )}
      </section>
      {cocok.length > tampil && <button type="button" class="penuh" onClick={() => setTampil(tampil + SEKALI)}>Tampilkan {SEKALI} lagi</button>}
      {dihapus && (
        <Dialog judul="Hapus berkas ini?" onTutup={() => setDihapus(null)}>
          <div class="lapor-form">
            <p class="lapor-judul">{dihapus.nama}</p>
            <p class="redup">Berkasnya hilang dari server dan tidak bisa dipulihkan.</p>
            <div class="baris dialog-aksi">
              <button type="button" onClick={() => setDihapus(null)}>Batal</button>
              <button
                type="button"
                class="bahaya"
                onClick={() => {
                  const { id } = dihapus;
                  setDihapus(null);
                  void lakukan((t) => hapusBacaan(api, t, id));
                }}
              >
                Hapus
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {dibuka && token && (
        <Pembaca
          berkas={dibuka}
          token={token}
          onSimpan={(isi) => void ubahBacaan(api, token, dibuka.id, isi).catch(() => undefined)}
          onTutup={(isi) => {
            const { id } = dibuka;
            setDibuka(null);
            void lakukan((t) => (isi ? ubahBacaan(api, t, id, isi) : Promise.resolve())); // disimpan dulu, baru daftarnya dimuat lagi
          }}
        />
      )}
    </div>
  );
}
