import { useEffect, useState } from 'preact/hooks';
import { ambilSemangat, semangatTampil, type Semangat } from '../../inti/afirmasi';
import { useLangganan, useLayanan } from '../../inti/konteks';

// Penyemangat harian (#53): satu kalimat, sekali sehari, bisa ditutup, disembunyikan, atau dimatikan. Kosong selama belum ada yang diterbitkan.

let terakhir: Semangat | null = null;
/** Pernah ada kalimat di sesi ini (dipakai Lainnya untuk menampilkan sakelarnya). */
export const adaSemangat = (): boolean => terakhir !== null;

export function KartuSemangat() {
  useLangganan();
  const { gudang, api, penyinkron } = useLayanan();
  const [s, setS] = useState<Semangat | null>(terakhir);
  const a = gudang.data.semangat;
  const { terhubung } = penyinkron;
  const sembunyi = a.sembunyi.join(',');
  useEffect(() => {
    const token = gudang.tokenAktif;
    if (!token || !terhubung || a.mati) return;
    let hidup = true;
    ambilSemangat(api, token, a.sembunyi)
      .then((x) => {
        terakhir = x;
        if (hidup) setS(x);
      })
      .catch(() => undefined);
    return () => {
      hidup = false;
    };
  }, [terhubung, a.mati, sembunyi]);
  if (!s || !semangatTampil(s, a)) return null;
  return (
    <section class="semangat" aria-label="Penyemangat hari ini">
      <div class="semangat-kepala">
        <p>{s.teks}</p>
        <button type="button" class="tombol-ikon" aria-label="Tutup untuk hari ini" onClick={() => void gudang.aturSemangat({ ditutup: s.hari })}>×</button>
      </div>
      <div class="semangat-aksi">
        <button type="button" class="tautan" onClick={() => void gudang.aturSemangat({ sembunyi: [...a.sembunyi, s.id], ditutup: s.hari })}>Jangan tampilkan kalimat ini lagi</button>
        <button type="button" class="tautan" onClick={() => void gudang.aturSemangat({ mati: true })}>Matikan</button>
      </div>
    </section>
  );
}
