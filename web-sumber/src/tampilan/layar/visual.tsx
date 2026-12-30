import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { Graf, grafDariJson, type JenisSimpul, type Ruang, type Simpul } from '../../inti/graf';
import { useLayanan } from '../../inti/konteks';
import { hariSingkat, pesanKode } from '../pesan';
import { KeadaanAi } from './keadaan';
import { TombolLapor } from './lapor';
import { PetaCatatan } from './peta-catatan';

// Halaman Visual (#124, #142): petanya di peta-catatan.tsx. Peta tidak terbaca pembaca layar, jadi pencarian juga menampilkan hasilnya sebagai tombol.

const NAMA_SIMPUL: Record<JenisSimpul, string> = { catatan: 'Catatan', konsep: 'Catatan rapi', bidang: 'Bidang', topik: 'Topik' };
const jawaban = (s: Simpul) => s.jenis_raw?.startsWith('jawaban') ?? false;

export function Visual({ aktif }: { aktif: boolean }) {
  const { gudang, api, penyinkron } = useLayanan();
  const [ruang, setRuang] = useState<Ruang>('raw');
  const [data, setData] = useState<{ ruang: Ruang; graf: Graf } | null>(null);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [cari, setCari] = useState('');
  const [dipilih, setDipilih] = useState<string | null>(null);
  const [atur, setAtur] = useState(false);
  const [semuaCocok, setSemuaCocok] = useState(false);
  const [sorot, setSorot] = useState<Set<string>>(new Set());
  const [labelSorot, setLabelSorot] = useState<string | null>(null);
  const [versiMuat, setVersiMuat] = useState(0);
  const graf = data?.ruang === ruang ? data.graf : null;

  useEffect(() => {
    if (!aktif) return;
    const token = gudang.tokenAktif;
    if (!token) return;
    let batal = false;
    setMuat(true);
    setGalat(null);
    api
      .graf(token, ruang)
      .then((j) => {
        if (batal) return;
        const g = grafDariJson(j);
        setData({ ruang, graf: g });
        setDipilih((d) => (d !== null && g.cari(d) ? d : null));
      })
      .catch((e: unknown) => {
        if (batal) return;
        setGalat(e instanceof GalatApi && e.tidakTerhubung ? pesanKode('tidak_terhubung') : 'Peta belum bisa dimuat.');
      })
      .finally(() => {
        if (!batal) setMuat(false);
      });
    return () => {
      batal = true;
    };
  }, [aktif, ruang, versiMuat, gudang, api]);

  const pindah = (r: Ruang) => {
    setDipilih(null);
    setRuang(r);
  };
  const bersihkanSorot = () => {
    setSorot(new Set());
    setLabelSorot(null);
  };
  const lihatDiRaw = (s: Simpul) => {
    setSorot(new Set(s.sumber));
    setLabelSorot(s.label);
    setCari('');
    pindah('raw');
  };
  const simpulPilih = graf && dipilih ? graf.cari(dipilih) : undefined;
  const cocok = graf ? graf.cocok(cari) : new Set<string>();
  const adaSorot = graf ? graf.yangAda(sorot) : new Set<string>();
  const hasilCari = graf && cari.trim() !== '' ? graf.simpul.filter((s) => cocok.has(s.id)) : null;

  return (
    <div class="visual">
      <div class="baris">
        <div class="segmen" role="group" aria-label="Ruang">
          <button type="button" class={ruang === 'raw' ? 'aktif' : ''} aria-pressed={ruang === 'raw'} onClick={() => { bersihkanSorot(); pindah('raw'); }}>RAW</button>
          <button type="button" class={ruang === 'polished' ? 'aktif' : ''} aria-pressed={ruang === 'polished'} onClick={() => { bersihkanSorot(); pindah('polished'); }}>POLISHED</button>
        </div>
        <input
          type="search"
          class="cari"
          placeholder="Cari catatan"
          aria-label="Cari catatan di peta"
          value={cari}
          onInput={(e) => { setCari((e.target as HTMLInputElement).value); setSemuaCocok(false); }}
        />
        <button type="button" class="tenang" onClick={() => setVersiMuat((n) => n + 1)}>Muat ulang</button>
        <button type="button" aria-expanded={atur} onClick={() => setAtur(!atur)}>Tampilan</button>
      </div>
      {ruang === 'polished' && <KeadaanAi />}
      {labelSorot !== null && (
        <p class="chip">
          Sumber RAW dari "{labelSorot}" ({adaSorot.size}){' '}
          <button type="button" class="tautan" onClick={bersihkanSorot}>Hapus sorotan</button>
        </p>
      )}
      {hasilCari && (
        <div class="hasil-peta">
          <p class="redup" role="status">{hasilCari.length === 0 ? 'Tidak ada yang cocok.' : `${hasilCari.length} cocok`}</p>
          {hasilCari.length > 0 && (
            <div class="chip-baris">
              {(semuaCocok ? hasilCari : hasilCari.slice(0, 6)).map((s) => (
                <button type="button" key={s.id} class={s.id === dipilih ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={s.id === dipilih} onClick={() => setDipilih(s.id)}>{potong(s.label, 32)}</button>
              ))}
              {!semuaCocok && hasilCari.length > 6 && <button type="button" class="tautan" onClick={() => setSemuaCocok(true)}>Tampilkan semua</button>}
            </div>
          )}
        </div>
      )}
      {muat && !graf && <p class="redup" role="status">Memuat peta</p>}
      {galat && <p class="galat" role="alert">{galat}</p>}
      {graf && graf.kosong && !muat && (
        <p class="kosong">{ruang === 'polished' ? 'Catatanmu belum dirapikan.' : 'Belum ada catatan.'}</p>
      )}
      {graf && !graf.kosong && (
        <PetaCatatan
          graf={graf}
          ruang={ruang}
          tanda={adaSorot.size > 0 ? adaSorot : cocok}
          dipilih={dipilih}
          atur={atur}
          onAtur={setAtur}
          onPilih={setDipilih}
          rincian={(aksi) => simpulPilih && (
            <Detail
              key={simpulPilih.id}
              graf={graf}
              s={simpulPilih}
              ruang={ruang}
              onTutup={() => setDipilih(null)}
              onRaw={() => lihatDiRaw(simpulPilih)}
              onLompat={setDipilih}
              aksiPeta={aksi}
              onUbah={(teks) => {
                const alasan = gudang.editPolished(simpulPilih.id, teks);
                if (alasan) return pesanKode(alasan);
                void penyinkron.sinkron().then(() => setVersiMuat((n) => n + 1));
                return null;
              }}
            />
          )}
        />
      )}
    </div>
  );
}

const potong = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '...' : s);

