import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { GalatApi, HASIL_JAWAB, type EntriPenilaian, type EntriRaw, type Penilaian as DataPenilaian } from '../../inti/api';
import { useLayanan } from '../../inti/konteks';
import { pesanKode, waktuSingkat } from '../pesan';
import { geserHari, susunKalender } from '../../inti/kalender-tulisan';
import { muatPenilaian, muatRaw, penilaianTersimpan, ringkasAngka } from '../../inti/riwayat';
import { tulisLama } from '../../inti/waktu-baca';
import { SoalTerjawab } from './jawaban';
import { KartuRaw } from './raw';

export function Penilaian({ aktif }: { aktif: boolean }) {
  const { gudang, api } = useLayanan();
  const [data, setData] = useState<DataPenilaian | null>(penilaianTersimpan());
  const [galat, setGalat] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [buka, setBuka] = useState<EntriRaw | null>(null);

  const ambil = () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setMuat(true);
    setGalat(null);
    muatPenilaian(api, token)
      .then(setData)
      .catch((e: unknown) => setGalat(e instanceof GalatApi && e.tidakTerhubung ? pesanKode('tidak_terhubung') : 'Penilaian belum bisa dimuat.'))
      .finally(() => setMuat(false));
  };
  useEffect(() => {
    if (aktif) ambil(); // angka yang tersimpan tampil dulu, lalu diganti yang terbaru
  }, [aktif]);

  const bukaEntri = async (id: string) => {
    const token = gudang.tokenAktif;
    if (!token) return;
    try {
      const semua = await muatRaw(api, token);
      setBuka(semua.find((e) => e.id === id) ?? null);
    } catch {
      setGalat('Entri belum bisa dibuka.');
    }
  };

  if (!data) {
    return (
      <div>
        {muat && <p class="redup">Memuat penilaian</p>}
        {galat && <p class="galat" role="alert">{galat}</p>}
      </div>
    );
  }

  return (
    <div class="dasbor">
      <p class="redup">Dari {data.entri.length} tulisanmu.</p>
      {galat && <p class="galat" role="alert">{galat}</p>}

      <KalenderKarakter entri={data.entri} onPilih={(id) => void bukaEntri(id)} />

      {buka && (
        <section>
          <div class="baris">
            <p class="subjudul">Rincian entri</p>
            <button type="button" onClick={() => setBuka(null)}>Tutup</button>
          </div>
          <ul class="kartu-daftar">
            <KartuRaw e={buka} />
          </ul>
        </section>
      )}

      <SoalTerjawab hitung={data.hasil} />
      <LamaMembaca data={data.membaca} />
      <PerBidang data={data} />
    </div>
  );
}

const JARAK = 3;
const BARIS_BULAN = 20;
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const ribuan = (n: number) => n.toLocaleString('id-ID');

