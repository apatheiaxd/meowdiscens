import { useEffect, useState } from 'preact/hooks';
import { GalatApi, type EntriRaw, type SumberRaw } from '../../inti/api';
import { namaJenis } from '../../inti/antrean';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { pesanKode, waktuSingkat } from '../pesan';
import { buangRawTersimpan, muatRaw, rawTersimpan } from '../../inti/riwayat';
import { Kritik, PoinJawaban, TandaHasil } from './jawaban';
import { KeadaanAi } from './keadaan';
import { TombolLapor } from './lapor';

// Riwayat Raw (putaran 16): isi utuh, sumber (learning list, soal, atau bebas), dan nilai.
export function Raw({ aktif }: { aktif: boolean }) {
  const { gudang, api } = useLayanan();
  const [daftar, setDaftar] = useState<EntriRaw[] | null>(rawTersimpan());
  const [galat, setGalat] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [saring, setSaring] = useState<'semua' | 'hasil_belajar' | 'jawaban_assessment' | 'jawaban_kuis'>('semua');
  const [cari, setCari] = useState('');
  const [tampil, setTampil] = useState(50);

  const ambil = (segar: boolean) => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setMuat(true);
    setGalat(null);
    muatRaw(api, token, segar)
      .then(setDaftar)
      .catch((e: unknown) => setGalat(e instanceof GalatApi ? (e.tidakTerhubung ? pesanKode('tidak_terhubung') : e.message) : 'Raw belum bisa dimuat.'))
      .finally(() => setMuat(false));
  };

  useEffect(() => {
    if (aktif && daftar === null) ambil(false);
  }, [aktif]);

  const k = cari.trim().toLowerCase();
  const tersaring = (daftar ?? []).filter(
    (e) => (saring === 'semua' || e.jenis === saring) && (k === '' || e.teks.toLowerCase().includes(k) || judulSumber(e.sumber).toLowerCase().includes(k)),
  );

  return (
    <div>
      <div class="baris">
        <div class="segmen" role="group" aria-label="Jenis entri">
          <button type="button" class={saring === 'semua' ? 'aktif' : ''} aria-pressed={saring === 'semua'} onClick={() => setSaring('semua')}>Semua</button>
          <button type="button" class={saring === 'hasil_belajar' ? 'aktif' : ''} aria-pressed={saring === 'hasil_belajar'} onClick={() => setSaring('hasil_belajar')}>Hasil belajar</button>
          <button type="button" class={saring === 'jawaban_assessment' ? 'aktif' : ''} aria-pressed={saring === 'jawaban_assessment'} onClick={() => setSaring('jawaban_assessment')}>Jawaban</button>
          <button type="button" class={saring === 'jawaban_kuis' ? 'aktif' : ''} aria-pressed={saring === 'jawaban_kuis'} onClick={() => setSaring('jawaban_kuis')}>Kuis</button>
        </div>
        <input type="search" class="cari" placeholder="Cari di Raw" value={cari} onInput={(e) => setCari((e.target as HTMLInputElement).value)} />
        <button type="button" class="tenang" onClick={() => ambil(true)} disabled={muat}>{muat ? 'Memuat' : 'Muat ulang'}</button>
      </div>
      {galat && <p class="galat" role="alert">{galat}</p>}
      {(daftar ?? []).some(menungguDiperiksa) && <KeadaanAi />}
      {muat && daftar === null && <p class="redup" role="status">Memuat Raw</p>}
      {daftar !== null && <p class="redup">{tersaring.length} entri</p>}
      {daftar !== null && tersaring.length === 0 && <p class="kosong">{daftar.length === 0 ? 'Belum ada tulisan. Yang kamu tulis dan jawab muncul di sini.' : 'Tidak ada entri yang cocok.'}</p>}
      <ul class="kartu-daftar">
        {tersaring.slice(0, tampil).map((e) => (
          <KartuRaw
            key={e.id}
            e={e}
            onHapus={() => {
              if (!window.confirm('Hapus entri ini? Catatan rapi dan soal yang hanya berasal darinya ikut dikeluarkan.')) return;
              gudang.hapusRaw(e.id);
              buangRawTersimpan(e.id);
              setDaftar((d) => (d ?? []).filter((x) => x.id !== e.id));
            }}
          />
        ))}
      </ul>
      {tersaring.length > tampil && (
        <button type="button" class="penuh" onClick={() => setTampil(tampil + 50)}>Tampilkan 50 lagi</button>
      )}
    </div>
  );
}

