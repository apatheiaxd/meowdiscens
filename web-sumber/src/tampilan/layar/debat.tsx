import { useEffect, useRef, useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { kalimatDebat, pesanKode, waktuSingkat } from '../pesan';
import { debat, FORMAT_DEBAT, hasilDebat, NAMA_PERAN, PILIHAN_DURASI, type FormatDebat, type SesiDebat } from '../../inti/putaran19';

// Debat melawan AI (sama dengan HP). Sisi pendukung membuka; kalah = menyerah
// atau dua giliran terlewat. Batas waktu menjawab berlaku untuk kedua pihak.

function pesanGalat(e: unknown): string {
  if (e instanceof GalatApi) {
    if (e.tidakTerhubung) return pesanKode('tidak_terhubung');
    if (e.status === 409) return 'Masih ada debat yang berjalan. Selesaikan dulu.';
    if (e.status === 429) return 'Batas debat hari ini tercapai (3 per hari). Coba lagi besok.';
    if (e.status === 503) return 'AI sedang tidak bisa berdebat. Coba lagi nanti.';
    if (e.status === 404) return 'Debat belum tersedia di server.';
    return e.message;
  }
  return 'Permintaan gagal.';
}

const jam = (d: number) => `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`;

export function Debat({ aktif }: { aktif: boolean }) {
  const { gudang, api } = useLayanan();
  const [sesi, setSesi] = useState<SesiDebat | null>(null);
  const [daftar, setDaftar] = useState<SesiDebat[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  const muat = () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    debat
      .daftar(api, token)
      .then(setDaftar)
      .catch((e: unknown) => setGalat(pesanGalat(e)));
  };
  useEffect(() => {
    if (aktif && daftar === null) muat();
  }, [aktif]);

  if (sesi)
    return (
      <Arena
        awal={sesi}
        onKembali={() => {
          setSesi(null);
          muat();
        }}
      />
    );
  const berjalan = (daftar ?? []).find((s) => s.status === 'berjalan');
  return (
    <div>
      {berjalan && (
        <p class="chip">
          Debat "{berjalan.mosi}" masih berjalan.{' '}
          <button type="button" class="tautan" onClick={() => setSesi(berjalan)}>Lanjutkan</button>
        </p>
      )}
      <FormMulai onMulai={setSesi} />
      {galat && <p class="galat" role="alert">{galat}</p>}
      {daftar && daftar.length > 0 && (
        <>
          <p class="subjudul bagian-judul">Debat sebelumnya</p>
          <ul class="kartu-daftar">
            {daftar.map((s) => (
              <li class="kartu" key={s.id}>
                <button type="button" class="kepala-pesan" onClick={() => setSesi(s)}>
                  <span>
                    <strong>{s.mosi}</strong>
                    <br />
                    <span class="redup">
                      {FORMAT_DEBAT[s.format].nama} · {NAMA_PERAN[s.peran_pengguna] ?? s.peran_pengguna} · {hasilDebat(s)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function FormMulai({ onMulai }: { onMulai: (s: SesiDebat) => void }) {
  useLangganan();
  const { gudang, api, penyinkron } = useLayanan();
  const [mosi, setMosi] = useState('');
  const [format, setFormat] = useState<FormatDebat>('pro_kontra');
  const [pendukung, setPendukung] = useState(true);
  const [durasi, setDurasi] = useState(180);
  const [kirim, setKirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const f = FORMAT_DEBAT[format];
  const sebab = penyinkron.terhubung ? kalimatDebat(api.ai) : penyinkron.sudahCoba ? 'Debat perlu tersambung ke server.' : null;
  return (
    <form
      class="kartu"
      onSubmit={(e) => {
        e.preventDefault();
        const token = gudang.tokenAktif;
        if (!token) return;
        if (mosi.trim().length < 5) return setGalat('Tulis mosi atau temanya dulu.');
        setKirim(true);
        setGalat(null);
        debat
          .mulai(api, token, { mosi, format, peran: pendukung ? f.pendukung : f.penentang, durasi_detik: durasi })
          .then(onMulai)
          .catch((x: unknown) => setGalat(pesanGalat(x)))
          .finally(() => setKirim(false));
      }}
    >
      <div class="kotak-kepala"><p class="subjudul">Debat baru</p></div>
      <label>Lawan debat</label>
      <div class="chip-baris">
        <button type="button" class="chip-pilih aktif" aria-pressed={true}>AI</button>
        <button type="button" class="chip-pilih" disabled>Pengguna lain (segera)</button>
      </div>
      <label for="debat-mosi">Mosi atau tema</label>
      <textarea id="debat-mosi" rows={2} value={mosi} onInput={(e) => setMosi((e.target as HTMLTextAreaElement).value)} />
      <label>Format</label>
      <div class="segmen" role="group" aria-label="Format">
        {(Object.keys(FORMAT_DEBAT) as FormatDebat[]).map((k) => (
          <button type="button" key={k} class={format === k ? 'aktif' : ''} onClick={() => setFormat(k)}>{FORMAT_DEBAT[k].nama}</button>
        ))}
      </div>
      <label>Peranmu</label>
      <div class="segmen" role="group" aria-label="Peran">
        <button type="button" class={pendukung ? 'aktif' : ''} onClick={() => setPendukung(true)}>{NAMA_PERAN[f.pendukung]} (membuka)</button>
        <button type="button" class={!pendukung ? 'aktif' : ''} onClick={() => setPendukung(false)}>{NAMA_PERAN[f.penentang]}</button>
      </div>
      <label>Durasi menjawab</label>
      <div class="chip-baris">
        {PILIHAN_DURASI.map(([d, nama]) => (
          <button type="button" key={d} class={durasi === d ? 'chip-pilih aktif' : 'chip-pilih'} onClick={() => setDurasi(d)}>{nama}</button>
        ))}
      </div>
      <p class="redup">Berlaku untukmu dan untuk AI.</p>
      {galat && <p class="galat" role="alert">{galat}</p>}
      {sebab && <p class="keadaan-ai" role="status">{sebab}</p>}
      <button type="submit" class="utama penuh" disabled={kirim || sebab !== null}>{kirim ? 'Memulai' : 'Mulai debat'}</button>
    </form>
  );
}

function Arena({ awal, onKembali }: { awal: SesiDebat; onKembali: () => void }) {
  const { gudang, api } = useLayanan();
  const [s, setS] = useState(awal);
  const [isi, setIsi] = useState('');
  const [kirim, setKirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [sisa, setSisa] = useState(-1);
  const ringkasanDicoba = useRef(false);
  const token = gudang.tokenAktif;
  const giliranPengguna = s.status === 'berjalan' && s.giliran_sekarang === 'pengguna';

  const jalankan = (f: () => Promise<SesiDebat>) => {
    if (kirim) return;
    setKirim(true);
    setGalat(null);
    f()
      .then((b) => {
        setS(b);
        setIsi('');
      })
      .catch((e: unknown) => setGalat(pesanGalat(e)))
      .finally(() => setKirim(false));
  };

  // Hitung mundur giliran pengguna; habis = lewati.
  useEffect(() => {
    if (!giliranPengguna || s.durasi_detik <= 0 || !token) {
      setSisa(-1);
      return;
    }
    const batas = s.batas_waktu ? Date.parse(s.batas_waktu) : Date.now() + s.durasi_detik * 1000;
    const hitung = () => Math.max(0, Math.min(s.durasi_detik, Math.round((batas - Date.now()) / 1000)));
    setSisa(hitung());
    const w = setInterval(() => {
      const n = hitung();
      setSisa(n);
      if (n === 0) {
        clearInterval(w);
        jalankan(() => debat.giliran(api, token, s.id, null));
      }
    }, 1000);
    return () => clearInterval(w);
  }, [s]);

  // Giliran AI: tanya tiap 3 detik (maks 30 kali). Ringkasan: ambil sekali lagi 5 detik sesudah selesai.
  useEffect(() => {
    if (!token) return;
    if (s.status === 'berjalan' && s.giliran_sekarang === 'cecilia' && !kirim) {
      const w = setTimeout(() => {
        debat.ambil(api, token, s.id).then(setS).catch((e: unknown) => setGalat(pesanGalat(e)));
      }, 3000);
      return () => clearTimeout(w);
    }
    if (s.status !== 'berjalan' && !s.ringkasan && !ringkasanDicoba.current) {
      ringkasanDicoba.current = true;
      const w = setTimeout(() => {
        debat.ambil(api, token, s.id).then(setS).catch(() => undefined);
      }, 5000);
      return () => clearTimeout(w);
    }
  }, [s, kirim]);

  if (!token) return null;
  return (
    <div>
      <div class="baris">
        <strong>{FORMAT_DEBAT[s.format].nama} · {NAMA_PERAN[s.peran_pengguna] ?? s.peran_pengguna}</strong>
        <span>
          {s.status === 'berjalan' && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Menyerah berarti kamu kalah dan debat berakhir.')) jalankan(() => debat.menyerah(api, token, s.id));
              }}
            >
              Menyerah
            </button>
          )}{' '}
          <button type="button" onClick={onKembali}>Kembali</button>
        </span>
      </div>
      <p class="pertanyaan"><strong>Mosi: {s.mosi}</strong></p>
      <div class="giliran-daftar">
        {s.giliran.map((g) => (
          <div key={g.no} class={g.pihak === 'pengguna' ? 'giliran pengguna' : 'giliran'}>
            <p class="redup">
              {g.pihak === 'pengguna' ? `Kamu (${NAMA_PERAN[s.peran_pengguna] ?? s.peran_pengguna})` : `AI (${NAMA_PERAN[s.peran_lawan] ?? s.peran_lawan})`}
              {g.waktu ? ` · ${waktuSingkat(g.waktu)}` : ''}
            </p>
            {g.terlewat ? <em class="redup">Giliran terlewat (waktu habis).</em> : g.teks}
          </div>
        ))}
        {s.status === 'berjalan' && s.giliran_sekarang === 'cecilia' && <p class="redup">AI sedang menyusun jawaban...</p>}
      </div>
      {s.status !== 'berjalan' && (
        <section class="kartu">
          <div class="kotak-kepala"><p class="subjudul">{hasilDebat(s)}</p></div>
          {s.ringkasan && <p class="isi-pesan">{s.ringkasan}</p>}
        </section>
      )}
      {galat && <p class="galat" role="alert">{galat}</p>}
      {giliranPengguna && (
        <form
          class="form-tulis"
          onSubmit={(e) => {
            e.preventDefault();
            const t = isi.trim();
            if (t) jalankan(() => debat.giliran(api, token, s.id, t));
          }}
        >
          {sisa >= 0 && <p class={sisa <= 15 ? 'galat kanan' : 'redup kanan'}>Sisa waktu {jam(sisa)}</p>}
          <textarea
            rows={4}
            value={isi}
            disabled={kirim}
            placeholder={s.giliran.length === 0 ? 'Pernyataan pembukamu' : 'Jawabanmu'}
            onInput={(e) => setIsi((e.target as HTMLTextAreaElement).value)}
          />
          <button type="submit" class="utama penuh" disabled={kirim || isi.trim() === ''}>{kirim ? 'Mengirim' : 'Kirim'}</button>
        </form>
      )}
    </div>
  );
}