/** Satu kotak per hari seperti grafik kontribusi GitHub; menekan satu hari membuka daftar tulisannya. */
function KalenderKarakter({ entri, onPilih }: { entri: EntriPenilaian[]; onPilih: (id: string) => void }) {
  const [sisi, setSisi] = useState(12);
  const [pilih, setPilih] = useState<string | null>(null);
  const wadah = useRef<HTMLDivElement>(null);
  const { minggu, bulan, terisi } = useMemo(() => susunKalender(entri, Date.now()), [entri]);
  const langkah = sisi + JARAK;
  const lebar = minggu.length * langkah - JARAK;
  const tinggi = BARIS_BULAN + 7 * langkah - JARAK;
  const stat = ringkasAngka(terisi.map((x) => x.karakter));
  const dipilih = terisi.find((x) => x.hari === pilih);

  // Kotaknya membesar mengikuti layar lebar; di HP ukurannya tetap dan grafiknya digeser.
  useLayoutEffect(() => {
    const w = wadah.current;
    if (!w) return;
    const ukur = () => setSisi(Math.max(12, Math.min(20, Math.floor((w.clientWidth + JARAK) / minggu.length) - JARAK)));
    ukur();
    const p = new ResizeObserver(ukur);
    p.observe(w);
    return () => p.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (wadah.current) wadah.current.scrollLeft = wadah.current.scrollWidth; // bulan terbaru yang terlihat lebih dulu
  }, [sisi]);

  return (
    <section class="kartu">
      <div class="kotak-kepala"><p class="subjudul">Jumlah karakter per hari</p></div>
      <div class="kalender">
        <svg class="kalender-hari" width={28} height={tinggi} aria-hidden="true">
          {[1, 3, 5].map((b) => <text key={b} x={0} y={BARIS_BULAN + b * langkah + sisi / 2}>{HARI[b]}</text>)}
        </svg>
        <div class="kalender-geser" ref={wadah} tabIndex={0} role="group" aria-label="Jumlah karakter per hari, dua belas bulan terakhir">
          <svg width={lebar + 1} height={tinggi} role="img" aria-label={`${terisi.length} hari menulis dalam dua belas bulan terakhir`}>
            {bulan.map((x) => <text key={x.kolom} x={x.kolom * langkah} y={6}>{BULAN[x.bulan]}</text>)}
            {minggu.map((m, k) =>
              m.map((x, b) => (
                <rect
                  key={x.hari}
                  class={`kotak-hari tingkat-${x.tingkat}${x.isi.length > 0 ? ' berisi' : ''}${x.hari === pilih ? ' dipilih' : ''}`}
                  x={k * langkah}
                  y={BARIS_BULAN + b * langkah}
                  width={sisi}
                  height={sisi}
                  onClick={() => setPilih(x.isi.length > 0 && x.hari !== pilih ? x.hari : null)}
                >
                  <title>{`${tulisHari(x.hari)}: ${ribuan(x.karakter)} karakter`}</title>
                </rect>
              )),
            )}
          </svg>
        </div>
      </div>
      <div class="kalender-tangga redup" aria-hidden="true">
        <span>Sedikit</span>
        {[0, 1, 2, 3, 4].map((t) => <svg key={t} width={12} height={12}><rect class={`kotak-hari tingkat-${t}`} width={12} height={12} /></svg>)}
        <span>Banyak</span>
      </div>
      {dipilih && (
        <div class="kalender-rinci" role="status">
          <p class="subjudul">{`${tulisHari(dipilih.hari)} · ${ribuan(dipilih.karakter)} karakter`}</p>
          <ul class="daftar-rinci">
            {dipilih.isi.map((e) => (
              <li key={e.id}>
                <button type="button" class="tautan" onClick={() => onPilih(e.id)}>{waktuSingkat(e.dibuat)}</button>{' '}
                {ribuan(e.karakter)} karakter <span class="redup">{e.bidang.join(', ')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div class="statistik">
        <div><span class="redup">Tertinggi</span><strong>{ribuan(Math.round(stat.tertinggi))}</strong></div>
        <div><span class="redup">Terendah</span><strong>{ribuan(Math.round(stat.terendah))}</strong></div>
        <div><span class="redup">Rata-rata</span><strong>{ribuan(Math.round(stat.rata))}</strong></div>
        <div><span class="redup">Hari menulis</span><strong>{ribuan(terisi.length)}</strong></div>
      </div>
    </section>
  );
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tulisHari = (hari: string) => `${Number(hari.slice(8, 10))} ${BULAN[Number(hari.slice(5, 7)) - 1] ?? ''}`;

function LamaMembaca({ data }: { data: DataPenilaian['membaca'] }) {
  const [rentang, setRentang] = useState<7 | 30 | 90>(7);
  const [tampil, setTampil] = useState(10);
  const per = new Map(data.per_hari.map((x) => [x.hari, x.detik]));
  const hari = data.hari_ini === '' ? [] : Array.from({ length: rentang }, (_, i) => geserHari(data.hari_ini, i - rentang + 1)).map((h) => ({ hari: h, detik: per.get(h) ?? 0 }));
  const jumlah = hari.reduce((a, x) => a + x.detik, 0);
  const maks = Math.max(1, ...hari.map((x) => x.detik));
  const L = 600;
  const T = 160;
  const w = L / Math.max(1, hari.length);
  const celah = Math.min(4, w * 0.2);
  return (
    <section class="kartu">
      <div class="kotak-kepala">
        <p class="subjudul">Lama membaca</p>
        <div class="segmen" role="group" aria-label="Rentang lama membaca">
          {([7, 30, 90] as const).map((r) => (
            <button type="button" key={r} class={rentang === r ? 'aktif' : ''} aria-pressed={rentang === r} onClick={() => setRentang(r)}>{`${r} hari`}</button>
          ))}
        </div>
      </div>
      {data.total === 0 ? (
        <p class="kosong">Belum ada.</p>
      ) : (
        <>
          <svg class="grafik" viewBox={`0 0 ${L} ${T}`} preserveAspectRatio="none" role="img" aria-label={`Lama membaca per hari, ${rentang} hari terakhir`}>
            {hari.map((x, i) => (
              <rect key={x.hari} class="batang" x={i * w + celah / 2} y={T - (x.detik / maks) * (T - 4)} width={Math.max(0.5, w - celah)} height={(x.detik / maks) * (T - 4)}>
                <title>{`${tulisHari(x.hari)}: ${tulisLama(x.detik)}`}</title>
              </rect>
            ))}
          </svg>
          <div class="grafik-kaki redup"><span>{tulisHari(hari[0]!.hari)}</span><span>{`Paling lama ${tulisLama(maks)}`}</span><span>{tulisHari(data.hari_ini)}</span></div>
          <div class="statistik">
            <div><span class="redup">Hari ini</span><strong>{tulisLama(per.get(data.hari_ini) ?? 0)}</strong></div>
            <div><span class="redup">{`${rentang} hari`}</span><strong>{tulisLama(jumlah)}</strong></div>
            <div><span class="redup">Rata-rata per hari</span><strong>{tulisLama(Math.round(jumlah / rentang))}</strong></div>
            <div><span class="redup">Sejak awal</span><strong>{tulisLama(data.total)}</strong></div>
          </div>
          <ul class="per-topik">
            {data.per_berkas.slice(0, tampil).map((b) => (
              <li key={b.id}>
                <span>
                  <strong>{b.nama}</strong>
                  <span class="redup">{[b.terhapus ? 'berkas terhapus' : b.selesai ? 'terbaca' : b.halaman ? `halaman ${b.hal ?? 1} dari ${b.halaman}` : '', waktuSingkat(b.terakhir)].filter(Boolean).join(' · ')}</span>
                </span>
                <span class="lama">{tulisLama(b.detik)}</span>
              </li>
            ))}
          </ul>
          {data.per_berkas.length > tampil && <button type="button" class="penuh" onClick={() => setTampil(tampil + 20)}>Tampilkan lagi</button>}
        </>
      )}
    </section>
  );
}

function PerBidang({ data }: { data: DataPenilaian }) {
  if (data.per_bidang.length === 0) return null;
  return (
    <section class="kartu">
      <div class="kotak-kepala"><p class="subjudul">Per bidang</p></div>
      <div class="tabel-gulir">
        <table>
          <thead>
            <tr>
              <th>Bidang</th>
              <th>Hasil belajar</th>
              {HASIL_JAWAB.filter(([k]) => k !== 'menunggu').map(([k, nama]) => <th key={k}>{nama}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.per_bidang.map((b) => (
              <tr key={b.bidang}>
                <td>{b.bidang}</td>
                <td>{b.hasil_belajar}</td>
                {HASIL_JAWAB.filter(([k]) => k !== 'menunggu').map(([k]) => <td key={k}>{b.hasil[k]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