/** Jawaban yang soalnya masih ada dan belum diperiksa. Hasil Belajar tidak dinilai. */
const menungguDiperiksa = (e: EntriRaw) => e.nilai === null && e.sumber?.jenis === 'assessment' && e.sumber.jenis_assessment !== undefined;

function judulSumber(s: SumberRaw | null): string {
  if (!s) return '';
  if (s.jenis === 'learning_list') return s.judul ?? '';
  if (sesiKuis(s)) return `sesi kuis ${s.jenis === 'kuis' ? s.bidang ?? '' : ''}`;
  if (s.jenis === 'assessment' || s.jenis === 'kuis') return s.pertanyaan ?? '';
  return '';
}

/** Nama sumber kuis satu sesi: "sesi kuis" ditambah bidangnya bila seluruhnya satu bidang. */
const sesiKuis = (s: SumberRaw | null) => (s && s.jenis === 'kuis' && s.sesi_id ? s : null);

const NAMA_JENIS: Record<string, string> = {
  jawaban_assessment: 'Jawaban',
  jawaban_kuis: 'Jawaban kuis',
  hasil_belajar: 'Hasil belajar',
};

export function KartuRaw({ e, onHapus }: { e: EntriRaw; onHapus?: () => void }) {
  const kuis = sesiKuis(e.sumber) !== null;
  return (
    <li class="kartu">
      <div class="baris baris-rapat">
        <p class="redup">
          {kuis ? 'Kuis' : NAMA_JENIS[e.jenis] ?? 'Hasil belajar'} · {waktuSingkat(e.dibuat)}
          {!kuis && ` · ${e.karakter} karakter`}
        </p>
        {onHapus && (
          <button type="button" class="kecil tenang" onClick={onHapus} aria-label="Hapus entri">Hapus</button>
        )}
      </div>
      <Sumber s={e.sumber} />
      {kuis ? (
        <>
          <Nilai e={e} />
          <details class="lipat">
            <summary>Lihat soal dan jawabanmu</summary>
            <p class="isi-pesan">{e.teks}</p>
          </details>
        </>
      ) : (
        <>
          <p class="isi-pesan">{e.teks}</p>
          <Nilai e={e} />
        </>
      )}
    </li>
  );
}

function Sumber({ s }: { s: SumberRaw | null }) {
  if (!s || s.jenis === 'bebas') return <p class="sumber">Sumber: tulisan bebas</p>;
  if (s.jenis === 'learning_list') {
    return (
      <p class="sumber">
        Sumber: Learning List <strong>{s.judul ?? 'topik yang sudah dihapus'}</strong>
        {s.bidang && s.bidang.length > 0 && <> ({s.bidang.join(', ')})</>}
      </p>
    );
  }
  const sesi = sesiKuis(s);
  if (sesi) return <p class="sumber">Sumber: sesi kuis{sesi.bidang && sesi.bidang !== 'umum' ? ` (${sesi.bidang})` : ''}</p>;
  return (
    <div class="sumber">
      <p>
        Sumber: {s.jenis === 'kuis' ? 'kuis' : `soal ${namaJenis(s)}`}
        {s.jenis === 'kuis' && s.bidang && s.bidang !== 'umum' ? ` (${s.bidang})` : ''}
      </p>
      {s.pertanyaan && <p class="pertanyaan">{s.pertanyaan}</p>}
    </div>
  );
}

/** Nilai satu entri. Nilai yang dilaporkan tidak ditampilkan lagi sampai dinilai ulang (#102). */
export function Nilai({ e }: { e: EntriRaw }) {
  useLangganan();
  const { gudang } = useLayanan();
  const n = e.nilai;
  if (n?.jenis === 'kuis') {
    const j = n.jumlah;
    return (
      <div class="nilai">
        <p>
          <strong>{j ? `${j.benar} benar, ${j.salah} salah` : n.benar ? 'Benar' : 'Salah'}</strong>
        </p>
      </div>
    );
  }
  const ref = e.sumber?.jenis === 'assessment' ? e.sumber.soal_id : e.id;
  if (gudang.sudahDilaporkan('nilai', ref)) {
    return (
      <div class="nilai">
        <p class="redup">Penilaian dilaporkan, menunggu diperiksa ulang.</p>
        <TombolLapor jenis="nilai" id={ref} />
      </div>
    );
  }
  if (!n) return menungguDiperiksa(e) ? <p class="redup">Belum diperiksa.</p> : null;
  return (
    <div class="nilai">
      {n.hasil && <p><TandaHasil hasil={n.hasil} /></p>}
      <PoinJawaban poin={n.poin ?? []} />
      <Kritik k={n.kritik} />
      <TombolLapor jenis="nilai" id={ref} tulisan="Laporkan penilaian" />
    </div>
  );
}
