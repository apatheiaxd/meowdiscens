import { useState } from 'preact/hooks';
import { jenisSoal, namaJenis, soalAntrean } from '../../inti/antrean';
import { hitungKata, kunciBidang } from '../../inti/aturan';
import { bidangFokus, ejaanBidang } from '../../inti/bidang';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { soalKuisTersedia } from '../../inti/kuis';
import { kalimatAi, pesanKode } from '../pesan';
import { KeadaanAi } from './keadaan';
import { Kuis } from './kuis';
import { TombolLapor } from './lapor';

// Seluruh bank soal ada di perangkat. Acak, saringan jenis, dan antrean dikerjakan di sini,
// offline, tanpa batas. Satu soal tampil sekali waktu; bidang dari Focus Mode didahulukan.
export function Assessment() {
  useLangganan();
  const { gudang, api } = useLayanan();
  const { acak, fokus } = gudang.data.assessment;
  const jenis = jenisSoal(gudang.data.soal);
  const antre = soalAntrean(gudang.data.soal, acak, fokus, bidangFokus(gudang.data.pengaturan));
  const [lewati, setLewati] = useState(0);
  const [kuisPenuh, setKuisPenuh] = useState(false);
  const posisi = antre.length === 0 ? 0 : lewati % antre.length;
  const s = antre[posisi];

  const ubahFokus = (j: string) => {
    const baru = fokus.includes(j) ? fokus.filter((x) => x !== j) : [...fokus, j];
    setLewati(0);
    void gudang.aturAssessment(acak, baru);
  };
  const acakLagi = () => {
    setLewati(0);
    void gudang.aturAssessment(Math.floor(Math.random() * 0xffffffff), fokus);
  };

  return (
    <div class="assessment">
      {!kuisPenuh && (jenis.length === 0 || soalKuisTersedia(gudang.data.soal).length === 0) && <KeadaanAi />}
      {/* Letaknya tetap satu: bila Kuis berpindah tempat di pohon, keadaannya hilang dan Play harus ditekan dua kali. */}
      <Kuis key="kuis" onLayar={setKuisPenuh} />
      {!kuisPenuh && (
        <>
          <p class="subjudul bagian-judul">{jenis.length > 1 ? 'Jawab dengan kata sendiri' : jenis[0]?.nama || 'Adiksimba'}</p>
          {jenis.length > 1 && (
            <div class="chip-baris" role="group" aria-label="Fokus jenis soal">
              <button type="button" class={fokus.length === 0 ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={fokus.length === 0} onClick={() => { setLewati(0); void gudang.aturAssessment(acak, []); }}>
                Semua
              </button>
              {jenis.map((j) => (
                <button type="button" key={j.jenis} class={fokus.includes(j.jenis) ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={fokus.includes(j.jenis)} onClick={() => ubahFokus(j.jenis)}>
                  {j.nama} ({j.jumlah})
                </button>
              ))}
            </div>
          )}
          <p class="redup">
            {antre.length} soal di antrean{acak !== null ? ', diacak' : ''}
            {acak !== null && (
              <>
                {' '}
                <button type="button" class="tautan" onClick={() => { setLewati(0); void gudang.aturAssessment(null, fokus); }}>urut bank</button>
              </>
            )}
          </p>
          {!s ? (
            <p class="kosong">{jenis.length > 0
                ? 'Tidak ada soal untuk fokus ini.'
                : kalimatAi(api.ai) !== null
                  ? 'Belum ada soal.'
                  : 'Belum ada soal. Soal dibuat dari semua tulisanmu di Raw dan Polished; tulisan yang hanya berisi angka atau beberapa kata dilewati.'}</p>
          ) : (
            <KartuSoal key={s.id} id={s.id} nomor={posisi + 1} total={antre.length} onLewati={() => setLewati(posisi + 1)} />
          )}
          {antre.length > 1 && (
            <button type="button" class="fab" onClick={acakLagi} aria-label="Acak soal" title="Acak soal">
              Acak
            </button>
          )}
        </>
      )}
    </div>
  );
}

function KartuSoal({ id, nomor, total, onLewati }: { id: string; nomor: number; total: number; onLewati: () => void }) {
  const { gudang } = useLayanan();
  const s = gudang.data.soal.find((e) => e.id === id);
  const [teks, setTeks] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  if (!s) return null;
  const bidang = ejaanBidang(gudang.data, s.bidang);
  return (
    <div class="kartu kartu-isi">
      <p>
        <span class="label">{namaJenis(s)}</span>
        {bidang !== '' && <span class={bidangFokus(gudang.data.pengaturan).has(kunciBidang(bidang)) ? 'label label-fokus' : 'label'}>{bidang}</span>}
        {s.ulangan && <span class="label label-ulangan">Ulangan</span>}
        <span class="redup">
          {nomor} dari {total}
        </span>
      </p>
      <p class="pertanyaan">{s.pertanyaan}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = gudang.jawabSoal(s.id, teks);
          setGalat(r === null ? null : pesanKode(r));
        }}
      >
        <textarea rows={6} aria-label="Jawabanmu" value={teks} onInput={(e) => setTeks((e.target as HTMLTextAreaElement).value)} />
        <p class="redup">{hitungKata(teks)} kata</p>
        {galat && <p class="galat" role="alert">{galat}</p>}
        <div class="baris">
          <button type="button" onClick={onLewati} disabled={total < 2}>Lewati</button>
          <button type="submit" class="utama">Kirim jawaban</button>
        </div>
      </form>
      <TombolLapor jenis="soal" id={s.id} judul={s.pertanyaan} tulisan="Laporkan soal" />
    </div>
  );
}
