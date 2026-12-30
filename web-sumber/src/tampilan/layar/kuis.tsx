import { useEffect, useRef, useState } from 'preact/hooks';
import { uuidV4 } from '../../inti/aturan';
import { bidangFokus, ejaanBidang } from '../../inti/bidang';
import { useLangganan, useLayanan } from '../../inti/konteks';
import {
  alasanKuisTakSah,
  benarKah,
  bidangKuis,
  durasiMs,
  formatDetik,
  formatDurasi,
  PENGATURAN_KUIS_AWAL,
  pilihSoalKuis,
  ringkasSesi,
  soalKuisTersedia,
  soalUlangan,
  type JawabanKuis,
  type PengaturanKuis,
  type SesiKuis,
} from '../../inti/kuis';
import { ambilRingkasKuis, ambilRiwayatKuis, type RiwayatSesiKuis } from '../../inti/putaran19';
import { waktuSingkat } from '../pesan';
import { TombolLapor } from './lapor';

// Kuis (putaran 19): semua di browser, berjalan luring; sesi dikirim sekali lewat antrean.
type Layar = 'blok' | 'atur' | 'main' | 'hasil' | 'riwayat';

let pengaturanTerakhir: PengaturanKuis | null = null;

export function Kuis({ onLayar }: { onLayar?: (penuh: boolean) => void }) {
  useLangganan();
  const { gudang, api, penyinkron } = useLayanan();
  const [layar, setLayarAsli] = useState<Layar>('blok');
  const [sesi, setSesi] = useState<SesiKuis | null>(null);
  const setLayar = (l: Layar) => {
    setLayarAsli(l);
    onLayar?.(l !== 'blok');
  };

  // Angka kuis dari semua perangkat; ditunda selama masih ada sesi di perangkat ini yang belum terkirim.
  const { terhubung } = penyinkron;
  const semuaTerkirim = !gudang.data.antrean.some((a) => a.jenis === 'sesi_kuis');
  useEffect(() => {
    const token = gudang.tokenAktif;
    if (!token || !terhubung || !semuaTerkirim) return;
    ambilRingkasKuis(api, token).then((r) => gudang.samakanStatKuis(r)).catch(() => undefined);
  }, [terhubung, semuaTerkirim]);

  const mulai = (p: PengaturanKuis): string | null => {
    const soal = pilihSoalKuis(gudang.data.soal, p, gudang.data.stat_kuis.per, bidangFokus(gudang.data.pengaturan));
    if (soal.length === 0) return 'Tidak ada soal kuis untuk pilihan ini.';
    pengaturanTerakhir = p;
    setSesi({ id: uuidV4(), mulai: Date.now(), selesai: null, pengaturan: p, jawaban: soal.map((s) => ({ soal: s, tampil: 0, pilihan_muncul: null, jawab_pada: null, pilihan: null })) });
    setLayar('main');
    return null;
  };

  if (layar === 'atur') return <AturKuis onBatal={() => setLayar('blok')} onMulai={mulai} />;
  if (layar === 'main' && sesi)
    return (
      <MainKuis
        sesi={sesi}
        onSelesai={(s) => {
          setSesi(s);
          void gudang.simpanSesiKuis(s);
          setLayar(s.jawaban.length > 0 ? 'hasil' : 'blok');
        }}
      />
    );
  if (layar === 'hasil' && sesi) return <HasilKuis sesi={sesi} onKembali={() => setLayar('blok')} onLagi={() => { if (mulai(sesi.pengaturan)) setLayar('atur'); }} />;
  if (layar === 'riwayat') return <RiwayatKuis onKembali={() => setLayar('blok')} />;

  const st = gudang.data.stat_kuis;
  const tersedia = soalKuisTersedia(gudang.data.soal).length;
  const ulangan = soalUlangan(gudang.data.soal).length;
  return (
    <section class="kartu kuis-blok">
      <div class="kotak-kepala">
        <p class="subjudul">Kuis</p>
        <button type="button" class="tautan" onClick={() => setLayar('riwayat')}>Riwayat</button>
      </div>
      <div class="statistik">
        <div><strong>{formatDetik(st.dijawab === 0 ? null : st.total_jawab_ms / st.dijawab)}</strong><span class="redup">Rata-rata menjawab</span></div>
        <div><strong>{st.benar} / {st.dijawab}</strong><span class="redup">Benar</span></div>
        <div><strong>{tersedia}</strong><span class="redup">Soal tersedia</span></div>
      </div>
      <button type="button" class="utama penuh" disabled={tersedia === 0} onClick={() => setLayar('atur')}>
        {tersedia === 0 ? 'Belum ada soal kuis' : 'Play'}
      </button>
      {ulangan > 0 && <p class="redup kuis-ulangan">{ulangan} soal waktunya diulang.</p>}
    </section>
  );
}

