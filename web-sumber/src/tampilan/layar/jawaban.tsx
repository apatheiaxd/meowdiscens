import { useEffect, useRef, useState } from 'preact/hooks';
import { namaJenis } from '../../inti/antrean';
import { GalatApi, HASIL_JAWAB, namaHasil, type HasilJawab, type HitungHasil, type JawabanSoal, type KritikJawaban, type PoinEsai } from '../../inti/api';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { ambilJawaban } from '../../inti/riwayat';
import { pesanKode, waktuSingkat } from '../pesan';
import { KeadaanAi } from './keadaan';
import { TombolLapor } from './lapor';

const PUTUSAN: Record<PoinEsai['putusan'], string> = { ya: 'Sudah', sebagian: 'Sebagian', tidak: 'Belum', bertentangan: 'Bertentangan' };

export const TandaHasil = ({ hasil }: { hasil: HasilJawab }) => <span class={`putusan hasil-${hasil}`}>{namaHasil(hasil)}</span>;

export function PoinJawaban({ poin }: { poin: readonly PoinEsai[] }) {
  if (poin.length === 0) return null;
  return (
    <ul class="poin-esai">
      {poin.map((p, i) => (
        <li key={i}>
          <span class={`putusan putusan-${p.putusan}`}>{PUTUSAN[p.putusan]}</span>
          <span>
            {p.poin}
            {p.kutipan && <q>{p.kutipan}</q>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Kritik({ k }: { k: KritikJawaban | null | undefined }) {
  const isi = [k?.kurang, k?.sebab, k?.cara].filter((x): x is string => !!x);
  if (isi.length === 0) return null;
  return (
    <div class="kritik">
      <p class="subjudul">Kritik AI</p>
      <p>{isi.join(' ')}</p>
    </div>
  );
}

/** Semua soal yang sudah dijawab: hitungan per hasil yang sekaligus menyaring, lalu tiap soal yang bisa dibuka lagi. */
export function SoalTerjawab({ hitung }: { hitung: HitungHasil }) {
  const { gudang, api } = useLayanan();
  const [saring, setSaring] = useState<HasilJawab | null>(null);
  const [daftar, setDaftar] = useState<JawabanSoal[] | null>(null);
  const [kursor, setKursor] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const giliran = useRef(0);
  const semua = HASIL_JAWAB.reduce((a, [k]) => a + hitung[k], 0);

  const ambil = (h: HasilJawab | null, k: string | null) => {
    const token = gudang.tokenAktif;
    if (!token) return;
    const g = ++giliran.current; // jawaban saringan lama tidak boleh menimpa yang baru
    setMuat(true);
    setGalat(null);
    ambilJawaban(api, token, h, k)
      .then((r) => {
        if (g !== giliran.current) return;
        setDaftar((d) => (k === null ? r.butir : [...(d ?? []), ...r.butir]));
        setKursor(r.kursor);
      })
      .catch((e: unknown) => {
        if (g === giliran.current) setGalat(e instanceof GalatApi && e.tidakTerhubung ? pesanKode('tidak_terhubung') : 'Soal terjawab belum bisa dimuat.');
      })
      .finally(() => {
        if (g === giliran.current) setMuat(false);
      });
  };
  // Hitungannya berubah = ada jawaban baru atau yang baru diperiksa.
  const cap = HASIL_JAWAB.map(([k]) => hitung[k]).join();
  useEffect(() => ambil(saring, null), [saring, cap]);

  return (
    <section class="kartu">
      <div class="kotak-kepala">
        <p class="subjudul">Soal terjawab</p>
        <p class="redup">{semua.toLocaleString('id-ID')}</p>
      </div>
      <div class="statistik statistik-hasil" role="group" aria-label="Saring menurut hasil">
        {HASIL_JAWAB.map(([k, nama]) => (
          <button type="button" key={k} class={saring === k ? 'kotak-skor aktif' : 'kotak-skor'} aria-pressed={saring === k} disabled={hitung[k] === 0 && saring !== k} onClick={() => setSaring(saring === k ? null : k)}>
            <span class="redup">{nama}</span>
            <strong>{hitung[k].toLocaleString('id-ID')}</strong>
          </button>
        ))}
      </div>
      {hitung.menunggu > 0 && <KeadaanAi />}
      {galat && <p class="galat" role="alert">{galat}</p>}
      {daftar !== null && daftar.length === 0 && !galat && <p class="kosong">{saring === null ? 'Belum ada soal yang dijawab.' : 'Tidak ada soal dengan hasil ini.'}</p>}
      {daftar !== null && daftar.length > 0 && (
        <ul class="terjawab">
          {daftar.map((j) => <Terjawab key={j.id} j={j} />)}
        </ul>
      )}
      {kursor !== null && <button type="button" class="penuh" disabled={muat} onClick={() => ambil(saring, kursor)}>Tampilkan lagi</button>}
    </section>
  );
}

function Terjawab({ j }: { j: JawabanSoal }) {
  useLangganan();
  const { gudang } = useLayanan();
  const dilaporkan = j.cara === 'menulis' && gudang.sudahDilaporkan('nilai', j.soal_id);
  const jenis = namaJenis({ jenis_assessment: j.jenis, jenis_nama: j.jenis_nama, tipe: j.cara === 'memilih' ? 'kuis' : 'essay' });
  return (
    <li>
      <details>
        <summary>
          <span class="terjawab-tanya">{j.pertanyaan}</span>
          <TandaHasil hasil={j.hasil} />
          <span class="redup terjawab-ket">{[jenis, j.bidang, waktuSingkat(j.waktu)].filter(Boolean).join(' · ')}</span>
        </summary>
        {j.cara === 'memilih' ? (
          <ul class="terjawab-pilihan">
            {Object.entries(j.pilihan).map(([h, isi]) => (
              <li key={h} class={h === j.kunci ? 'benar' : h === j.dipilih ? 'salah' : ''}>
                {h}. {isi}
                {h === j.dipilih && <span class="redup"> pilihanmu</span>}
                {h === j.kunci && <span class="redup"> jawaban benar</span>}
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p class="redup">Jawabanmu</p>
            <p class="isi-pesan">{j.jawaban}</p>
            {dilaporkan ? (
              <p class="redup">Penilaian dilaporkan, menunggu diperiksa ulang.</p>
            ) : (
              <>
                <PoinJawaban poin={j.poin} />
                <Kritik k={j.kritik} />
              </>
            )}
            {(j.hasil !== 'menunggu' || dilaporkan) && <TombolLapor jenis="nilai" id={j.soal_id} {...(dilaporkan ? {} : { tulisan: 'Laporkan penilaian' })} />}
          </>
        )}
      </details>
    </li>
  );
}
