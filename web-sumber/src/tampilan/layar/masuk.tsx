import { useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { normalisasiNomor, nomorSah } from '../../inti/aturan';
import { useLayanan } from '../../inti/konteks';
import { pesanKode } from '../pesan';
import { TombolAndroid } from './android';

export function Masuk({ pesanAwal }: { pesanAwal: string | null }) {
  const { gudang, api } = useLayanan();
  const [nomor, setNomor] = useState('');
  const [kode, setKode] = useState('');
  const [tahap, setTahap] = useState<'nomor' | 'kode'>('nomor');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(pesanAwal);

  const terjemah = (e: unknown): string => {
    if (e instanceof GalatApi) {
      if (e.status === 429) {
        const s = e.ulangSetelahDetik;
        return s ? `Terlalu sering. Coba lagi dalam ${Math.ceil(s / 60)} menit.` : pesanKode('terlalu_sering');
      }
      if (e.kode === 'kode_salah') {
        const sisa = e.sisaPercobaan;
        return sisa !== null ? `Kode salah. Sisa percobaan: ${sisa}.` : pesanKode('kode_salah');
      }
      if (e.tidakTerhubung) return pesanKode('tidak_terhubung');
      return e.message || pesanKode(e.kode);
    }
    return pesanKode('galat_server');
  };

  const minta = async (ev: Event) => {
    ev.preventDefault();
    const n = normalisasiNomor(nomor);
    if (!nomorSah(n)) {
      setGalat('Nomor tidak sah. Tulis nomor WhatsApp dengan kode negara, mis. 62812xxxxxxx.');
      return;
    }
    setSibuk(true);
    setGalat(null);
    try {
      await api.otpMinta(n, gudang.data.device_id, 'Web');
      setNomor(n);
      setTahap('kode');
    } catch (e) {
      setGalat(terjemah(e));
    } finally {
      setSibuk(false);
    }
  };

  const periksa = async (ev: Event) => {
    ev.preventDefault();
    const k = kode.replace(/\s+/g, '');
    if (k === '') {
      setGalat('Tulis kode dari WhatsApp.');
      return;
    }
    setSibuk(true);
    setGalat(null);
    try {
      const h = await api.otpPeriksa(normalisasiNomor(nomor), gudang.data.device_id, k);
      await gudang.simpanSesi(h.token, h.akunId, h.zonaWaktu);
    } catch (e) {
      setGalat(terjemah(e));
      setSibuk(false);
    }
  };

  const verifikasi = tahap === 'kode';

  return (
    <div class="masuk-halaman">
      <main class="masuk">
        <header class="masuk-identitas">
          <h1 class="masuk-logo">Meowdiscens</h1>
          <p class="masuk-identitas-keterangan">Ruang kerja belajar dan pengelolaan pengetahuan.</p>
        </header>

        <section class="masuk-kartu" aria-labelledby="masuk-judul">
          <div class="masuk-tahap">
            <span>{verifikasi ? 'VERIFIKASI NOMOR' : 'AKSES AKUN'}</span>
            <span>{verifikasi ? 'LANGKAH 2 DARI 2' : 'LANGKAH 1 DARI 2'}</span>
          </div>
          <div class="masuk-progres" aria-hidden="true">
            <span class={verifikasi ? 'masuk-progres-isi masuk-progres-selesai' : 'masuk-progres-isi'} />
          </div>

          <h2 class="masuk-judul" id="masuk-judul">
            {verifikasi ? 'Verifikasi nomor WhatsApp' : 'Masuk ke Meowdiscens'}
          </h2>
          <p class="masuk-keterangan">
            {verifikasi
              ? `Kode sudah dikirim ke WhatsApp ${nomor}. Kode berlaku selama 10 menit.`
              : 'Gunakan nomor WhatsApp yang terdaftar untuk menerima kode masuk.'}
          </p>

          {gudang.titipan > 0 && (
            <p class="masuk-titipan" role="status">
              {gudang.titipan} kiriman yang belum terkirim masih tersimpan di peramban ini. Masuk dengan akun yang sama, dan semuanya dikirim sendiri.
            </p>
          )}
          {gudang.gagalSimpan && (
            <p class="masuk-titipan" role="alert">Peramban ini tidak bisa menyimpan. Tulisanmu hanya bertahan selama halaman terbuka.</p>
          )}

          {verifikasi ? (
            <form class="masuk-form" onSubmit={periksa} aria-busy={sibuk ? 'true' : 'false'}>
              <div class="masuk-field">
                <label class="masuk-label" for="kode">Kode verifikasi</label>
                <input
                  class="masuk-input masuk-input-kode"
                  id="kode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  value={kode}
                  aria-invalid={galat ? 'true' : undefined}
                  aria-describedby={galat ? 'masuk-kode-bantuan masuk-galat' : 'masuk-kode-bantuan'}
                  onInput={(e) => {
                    setKode((e.target as HTMLInputElement).value);
                    if (galat) setGalat(null);
                  }}
                />
                <p class="masuk-bantuan" id="masuk-kode-bantuan">Masukkan kode yang diterima. Kamu juga bisa menempelkan kode langsung.</p>
              </div>
              {galat && <p class="masuk-galat" id="masuk-galat" role="alert">{galat}</p>}
              <div class="masuk-aksi masuk-aksi-verifikasi">
                <button
                  type="button"
                  class="masuk-sekunder"
                  disabled={sibuk}
                  onClick={() => {
                    setTahap('nomor');
                    setKode('');
                    setGalat(null);
                  }}
                >
                  Ganti nomor
                </button>
                <button type="submit" class="utama masuk-submit" disabled={sibuk}>
                  {sibuk ? 'Memverifikasi...' : 'Masuk'}
                </button>
              </div>
            </form>
          ) : (
            <form class="masuk-form" onSubmit={minta} aria-busy={sibuk ? 'true' : 'false'}>
              <div class="masuk-field">
                <label class="masuk-label" for="nomor">Nomor WhatsApp</label>
                <input
                  class="masuk-input"
                  id="nomor"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder="62812xxxxxxx"
                  required
                  value={nomor}
                  aria-invalid={galat ? 'true' : undefined}
                  aria-describedby={galat ? 'masuk-nomor-bantuan masuk-galat' : 'masuk-nomor-bantuan'}
                  onInput={(e) => {
                    setNomor((e.target as HTMLInputElement).value);
                    if (galat) setGalat(null);
                  }}
                />
                <p class="masuk-bantuan" id="masuk-nomor-bantuan">Gunakan kode negara 62, tanpa tanda tambah. Contoh: 62812xxxxxxx.</p>
              </div>
              {galat && <p class="masuk-galat" id="masuk-galat" role="alert">{galat}</p>}
              <button type="submit" class="utama masuk-submit" disabled={sibuk}>
                {sibuk ? 'Meminta kode...' : 'Kirim kode masuk'}
              </button>
            </form>
          )}
        </section>

        <div class="masuk-android">
          <TombolAndroid />
        </div>
      </main>
    </div>
  );
}
