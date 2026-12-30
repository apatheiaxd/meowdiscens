import { useState } from 'preact/hooks';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { NAMA_JENIS_HASIL, pilihanMasalah } from '../../inti/masalah';
import type { JenisHasil } from '../../inti/model';
import { pesanKode } from '../pesan';
import { Dialog } from './dialog';

// Laporkan hasil AI (#102): alasan dipilih, tulisan bebas boleh kosong, akibatnya disebut, dan selalu bisa dibatalkan.
// Pola: tombol pil untuk alasan ditambah satu kotak teks opsional (Open WebUI RateComment, gagasan saja).

const AKIBAT: Record<JenisHasil, string> = {
  topik: 'Topiknya keluar dari Learning List.',
  soal: 'Soalnya keluar dari bank dan tidak ditanyakan lagi.',
  polished: 'Catatan rapi ini disembunyikan lalu disusun ulang.',
  hubungan: 'Catatan gabungan ini dipisah, dan isinya tidak digabung lagi.',
  nilai: 'Nilai ini dihapus dan dinilai ulang sekali.',
};
const besar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function TombolLapor({ jenis, id, judul, tulisan = 'Laporkan' }: { jenis: JenisHasil; id: string; judul?: string; tulisan?: string }) {
  useLangganan();
  const { gudang } = useLayanan();
  const [buka, setBuka] = useState(false);
  if (gudang.sudahDilaporkan(jenis, id)) {
    return (
      <span class="lapor-sudah">
        <span class="redup">Dilaporkan</span>
        <button type="button" class="tautan" aria-label={`Batalkan laporan ${judul ?? ''}`.trim()} onClick={() => gudang.batalLapor(jenis, id)}>Batalkan</button>
      </span>
    );
  }
  return (
    <>
      <button type="button" class="tautan" onClick={() => setBuka(true)}>{tulisan}</button>
      {buka && <DialogLapor jenis={jenis} id={id} judul={judul} onTutup={() => setBuka(false)} />}
    </>
  );
}

function DialogLapor({ jenis, id, judul, onTutup }: { jenis: JenisHasil; id: string; judul?: string; onTutup: () => void }) {
  const { gudang } = useLayanan();
  const [masalah, setMasalah] = useState<string | null>(null);
  const [alasan, setAlasan] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  return (
    <Dialog judul={`Laporkan ${NAMA_JENIS_HASIL[jenis].toLowerCase()}`} onTutup={onTutup}>
      <form
        class="lapor-form"
        onSubmit={(e) => {
          e.preventDefault();
          const r = gudang.laporHasil(jenis, id, masalah, alasan);
          if (r) setGalat(pesanKode(r));
          else onTutup();
        }}
      >
        {judul && <p class="lapor-judul">{judul}</p>}
        <div role="group" aria-label="Apa yang salah?">
          <p class="lapor-tanya">Apa yang salah? <span class="redup">Boleh tidak dipilih.</span></p>
          <div class="chip-baris">
            {pilihanMasalah(jenis).map(([kode, label]) => (
              <button type="button" key={kode} class={masalah === kode ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={masalah === kode} onClick={() => setMasalah(masalah === kode ? null : kode)}>
                {besar(label)}
              </button>
            ))}
          </div>
        </div>
        <label for="lapor-alasan">Penjelasan (boleh kosong)</label>
        <textarea id="lapor-alasan" rows={3} maxLength={500} value={alasan} onInput={(e) => setAlasan((e.target as HTMLTextAreaElement).value)} />
        {galat && <p class="galat" role="alert">{galat}</p>}
        <p class="redup">{AKIBAT[jenis]} Bisa dibatalkan.</p>
        <div class="baris dialog-aksi">
          <button type="button" onClick={onTutup}>Batal</button>
          <button type="submit" class="utama">Laporkan</button>
        </div>
      </form>
    </Dialog>
  );
}