function AturKuis({ onBatal, onMulai }: { onBatal: () => void; onMulai: (p: PengaturanKuis) => string | null }) {
  const { gudang } = useLayanan();
  const ulangan = soalUlangan(gudang.data.soal).length;
  const p0 = pengaturanTerakhir ?? { ...PENGATURAN_KUIS_AWAL, mode: ulangan > 0 ? ('latihan' as const) : PENGATURAN_KUIS_AWAL.mode };
  const [baca, setBaca] = useState(String(p0.baca_dtk));
  const [jawab, setJawab] = useState(String(p0.jawab_dtk));
  const [jeda, setJeda] = useState(String(p0.jeda_dtk));
  const [mode, setMode] = useState(p0.mode);
  const [bidang, setBidang] = useState(p0.bidang);
  const [tanpaBatas, setTanpaBatas] = useState(p0.jumlah === null);
  const [jumlah, setJumlah] = useState(String(p0.jumlah ?? 10));
  const [galat, setGalat] = useState<string | null>(null);
  const daftarBidang = bidangKuis(gudang.data.soal);
  const n = (s: string) => (s.trim() === '' ? NaN : Number(s));

  const kirim = (e: Event) => {
    e.preventDefault();
    const p: PengaturanKuis = {
      baca_dtk: n(baca),
      jawab_dtk: n(jawab),
      jeda_dtk: n(jeda),
      mode,
      ...(mode === 'bidang' && bidang ? { bidang } : {}),
      jumlah: tanpaBatas ? null : n(jumlah),
    };
    setGalat(alasanKuisTakSah(p) ?? onMulai(p));
  };

  return (
    <form class="kartu" onSubmit={kirim}>
      <div class="kotak-kepala"><p class="subjudul">Atur kuis</p></div>
      <div class="segmen segmen-penuh" role="group" aria-label="Jenis kuis">
        {([['latihan', 'Latihan'], ['acak', 'Acak'], ['bidang', 'Bidang']] as const).map(([k, nama]) => (
          <button type="button" key={k} class={mode === k ? 'aktif' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>{nama}</button>
        ))}
      </div>
      <p class="redup">
        {mode === 'latihan'
          ? `${ulangan > 0 ? `${ulangan} soal yang waktunya diulang didahulukan` : 'Belum ada soal yang waktunya diulang'}, lalu bidang yang paling sering salah.`
          : mode === 'acak'
            ? 'Semua soal bergiliran, dari yang paling lama menunggu.'
            : 'Hanya soal dari satu bidang.'}
        {mode !== 'bidang' && bidangFokus(gudang.data.pengaturan).size > 0 && ' Bidang yang kamu fokuskan paling depan.'}
      </p>
      {mode === 'bidang' &&
        (daftarBidang.length === 0 ? (
          <p class="redup">Soal kuis belum punya bidang.</p>
        ) : (
          <div class="chip-baris">
            {daftarBidang.map((b) => (
              <button type="button" key={b.bidang} class={bidang === b.bidang ? 'chip-pilih aktif' : 'chip-pilih'} aria-pressed={bidang === b.bidang} onClick={() => setBidang(b.bidang)}>
                {ejaanBidang(gudang.data, b.bidang)} ({b.jumlah})
              </button>
            ))}
          </div>
        ))}
      <label for="kuis-baca">Waktu baca (detik)</label>
      <input id="kuis-baca" type="number" min={0} max={60} value={baca} onInput={(e) => setBaca((e.target as HTMLInputElement).value)} />
      <p class="redup">0 sampai 60. Pilihan jawaban belum tampil.</p>
      <label for="kuis-jawab">Waktu jawab (detik)</label>
      <input id="kuis-jawab" type="number" min={1} max={300} value={jawab} onInput={(e) => setJawab((e.target as HTMLInputElement).value)} />
      <label for="kuis-jeda">Jeda antarsoal (detik)</label>
      <input id="kuis-jeda" type="number" min={0} max={60} value={jeda} onInput={(e) => setJeda((e.target as HTMLInputElement).value)} />
      <label class="centang">
        <input type="checkbox" checked={tanpaBatas} onChange={(e) => setTanpaBatas((e.target as HTMLInputElement).checked)} />
        Tanpa batas jumlah
      </label>
      {!tanpaBatas && (
        <>
          <label for="kuis-jumlah">Jumlah soal</label>
          <input id="kuis-jumlah" type="number" min={1} max={500} value={jumlah} onInput={(e) => setJumlah((e.target as HTMLInputElement).value)} />
        </>
      )}
      {galat && <p class="galat" role="alert">{galat}</p>}
      <div class="baris jarak-atas">
        <button type="button" onClick={onBatal}>Batal</button>
        <button type="submit" class="utama">Mulai</button>
      </div>
    </form>
  );
}

type Fase = 'baca' | 'jawab' | 'jeda';

function MainKuis({ sesi, onSelesai }: { sesi: SesiKuis; onSelesai: (s: SesiKuis) => void }) {
  const { gudang } = useLayanan();
  const p = sesi.pengaturan;
  const keadaan = useRef({ i: 0, fase: 'baca' as Fase, mulaiFase: 0, ditampilkan: [] as JawabanKuis[], selesai: false });
  const [, gambar] = useState(0);

  const akhiri = () => {
    const k = keadaan.current;
    if (k.selesai) return;
    k.selesai = true;
    onSelesai({ ...sesi, selesai: Date.now(), jawaban: k.ditampilkan });
  };

  const masukSoal = (i: number) => {
    const k = keadaan.current;
    if (i >= sesi.jawaban.length) return akhiri();
    const t = Date.now();
    const j: JawabanKuis = { ...sesi.jawaban[i], tampil: t };
    k.ditampilkan.push(j);
    k.i = i;
    k.mulaiFase = t;
    k.fase = p.baca_dtk > 0 ? 'baca' : 'jawab';
    if (k.fase === 'jawab') j.pilihan_muncul = t;
  };

  const keJeda = () => {
    const k = keadaan.current;
    k.fase = 'jeda';
    k.mulaiFase = Date.now();
    if (p.jeda_dtk === 0) masukSoal(k.i + 1);
  };

  useEffect(() => {
    masukSoal(0);
    gambar((n) => n + 1);
    const w = setInterval(() => {
      const k = keadaan.current;
      if (k.selesai) return;
      const t = Date.now();
      const lewat = t - k.mulaiFase;
      const j = k.ditampilkan[k.ditampilkan.length - 1];
      if (k.fase === 'baca' && lewat >= p.baca_dtk * 1000) {
        k.fase = 'jawab';
        k.mulaiFase = t;
        j.pilihan_muncul = t;
      } else if (k.fase === 'jawab' && lewat >= p.jawab_dtk * 1000) {
        keJeda();
      } else if (k.fase === 'jeda' && lewat >= p.jeda_dtk * 1000) {
        masukSoal(k.i + 1);
      }
      gambar((n) => n + 1);
    }, 100);
    return () => clearInterval(w);
  }, []);

  const k = keadaan.current;
  const j = k.ditampilkan[k.ditampilkan.length - 1];
  if (!j) return null;
  const batas = (k.fase === 'baca' ? p.baca_dtk : k.fase === 'jawab' ? p.jawab_dtk : p.jeda_dtk) * 1000;
  const sisa = Math.max(0, batas - (Date.now() - k.mulaiFase));
  const pilih = (h: string) => {
    if (k.fase !== 'jawab' || j.pilihan !== null) return;
    j.pilihan = h;
    j.jawab_pada = Date.now();
    keJeda();
    gambar((n) => n + 1);
  };

  return (
    <div class="kartu kartu-isi kuis-main">
      <div class="baris">
        <strong>Soal {k.i + 1} dari {sesi.jawaban.length}</strong>
        <button type="button" onClick={akhiri}>Berhenti</button>
      </div>
      {/* Hanya fasenya yang dibacakan pembaca layar; hitungan mundur berubah tiap detik. */}
      <p class="redup">
        <span aria-live="polite">{k.fase === 'baca' ? 'Baca soalnya' : k.fase === 'jawab' ? 'Pilih jawaban' : j.pilihan === null ? 'Waktu habis' : benarKah(j) ? 'Benar' : `Salah, jawabannya ${j.soal.kunci}`}</span>
        {k.fase !== 'jeda' && ` · ${Math.ceil(sisa / 1000)} dtk`}
      </p>
      <progress class="bilah-waktu" max={Math.max(batas, 1)} value={sisa} aria-label="Sisa waktu" />
      <p class="label">{[j.soal.jenis_nama ?? 'Kuis', ejaanBidang(gudang.data, j.soal.bidang), j.soal.ulangan ? 'Ulangan' : ''].filter(Boolean).join(' · ')}</p>
      <p class="pertanyaan kuis-soal">{j.soal.pertanyaan}</p>
      {k.fase !== 'baca' && (
        <div class="pilihan-kuis">
          {Object.entries(j.soal.pilihan ?? {}).map(([h, isi]) => (
            <button
              type="button"
              key={h}
              class={k.fase !== 'jeda' ? '' : h === j.soal.kunci ? 'betul' : j.pilihan === h ? 'keliru' : ''}
              disabled={k.fase !== 'jawab' && j.pilihan !== h && h !== j.soal.kunci}
              onClick={() => pilih(h)}
            >
              {h}. {isi}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HasilKuis({ sesi, onKembali, onLagi }: { sesi: SesiKuis; onKembali: () => void; onLagi: () => void }) {
  const r = ringkasSesi(sesi);
  return (
    <div>
      <section class="kartu">
        <div class="kotak-kepala"><p class="subjudul">{r.benar} benar dari {r.dijawab} dijawab</p></div>
        <p class="redup">Ditampilkan {r.ditampilkan} · salah {r.salah} · tidak dijawab {r.tidak_dijawab}</p>
        <p class="redup">Total waktu {formatDurasi(r.total_ms)} · rata-rata menjawab {formatDetik(r.rata_jawab_ms)}</p>
        {r.salah > 0 && <p>Yang salah ditanyakan lagi besok.</p>}
      </section>
      <ul class="kartu-daftar jarak-atas">
        {sesi.jawaban.map((j, i) => {
          const b = benarKah(j);
          return (
            <li class="kartu" key={j.soal.id}>
              <p class="pertanyaan"><strong>{i + 1}. {j.soal.pertanyaan}</strong></p>
              <p>{j.pilihan !== null ? `Dipilih ${j.pilihan}. ${j.soal.pilihan?.[j.pilihan] ?? ''}` : 'Tidak dijawab'}</p>
              <p>Kunci {j.soal.kunci}. {j.soal.pilihan?.[j.soal.kunci ?? ''] ?? ''}</p>
              <div class="baris">
                <span class={b === true ? 'benar' : 'salah'}>{b === null ? 'Waktu habis' : b ? 'Benar' : 'Salah'}</span>
                <span class="redup">{formatDetik(durasiMs(j))}</span>
                <TombolLapor jenis="soal" id={j.soal.id} judul={j.soal.pertanyaan} tulisan="Laporkan soal" />
              </div>
            </li>
          );
        })}
      </ul>
      <div class="baris jarak-atas">
        <button type="button" onClick={onKembali}>Back</button>
        <button type="button" class="utama" onClick={onLagi}>Again</button>
      </div>
    </div>
  );
}

function RiwayatKuis({ onKembali }: { onKembali: () => void }) {
  const { gudang, api } = useLayanan();
  const [sesi, setSesi] = useState<RiwayatSesiKuis[]>([]);
  const [kursor, setKursor] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [habis, setHabis] = useState(false);

  const ambil = (k: string | null) => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setMuat(true);
    setGalat(null);
    ambilRiwayatKuis(api, token, k)
      .then((r) => {
        setSesi((s) => (k === null ? r.sesi : [...s, ...r.sesi]));
        setKursor(r.kursor);
        setHabis(r.kursor === null);
      })
      .catch(() => setGalat('Riwayat kuis belum bisa dimuat. Periksa sambungan.'))
      .finally(() => setMuat(false));
  };
  useEffect(() => ambil(null), []);

  return (
    <div>
      <div class="baris">
        <p class="subjudul">Riwayat kuis</p>
        <button type="button" onClick={onKembali}>Kembali</button>
      </div>
      {galat && <p class="galat" role="alert">{galat}</p>}
      {!muat && sesi.length === 0 && !galat && <p class="kosong">Belum ada sesi kuis yang tercatat di server.</p>}
      <ul class="kartu-daftar">
        {sesi.map((s) => (
          <li class="kartu" key={s.id}>
            <details>
              <summary>
                <strong>{s.benar} benar dari {s.dijawab} dijawab</strong>{' '}
                <span class="redup">
                  {waktuSingkat(s.mulai)} · {formatDurasi(s.total_ms)} · rata-rata {formatDetik(s.rata_jawab_ms)}
                </span>
              </summary>
              <ul class="daftar-rinci">
                {s.soal.map((q) => (
                  <li key={q.no}>
                    {q.no}. {q.pertanyaan}
                    <br />
                    <span class="redup">
                      {q.dipilih === null ? 'Tidak dijawab' : `Dipilih ${q.dipilih}`} · kunci {q.kunci ?? '-'} ·{' '}
                      {q.benar === null ? 'waktu habis' : q.benar ? 'benar' : 'salah'} · {formatDetik(q.durasi_ms)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {!habis && kursor && (
        <button type="button" class="penuh" disabled={muat} onClick={() => ambil(kursor)}>Muat lagi</button>
      )}
    </div>
  );
}
