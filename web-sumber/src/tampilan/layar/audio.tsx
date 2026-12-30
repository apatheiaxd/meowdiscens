import { useEffect, useRef, useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { ambilAudio, golonganAudio, hapusAudio, jam, kirimAudio, mintaUnduh, namaiAudio, SARING_AUDIO, susunAudio, type DaftarAudio, type GolonganAudio, type Rekaman, type SaringAudio } from '../../inti/audio';
import { useLayanan } from '../../inti/konteks';
import { GESER, type Pemutar } from '../../inti/pemutar';
import { pesanKode } from '../pesan';
import { Dialog } from './dialog';
import { Ikon } from './ikon';

const angka = (n: number) => n.toLocaleString('id-ID');
const ukuran = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`);
const NAMA_SARING: Record<SaringAudio, string> = { semua: 'Semua', sedang: 'Sedang didengar', proses: 'Unduhan', belum: 'Belum didengar', selesai: 'Selesai' };
const TERIMA = 'audio/*,video/mp4,.mp3,.m4a,.m4b,.aac,.ogg,.oga,.opus,.wav,.flac,.weba,.webm,.mp4';
const JEDA = 5000;
const SEKALI = 50;
const SEBAB: Record<string, string> = {
  minta_masuk: 'Situsnya menolak karena meminta login. Unduh di perangkatmu, lalu tambahkan berkasnya.',
  tidak_didukung: 'Situs ini belum bisa diunduh.',
  tidak_ada: 'Isinya sudah tidak ada di situs itu.',
  dibatasi_negara: 'Situsnya tidak melayani negara server ini.',
  tanpa_suara: 'Tidak ada suara di tautan ini.',
  bukan_audio: 'Tidak ada suara di tautan ini.',
  siaran: 'Siaran langsung tidak bisa diunduh.',
  panjang: 'Lebih dari 5 jam.',
  besar: 'Lebih dari 200 MB.',
  penuh: 'Tempat audiomu penuh.',
  sudah_ada: 'Audio yang sama sudah ada.',
  lama: 'Terlalu lama. Coba lagi.',
};
const alasan = (e: unknown): string => {
  if (!(e instanceof GalatApi)) return 'Berkas ini tidak bisa dibaca dari perangkatmu.';
  if (e.kode === 'sudah_ada' && typeof e.rinci['nama'] === 'string') return `Sudah ada: ${e.rinci['nama']}`;
  return e.tidakTerhubung ? pesanKode(e.kode) : e.message;
};
interface Kiriman {
  no: number;
  berkas: File;
  bagian: number;
  galat: string | null;
}

/** Tempat mendengar: dari berkas sendiri atau dari tautan, dilanjutkan dari letak terakhir. */
export function HalamanAudio({ aktif, pemutar, awal = null }: { aktif: boolean; pemutar: Pemutar; awal?: { cari: string } | null }) {
  const { gudang, api } = useLayanan();
  const token = gudang.tokenAktif;
  const [d, setD] = useState<DaftarAudio | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [saring, setSaring] = useState<SaringAudio>('semua');
  const [q, setQ] = useState('');
  const [tautan, setTautan] = useState('');
  const [tampil, setTampil] = useState(SEKALI);
  const [kiriman, setKiriman] = useState<Kiriman[]>([]);
  const [dihapus, setDihapus] = useState<Rekaman | null>(null);
  const [dinamai, setDinamai] = useState<{ a: Rekaman; judul: string } | null>(null);
  const [, gambar] = useState(0);
  const pilih = useRef<HTMLInputElement>(null);
  const nomor = useRef(0);
  const antre = useRef<Kiriman[]>([]);
  const mengirim = useRef(false);
  const p = pemutar.keadaan;

  const taruh = (a: Rekaman | null) => a && setD((x) => (x ? { ...x, audio: x.audio.some((y) => y.id === a.id) ? x.audio.map((y) => (y.id === a.id ? a : y)) : [a, ...x.audio] } : x));
  const muat = async () => {
    if (!token) return;
    try {
      setD(await ambilAudio(api, token));
      setGalat(null);
    } catch (e) {
      setGalat(alasan(e));
    }
  };
  const lakukan = async (kerja: (t: string) => Promise<unknown>): Promise<boolean> => {
    if (!token) return false;
    try {
      await kerja(token);
    } catch (e) {
      setGalat(alasan(e));
      return false;
    }
    await muat();
    return true;
  };

  useEffect(() => {
    if (!awal) return;
    setQ(awal.cari);
    setSaring('semua');
  }, [awal]);
  useEffect(() => pemutar.langganan(() => gambar((n) => n + 1)), [pemutar]);
  useEffect(() => {
    pemutar.tersimpan = taruh;
  }, [pemutar]);
  useEffect(() => {
    if (aktif) void muat();
  }, [aktif, token]);
  // Selama ada yang diunduh, daftarnya dilihat lagi tiap beberapa detik.
  useEffect(() => {
    if (!aktif || !d?.audio.some((a) => a.keadaan === 'unduh')) return;
    const t = setTimeout(() => void muat(), JEDA);
    return () => clearTimeout(t);
  }, [aktif, d]);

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
        taruh(await kirimAudio(api, token, berkas, (bagian) => ganti(no, { bagian })));
        ganti(no, null);
      } catch (e) {
        ganti(no, { galat: alasan(e) });
      }
    }
    mengirim.current = false;
  };

  const semua = d?.audio ?? [];
  const cocok = susunAudio(semua, saring, q);
  const terlihat = cocok.slice(0, tampil);
  const jumlah = (s: SaringAudio) => (s === 'semua' ? semua.length : semua.filter((a) => golonganAudio(a) === s).length);
  const berkelompok = saring === 'semua' && !q.trim();
  let lalu: GolonganAudio | null = null;
  return (
    <div>
      {galat && <p class="galat" role="alert">{galat}</p>}
      {p.audio && (
        <section
          class="kartu audio-putar"
          aria-label="Pemutar"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === ' ') void pemutar.gantian();
            else if (e.key === 'ArrowLeft') pemutar.geser(-GESER);
            else if (e.key === 'ArrowRight') pemutar.geser(GESER);
            else return;
            e.preventDefault();
          }}
        >
          <div class="audio-kini">
            <div class="bidang-nama">
              <p class="subjudul">{p.audio.judul}</p>
              {p.galat ? <p class="galat" role="alert">Belum bisa diputar.</p> : (p.audio.pembuat || p.audio.asal) && <p class="redup">{p.audio.pembuat ?? p.audio.asal}</p>}
            </div>
            <button type="button" class="tombol-ikon tombol-edit" aria-label="Tutup pemutar" title="Tutup" onClick={() => pemutar.tutup()}><Ikon nama="tutup" /></button>
          </div>
          <input type="range" aria-label="Letak" aria-valuetext={`${jam(p.letak)} dari ${jam(p.detik)}`} min={0} max={Math.max(1, Math.floor(p.detik))} step={1} value={Math.floor(p.letak)} onInput={(e) => pemutar.ke(Number((e.target as HTMLInputElement).value))} />
          <div class="audio-kendali">
            <p class="redup">{`${jam(p.letak)} / ${jam(p.detik)}`}</p>
            <div>
              <button type="button" aria-label={`Mundur ${GESER} detik`} onClick={() => pemutar.geser(-GESER)}>{`-${GESER}`}</button>
              <button type="button" class="utama tombol-ikon" aria-label={p.main ? 'Jeda' : 'Putar'} title={p.main ? 'Jeda' : 'Putar'} onClick={() => (p.galat && token && p.audio ? void pemutar.putar(token, { ...p.audio, letak: p.letak }) : void pemutar.gantian())}><Ikon nama={p.main ? 'jeda' : 'main'} /></button>
              <button type="button" aria-label={`Maju ${GESER} detik`} onClick={() => pemutar.geser(GESER)}>{`+${GESER}`}</button>
            </div>
            <button type="button" aria-label={`Kecepatan ${p.laju.toLocaleString('id-ID')} kali`} onClick={() => pemutar.gantiLaju()}>{`${p.laju.toLocaleString('id-ID')}x`}</button>
          </div>
        </section>
      )}
      <section class="kartu" aria-labelledby="audio-daftar">
        <div class="kotak-kepala">
          <div class="bacaan-judul">
            <p class="subjudul" id="audio-daftar">Audio</p>
            {d && <p class="redup" role="status">{`${angka(semua.length)} audio${d.terpakai > 0 ? `, ${ukuran(d.terpakai)}` : ''}`}</p>}
          </div>
          <div class="bacaan-alat">
            <select aria-label="Filter" value={saring} onChange={(e) => { setSaring((e.target as HTMLSelectElement).value as SaringAudio); setTampil(SEKALI); }}>
              {SARING_AUDIO.map((s) => <option key={s} value={s}>{`${NAMA_SARING[s]} (${angka(jumlah(s))})`}</option>)}
            </select>
            <button type="button" onClick={() => pilih.current?.click()}>Tambah berkas</button>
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
        <form
          class="audio-tautan"
          onSubmit={(e) => {
            e.preventDefault();
            const t = tautan.trim();
            if (t) void lakukan((k) => mintaUnduh(api, k, t)).then((jadi) => jadi && setTautan(''));
          }}
        >
          <input inputMode="url" aria-label="Tautan" placeholder="Tempel tautan" value={tautan} onInput={(e) => setTautan((e.target as HTMLInputElement).value)} />
          <button type="submit" class="utama" disabled={tautan.trim() === ''}>Unduh</button>
        </form>
        {semua.length > 0 && <input type="search" class="bacaan-cari" aria-label="Cari audio" placeholder="Cari judul" value={q} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setTampil(SEKALI); }} />}
        {kiriman.length > 0 && (
          <ul class="daftar-topik bacaan-kirim">
            {kiriman.map((k) => (
              <li class="bidang-baris" key={k.no}>
                <div class="bidang-nama">
                  <p>{k.berkas.name}</p>
                  {k.galat === null ? <p class="bacaan-proses">{`Mengirim ${Math.floor(k.bagian * 100)}%`}</p> : <p class="galat" role="alert">{k.galat}</p>}
                </div>
                {k.galat !== null && <button type="button" class="tombol-ikon tombol-edit" aria-label={`Tutup pesan ${k.berkas.name}`} title="Tutup" onClick={() => ganti(k.no, null)}><Ikon nama="tutup" /></button>}
              </li>
            ))}
          </ul>
        )}
        {d === null ? (
          <p class="kosong">{galat ? 'Belum bisa dimuat.' : 'Memuat'}</p>
        ) : cocok.length === 0 ? (
          <p class="kosong">{semua.length === 0 ? 'Belum ada audio.' : 'Tidak ada yang cocok.'}</p>
        ) : (
          <ul class="daftar-topik">
            {terlihat.flatMap((a) => {
              const g = golonganAudio(a);
              const kepala = berkelompok && g !== lalu ? [<li class="bacaan-golongan" key={g}>{`${NAMA_SARING[g]} (${angka(jumlah(g))})`}</li>] : [];
              lalu = g;
              const ini = p.audio?.id === a.id;
              const main = ini && p.main;
              const letak = ini ? p.letak : a.letak;
              return [
                ...kepala,
                <li class={ini ? 'bacaan-baris audio-ini' : 'bacaan-baris'} key={a.id}>
                  <div class="bidang-nama">
                    {a.keadaan === 'siap' ? <button type="button" class="tautan bacaan-buka" onClick={() => token && void pemutar.putar(token, a)}>{a.judul}</button> : <p class="subjudul">{a.tautan?.replace(/^https?:\/\/(www\.)?/, '') ?? a.judul}</p>}
                    {a.keadaan === 'siap' && <p class="redup">{[a.pembuat, a.asal, a.detik ? (letak > 0 ? `${jam(letak)} / ${jam(a.detik)}` : jam(a.detik)) : null, ukuran(a.ukuran)].filter(Boolean).join(' · ')}</p>}
                    {a.keadaan === 'unduh' && <p class="bacaan-proses">Sedang diunduh</p>}
                    {a.keadaan === 'gagal' && <p class="galat">{(a.sebab && SEBAB[a.sebab]) ?? 'Gagal diunduh.'}</p>}
                  </div>
                  <div class="bidang-aksi">
                    {a.keadaan === 'siap' && <button type="button" class={main ? 'chip-pilih aktif' : 'chip-pilih'} aria-label={`${main ? 'Jeda' : 'Putar'}: ${a.judul}`} onClick={() => token && void pemutar.putar(token, a)}>{main ? 'Jeda' : a.letak > 0 ? 'Lanjut' : 'Putar'}</button>}
                    {a.keadaan === 'gagal' && a.tautan && a.sebab !== 'sudah_ada' && <button type="button" class="chip-pilih" onClick={() => void lakukan((t) => mintaUnduh(api, t, a.tautan!))}>Coba lagi</button>}
                    {a.keadaan === 'siap' && <button type="button" class="tombol-ikon tombol-edit" aria-label={`Ubah nama ${a.judul}`} title="Ubah nama" onClick={() => setDinamai({ a, judul: a.judul })}><Ikon nama="edit" /></button>}
                    <button type="button" class="tombol-ikon tombol-sampah" aria-label={`Hapus ${a.judul}`} title="Hapus" onClick={() => setDihapus(a)}><Ikon nama="sampah" /></button>
                  </div>
                </li>,
              ];
            })}
          </ul>
        )}
      </section>
      {cocok.length > tampil && <button type="button" class="penuh" onClick={() => setTampil(tampil + SEKALI)}>Tampilkan {SEKALI} lagi</button>}
      {dinamai && (
        <Dialog judul="Ubah nama" onTutup={() => setDinamai(null)}>
          <form
            class="lapor-form"
            onSubmit={(e) => {
              e.preventDefault();
              const { a, judul } = dinamai;
              setDinamai(null);
              if (judul.trim()) void lakukan((t) => namaiAudio(api, t, a.id, judul.trim()));
            }}
          >
            <input aria-label="Nama" maxLength={200} value={dinamai.judul} onInput={(e) => setDinamai({ ...dinamai, judul: (e.target as HTMLInputElement).value })} />
            <div class="baris dialog-aksi">
              <button type="button" onClick={() => setDinamai(null)}>Batal</button>
              <button type="submit" class="utama" disabled={dinamai.judul.trim() === ''}>Simpan</button>
            </div>
          </form>
        </Dialog>
      )}
      {dihapus && (
        <Dialog judul="Hapus audio ini?" onTutup={() => setDihapus(null)}>
          <div class="lapor-form">
            <p class="lapor-judul">{dihapus.judul}</p>
            <p class="redup">Berkasnya hilang dari server dan tidak bisa dipulihkan.</p>
            <div class="baris dialog-aksi">
              <button type="button" onClick={() => setDihapus(null)}>Batal</button>
              <button
                type="button"
                class="bahaya"
                onClick={() => {
                  const { id } = dihapus;
                  setDihapus(null);
                  if (p.audio?.id === id) pemutar.tutup();
                  void lakukan((t) => hapusAudio(api, t, id));
                }}
              >
                Hapus
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