function Detail(props: {
  graf: Graf;
  s: Simpul;
  ruang: Ruang;
  onTutup: () => void;
  onRaw: () => void;
  onLompat: (id: string) => void;
  onUbah: (teks: string) => string | null;
  aksiPeta: ComponentChildren;
}) {
  const { graf, s } = props;
  const [ubah, setUbah] = useState<string | null>(null);
  const [galatUbah, setGalatUbah] = useState<string | null>(null);
  const [semua, setSemua] = useState(false);
  const tetangga = [...graf.tetangga(s.id)].map((id) => graf.cari(id)).filter((x): x is Simpul => x !== undefined);
  const rapi = props.ruang === 'polished' && s.jenis === 'konsep';
  const terakhir = s.uji?.terakhir ? hariSingkat(s.uji.terakhir).replace(/^(Hari ini|Kemarin)$/, (x) => x.toLowerCase()) : null;
  return (
    <aside class="detail" aria-label="Rincian">
      <div class="dialog-kepala">
        <p class="subjudul">{s.label}</p>
        <button type="button" class="tombol-ikon" onClick={props.onTutup} aria-label="Tutup rincian">×</button>
      </div>
      <p>
        <span class="label">{jawaban(s) ? 'Jawaban soal' : NAMA_SIMPUL[s.jenis]}</span>
        {s.diubah_manual && <span class="label">Diubah olehmu</span>}
      </p>
      {s.sumber_hilang ? <p class="redup">{s.sumber_hilang} sumber RAW sudah dihapus.</p> : null}
      {s.uji && s.uji.benar + s.uji.salah > 0 && (
        <p>Hasil kuis: {s.uji.benar} benar, {s.uji.salah} salah.{terakhir && ` Terakhir ${terakhir}.`}</p>
      )}
      {ubah === null ? (
        s.isi && <p class="isi-pesan">{s.isi}</p>
      ) : (
        <form
          class="form-tulis"
          onSubmit={(e) => {
            e.preventDefault();
            const g = props.onUbah(ubah);
            setGalatUbah(g);
            if (!g) setUbah(null);
          }}
        >
          <textarea rows={8} value={ubah} onInput={(e) => setUbah((e.target as HTMLTextAreaElement).value)} aria-label="Isi catatan" />
          {galatUbah && <p class="galat" role="alert">{galatUbah}</p>}
          <div class="baris">
            <button type="button" onClick={() => setUbah(null)}>Batal</button>
            <button type="submit" class="utama">Simpan</button>
          </div>
        </form>
      )}
      {ubah === null && props.ruang === 'polished' && (rapi || s.sumber.length > 0) && (
        <div class="detail-aksi">
          {s.sumber.length > 0 && <button type="button" class="utama" onClick={props.onRaw}>Lihat di RAW ({s.sumber.length})</button>}
          {rapi && <button type="button" onClick={() => { setUbah(s.isi); setGalatUbah(null); }}>Ubah catatan</button>}
          {rapi && <TombolLapor jenis="polished" id={s.id} judul={s.label} tulisan="Laporkan catatan" />}
          {rapi && s.sumber.length > 1 && <TombolLapor jenis="hubungan" id={s.id} judul={s.label} tulisan="Laporkan penggabungan" />}
        </div>
      )}
      {ubah === null && props.aksiPeta}
      {tetangga.length > 0 && (
        <>
          <p class="subjudul">Terhubung ({tetangga.length})</p>
          <ul class="tetangga">
            {(semua ? tetangga : tetangga.slice(0, 12)).map((t) => {
              const g = graf.garisAntara(s.id, t.id);
              return (
                <li key={t.id}>
                  <button type="button" class="tautan" onClick={() => props.onLompat(t.id)}>{t.label || t.id}</button>
                  <span class="redup">{g?.tag?.[g.dari === s.id ? 0 : 1] ?? 'Terhubung dengan'}</span>
                </li>
              );
            })}
          </ul>
          {!semua && tetangga.length > 12 && <button type="button" onClick={() => setSemua(true)}>Tampilkan semua</button>}
        </>
      )}
    </aside>
  );
}
