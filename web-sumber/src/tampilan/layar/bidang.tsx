import { useEffect, useState } from 'preact/hooks';
import { GalatApi, type EntriRaw } from '../../inti/api';
import { BATAS, kunciBidang, panjangTeks } from '../../inti/aturan';
import { daftarBidang, type BarisBidang } from '../../inti/bidang';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { muatRaw } from '../../inti/riwayat';
import { pesanKode, waktuSingkat } from '../pesan';
import { Dialog } from './dialog';
import { Ikon } from './ikon';

const angka = (n: number) => n.toLocaleString('id-ID');
const SEKALI = 50;

/** Semua bidang di satu tempat: tambah, beri deskripsi, ganti nama, hapus, pulihkan, dan pilih yang difokuskan (#140). */
export function Bidang() {
  useLangganan();
  const { gudang } = useLayanan();
  const d = gudang.data;
  const [ketik, setKetik] = useState('');
  const [tampil, setTampil] = useState(SEKALI);
  const [galat, setGalat] = useState<string | null>(null);
  const [diubah, setDiubah] = useState<{ nama: string; b: BarisBidang | null } | null>(null);
  const [dihapus, setDihapus] = useState<BarisBidang | null>(null);
  const semua = daftarBidang(d);
  const q = kunciBidang(ketik);
  const cocok = q === '' ? semua : semua.filter((b) => b.kunci.includes(q));
  const ada = semua.some((b) => b.kunci === q);
  const fokus = d.pengaturan.fokus_bidang.length;
  const lapor = (r: string | null) => setGalat(r === null ? null : pesanKode(r));

  return (
    <div>
      <form
        class="bidang-tambah"
        onSubmit={(e) => {
          e.preventDefault();
          if (q === '' || ada) return;
          setDiubah({ nama: ketik.trim(), b: null });
        }}
      >
        <input
          type="search"
          class="cari"
          aria-label="Cari atau tambah bidang"
          placeholder="Cari atau tambah bidang"
          value={ketik}
          onInput={(e) => {
            setKetik((e.target as HTMLInputElement).value);
            setTampil(SEKALI);
            setGalat(null);
          }}
        />
        <button type="submit" class="utama" disabled={q === '' || ada}>Tambah</button>
      </form>
      {galat && <p class="galat" role="alert">{galat}</p>}
      <section class="kartu" aria-labelledby="bidang-daftar">
        <div class="kotak-kepala">
          <p class="subjudul" id="bidang-daftar">Bidang</p>
          <p class="redup">{q === '' ? angka(semua.length) : `${angka(cocok.length)} dari ${angka(semua.length)}`}</p>
        </div>
        {fokus > 0 && !d.pengaturan.mode_fokus && (
          <div class="bidang-mode">
            <p class="redup">Focus Mode mati</p>
            <button type="button" class="kecil" onClick={() => lapor(gudang.ubahPengaturan({ ...d.pengaturan, mode_fokus: true }))}>Nyalakan</button>
          </div>
        )}
        {cocok.length === 0 ? (
          <p class="kosong">{q === '' ? 'Belum ada bidang.' : 'Tidak ada bidang yang cocok.'}</p>
        ) : (
          <ul class="daftar-topik">
            {cocok.slice(0, tampil).map((b) => (
              <li class="bidang-baris bidang-utama" key={b.kunci}>
                <div class="bidang-nama">
                  <p class="subjudul">{b.nama}</p>
                  <p class="redup">
                    {[`${angka(b.topik)} topik`, ...(b.soal > 0 ? [`${angka(b.soal)} soal`] : [])].join(' · ')}
                    {b.arti === '' && ' · '}
                    {b.arti === '' && <button type="button" class="tautan" aria-label={`Tulis deskripsi ${b.nama}`} onClick={() => setDiubah({ nama: b.nama, b })}>Tulis deskripsi</button>}
                  </p>
                </div>
                <div class="bidang-aksi">
                  <button type="button" class={b.fokus ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={b.fokus} aria-label={`Fokuskan ${b.nama}`} onClick={() => lapor(gudang.fokuskanBidang(b.nama, !b.fokus))}>Fokus</button>
                  <button type="button" class="tombol-ikon tombol-edit" aria-label={`Ubah ${b.nama}`} title="Ubah" onClick={() => setDiubah({ nama: b.nama, b })}><Ikon nama="edit" /></button>
                  <button type="button" class="tombol-ikon tombol-sampah" aria-label={`Hapus ${b.nama}`} title="Hapus" onClick={() => setDihapus(b)}><Ikon nama="sampah" /></button>
                </div>
                {b.arti !== '' && <p class="bidang-arti">{b.arti}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {cocok.length > tampil && <button type="button" class="penuh" onClick={() => setTampil(tampil + SEKALI)}>Tampilkan {SEKALI} lagi</button>}
      <Dihapus />
      {diubah && (
        <DialogBidang
          awal={diubah.nama}
          b={diubah.b}
          semua={semua}
          onTutup={(simpan) => {
            setDiubah(null);
            if (simpan && !diubah.b) setKetik('');
          }}
        />
      )}
      {dihapus && <DialogHapusBidang b={dihapus} onTutup={() => setDihapus(null)} />}
    </div>
  );
}

/** Nama dan deskripsi satu bidang; `b` kosong = bidang baru. Deskripsinya tulisan pemakai, tidak pernah dari AI. */
function DialogBidang({ awal, b, semua, onTutup }: { awal: string; b: BarisBidang | null; semua: BarisBidang[]; onTutup: (simpan: boolean) => void }) {
  const { gudang } = useLayanan();
  const [nama, setNama] = useState(awal);
  const [teks, setTeks] = useState(b?.arti ?? '');
  const [ambil, setAmbil] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const k = kunciBidang(nama);
  const tujuan = b && k === b.kunci ? undefined : semua.find((x) => x.kunci === k);
  const ganti = b !== null && nama.trim() !== b.nama;
  const simpan = (): string | null => {
    if (!b) return gudang.tambahBidang(nama, teks);
    if (ganti) {
      const r = gudang.ubahBidang(b.nama, tujuan?.nama ?? nama);
      if (r || tujuan) return r;
    }
    return teks.trim() === b.arti ? null : gudang.isiBidang(nama, teks);
  };
  return (
    <Dialog judul={b ? 'Ubah bidang' : 'Bidang baru'} onTutup={() => onTutup(false)}>
      <form
        class="lapor-form"
        onSubmit={(e) => {
          e.preventDefault();
          const r = simpan();
          if (r) setGalat(pesanKode(r));
          else onTutup(true);
        }}
      >
        <label for="bidang-nama">Nama</label>
        <input
          id="bidang-nama"
          type="text"
          maxLength={60}
          value={nama}
          onInput={(e) => {
            setNama((e.target as HTMLInputElement).value);
            setGalat(null);
          }}
        />
        {tujuan ? (
          <p class="redup">
            {b
              ? `"${tujuan.nama}" sudah ada dengan ${angka(tujuan.topik)} topik. ${angka(b.topik)} topik dan deskripsi "${b.nama}" bergabung ke sana, dan tidak bisa dipisah lagi.`
              : `"${tujuan.nama}" sudah ada.`}
          </p>
        ) : (
          <>
            <div class="bidang-label">
              <label for="bidang-arti">Deskripsi</label>
              <button type="button" class="tautan" aria-expanded={ambil} onClick={() => setAmbil(!ambil)}>{ambil ? 'Tutup Raw' : 'Ambil dari Raw'}</button>
            </div>
            {ambil && (
              <PilihRaw
                nama={nama}
                onPilih={(t) => {
                  setTeks([...[teks.trim(), t.trim()].filter((x) => x !== '').join('\n\n')].slice(0, BATAS.deskripsi).join(''));
                  setAmbil(false);
                  setGalat(null);
                }}
              />
            )}
            <textarea
              id="bidang-arti"
              rows={5}
              placeholder={`${nama.trim() || 'Bidang ini'} adalah...`}
              value={teks}
              onInput={(e) => {
                setTeks((e.target as HTMLTextAreaElement).value);
                setGalat(null);
              }}
            />
            {panjangTeks(teks) > BATAS.deskripsi - 200 && <p class="redup">{angka(panjangTeks(teks))} dari {angka(BATAS.deskripsi)} karakter</p>}
          </>
        )}
        {galat && <p class="galat" role="alert">{galat}</p>}
        <div class="baris dialog-aksi">
          <button type="button" onClick={() => onTutup(false)}>Batal</button>
          <button type="submit" class="utama" disabled={k === '' || (tujuan ? b === null : teks.trim() === '' || (b !== null && !ganti && teks.trim() === b.arti))}>{b && tujuan ? 'Gabungkan' : 'Simpan'}</button>
        </div>
      </form>
    </Dialog>
  );
}

const RAW_TAMPIL = 8;
/** Hasil Belajar yang bisa disalin menjadi deskripsi; yang menyebut nama bidangnya di atas. */
function PilihRaw({ nama, onPilih }: { nama: string; onPilih: (teks: string) => void }) {
  const { gudang, api } = useLayanan();
  const [daftar, setDaftar] = useState<EntriRaw[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [cari, setCari] = useState('');
  useEffect(() => {
    const token = gudang.tokenAktif;
    if (!token) return;
    muatRaw(api, token)
      .then((x) => setDaftar(x.filter((e) => e.jenis === 'hasil_belajar')))
      .catch((e: unknown) => setGalat(e instanceof GalatApi && !e.tidakTerhubung ? e.message : pesanKode('tidak_terhubung')));
  }, []);
  const q = cari.trim().toLowerCase();
  const n = nama.trim().toLowerCase();
  const sebut = (e: EntriRaw) => Number(n !== '' && e.teks.toLowerCase().includes(n));
  const cocok = (daftar ?? []).filter((e) => q === '' || e.teks.toLowerCase().includes(q)).sort((x, y) => sebut(y) - sebut(x));
  return (
    <div class="pilih-raw" role="group" aria-label="Ambil dari Raw">
      <input type="search" class="cari" aria-label="Cari di Raw" placeholder="Cari di Raw" value={cari} onInput={(e) => setCari((e.target as HTMLInputElement).value)} />
      {galat && <p class="galat" role="alert">{galat}</p>}
      {!galat && daftar === null && <p class="redup" role="status">Memuat Raw</p>}
      {daftar !== null && cocok.length === 0 && <p class="redup">{daftar.length === 0 ? 'Belum ada Hasil Belajar.' : 'Tidak ada yang cocok.'}</p>}
      {cocok.length > 0 && (
        <ul>
          {cocok.slice(0, RAW_TAMPIL).map((e) => (
            <li key={e.id}><button type="button" onClick={() => onPilih(e.teks)}>{e.teks.replace(/\s+/g, ' ').slice(0, 140)}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DialogHapusBidang({ b, onTutup }: { b: BarisBidang; onTutup: () => void }) {
  const { gudang } = useLayanan();
  return (
    <Dialog judul="Hapus bidang ini?" onTutup={onTutup}>
      <div class="lapor-form">
        <p class="lapor-judul">{b.nama}</p>
        <p class="redup">{b.topik > 0 ? `${angka(b.topik)} topik tetap ada, hanya tanpa bidang ini.` : 'Belum dipakai topik mana pun.'} Bisa dipulihkan dari Dihapus{b.arti ? ', beserta deskripsinya' : ''}.</p>
        <div class="baris dialog-aksi">
          <button type="button" onClick={onTutup}>Batal</button>
          <button
            type="button"
            class="bahaya"
            onClick={() => {
              gudang.hapusBidang(b.nama);
              onTutup();
            }}
          >
            Hapus
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Tertutup sampai dibuka, sama dengan Arsip topik. */
function Dihapus() {
  const { gudang } = useLayanan();
  const daftar = gudang.data.bidang_dihapus;
  if (daftar.length === 0) return null;
  return (
    <section class="kartu arsip" aria-label="Bidang yang dihapus">
      <details>
        <summary class="kotak-kepala">
          <p class="subjudul">Dihapus</p>
          <span class="redup">{angka(daftar.length)}</span>
        </summary>
        <ul class="daftar-terakhir">
          {daftar.map((x) => (
            <li class="bidang-baris" key={x.nama + x.waktu}>
              <div class="bidang-nama">
                <p>{x.nama}</p>
                <p class="redup">{[`${angka(x.topik)} topik`, waktuSingkat(x.waktu)].join(' · ')}</p>
              </div>
              <button type="button" class="kecil" aria-label={`Pulihkan ${x.nama}`} onClick={() => gudang.pulihkanBidang(x.nama)}>Pulihkan</button>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
