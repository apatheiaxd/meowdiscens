import { useEffect, useState } from 'preact/hooks';
import { GalatApi, type EntriRaw } from '../../inti/api';
import { grafDariJson } from '../../inti/graf';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { cariRuang, cariSemua, RUANG_CARI, type HasilCari, type Potongan, type RuangCari } from '../../inti/putaran19';
import { buangRawTersimpan, muatRaw } from '../../inti/riwayat';
import { pesanKode, waktuSingkat } from '../pesan';
import { FormTulis } from './belajar';
import { TombolLapor } from './lapor';
import { Nilai } from './raw';

// Pencarian (putaran 19, interaktif sejak web 0.2.3): topik lokal langsung tersaring;
// topik, Raw, dan Polished di server dicari dengan jeda ketik 300 ms. Hasil bisa langsung
// dikerjakan: topik diselesaikan tanpa menunggu giliran Learning List, Raw dilihat utuh atau
// dihapus, catatan Polished diubah.

const NAMA_RUANG: Record<RuangCari, string> = { topik: 'Topik', raw: 'Raw', polished: 'Polished' };

export function Cari({ awal = null }: { awal?: { cari: string } | null }) {
  useLangganan();
  const { gudang, api } = useLayanan();
  const [q, setQ] = useState('');
  const [hasil, setHasil] = useState<Record<RuangCari, { hasil: HasilCari[]; ada_lagi: boolean }> | null>(null);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [ruang, setRuang] = useState<RuangCari | null>(null);
  const k = q.trim();
  useEffect(() => {
    if (awal) setQ(awal.cari);
  }, [awal]);

  useEffect(() => {
    setRuang(null);
    if (k.length < 2) {
      setHasil(null);
      setGalat(null);
      setMuat(false);
      return;
    }
    // Hasil query sebelumnya tidak ditampilkan saat kata kunci baru sedang dicari.
    setHasil(null);
    setGalat(null);
    const token = gudang.tokenAktif;
    if (!token) return;
    let batal = false;
    const w = setTimeout(() => {
      setMuat(true);
      cariSemua(api, token, k)
        .then((h) => {
          if (!batal) {
            setHasil(h);
            setGalat(null);
          }
        })
        .catch((e: unknown) => {
          if (!batal) setGalat(e instanceof GalatApi ? (e.tidakTerhubung ? pesanKode('tidak_terhubung') : e.galatServer ? 'Pencarian di server belum bisa.' : e.message) : 'Pencarian di server belum bisa.');
        })
        .finally(() => {
          if (!batal) setMuat(false);
        });
    }, 300);
    return () => {
      batal = true;
      clearTimeout(w);
    };
  }, [k]);

  const kecil = k.toLowerCase();
  const statusTopikLokal = new Map<string, string>(gudang.data.topik.map((t): [string, string] => [t.id, t.status]));
  const cocokLokal = k === '' ? [] : gudang.data.topik.filter((t) => (t.status === 'antre' || t.status === 'selesai') && t.judul.toLowerCase().includes(kecil));
  // Pisahkan berdasarkan status SEBELUM membatasi jumlah hasil agar topik aktif diprioritaskan.
  const lokalBelumSelesai = cocokLokal.filter((t) => t.status !== 'selesai');
  const lokalSelesai = cocokLokal.filter((t) => t.status === 'selesai');
  const lokal = [...lokalBelumSelesai, ...lokalSelesai].slice(0, 20);
  const tampilBelumSelesai = lokal.filter((t) => t.status !== 'selesai');
  const tampilSelesai = lokal.filter((t) => t.status === 'selesai');
  const idLokal = new Set(lokal.map((t) => t.id));

  return (
    <div class="cari-layar">
      <div class="cari-kepala">
        <div class="cari-pengenal">
          <p class="redup">Temukan topik, catatan Raw, dan Polished.</p>
        </div>
        <label class="cari-kotak">
          <span class="cari-ikon" aria-hidden="true" />
          <span class="cari-sr">Cari topik, Raw, atau Polished</span>
          <input
            type="search"
            class="cari"
            placeholder="Cari topik, Raw, atau Polished..."
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
            autoFocus
          />
        </label>
      </div>
      {ruang !== null ? (
        <SatuRuang q={k} ruang={ruang} onKembali={() => setRuang(null)} />
      ) : (
        <>
          {lokal.length > 0 && (
            <section class="cari-bagian">
              <div class="cari-bagian-kepala">
                <p class="subjudul">Di Learning List</p>
                <span class="cari-jumlah">{lokal.length}</span>
              </div>
              {tampilBelumSelesai.length > 0 && (
                <div class="cari-kelompok">
                  <div class="cari-kelompok-kepala">
                    <p class="redup">Belum selesai</p>
                    <span class="cari-jumlah">{tampilBelumSelesai.length}</span>
                  </div>
                  <ul class="kartu-daftar">
                    {tampilBelumSelesai.map((t) => <KartuTopikCari key={t.id} id={t.id} />)}
                  </ul>
                </div>
              )}
              {tampilSelesai.length > 0 && (
                <div class="cari-kelompok cari-kelompok-selesai">
                  <div class="cari-kelompok-kepala">
                    <p class="redup">Sudah selesai</p>
                    <span class="cari-jumlah">{tampilSelesai.length}</span>
                  </div>
                  <ul class="kartu-daftar">
                    {tampilSelesai.map((t) => <KartuTopikCari key={t.id} id={t.id} />)}
                  </ul>
                </div>
              )}
            </section>
          )}
          {muat && <p class="cari-pesan" role="status" aria-live="polite">Mencari di semua sumber...</p>}
          {galat && <p class="galat" role="alert">{galat}</p>}
          {k.length > 0 && k.length < 2 && <p class="redup">Ketik minimal 2 karakter.</p>}
          {hasil &&
            RUANG_CARI.filter((r) => hasil[r].hasil.length > 0 || hasil[r].ada_lagi).map((r) => {
              // Topik yang sudah tampil di "Di Learning List" tidak diulang.
              const belumTampil = r === 'topik' ? hasil[r].hasil.filter((h) => !idLokal.has(h.id)) : hasil[r].hasil;
              const kelompok = r === 'topik' ? kelompokkanHasilTopik(belumTampil, statusTopikLokal) : null;
              const jumlah = kelompok ? kelompok.belumSelesai.length + kelompok.tidakDiketahui.length + kelompok.selesai.length : belumTampil.length;
              return (
                <section class="cari-bagian" key={r}>
                  <div class="cari-bagian-kepala">
                    <p class="subjudul">{NAMA_RUANG[r]}</p>
                    <span class="cari-jumlah">{jumlah}{hasil[r].ada_lagi ? '+' : ''}</span>
                  </div>
                  {jumlah === 0 ? (
                    <p class="redup">{r === 'topik' && hasil[r].hasil.length > 0 ? 'Semua hasil topik sudah tampil di Learning List.' : 'Tidak ada hasil.'}</p>
                  ) : r === 'topik' && kelompok ? (
                    <DaftarTopikServer kelompok={kelompok} />
                  ) : (
                    <ul class="kartu-daftar">
                      {belumTampil.map((h) => <KartuHasil key={h.id} h={h} />)}
                    </ul>
                  )}
                  {hasil[r].ada_lagi && (
                    <button type="button" class="tautan cari-lihat-semua" onClick={() => setRuang(r)}>Lihat semua di {NAMA_RUANG[r]}</button>
                  )}
                </section>
              );
            })}
          {k.length >= 2 && hasil && !muat && lokal.length === 0 && RUANG_CARI.every((r) => hasil[r].hasil.length === 0) && (
            <div class="cari-kosong">
              <strong>Tidak ada hasil yang cocok</strong>
              <p class="redup">Coba kata kunci lain atau periksa ejaan pencarian.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Status topik server dikelompokkan memakai status perangkat jika tersedia.
 * Topik yang belum tersinkron dipisahkan agar tidak keliru disebut belum selesai.
 */
function kelompokkanHasilTopik<T extends { id: string }>(daftar: T[], statusLokal: ReadonlyMap<string, string>) {
  const belumSelesai: T[] = [];
  const tidakDiketahui: T[] = [];
  const selesai: T[] = [];

  for (const item of daftar) {
    const status = statusLokal.get(item.id);
    if (status === 'selesai') selesai.push(item);
    else if (status === undefined) tidakDiketahui.push(item);
    else belumSelesai.push(item);
  }

  return { belumSelesai, tidakDiketahui, selesai };
}

type KelompokHasilTopik = {
  belumSelesai: HasilCari[];
  tidakDiketahui: HasilCari[];
  selesai: HasilCari[];
};

function DaftarTopikServer({ kelompok }: { kelompok: KelompokHasilTopik }) {
  return (
    <div class="cari-daftar-kelompok">
      {kelompok.belumSelesai.length > 0 && (
        <section class="cari-kelompok">
          <div class="cari-kelompok-kepala"><p class="redup">Belum selesai</p><span class="cari-jumlah">{kelompok.belumSelesai.length}</span></div>
          <ul class="kartu-daftar">{kelompok.belumSelesai.map((h) => <KartuHasil key={h.id} h={h} />)}</ul>
        </section>
      )}
      {kelompok.tidakDiketahui.length > 0 && (
        <section class="cari-kelompok">
          <div class="cari-kelompok-kepala"><p class="redup">Status belum tersedia di perangkat</p><span class="cari-jumlah">{kelompok.tidakDiketahui.length}</span></div>
          <ul class="kartu-daftar">{kelompok.tidakDiketahui.map((h) => <KartuHasil key={h.id} h={h} />)}</ul>
        </section>
      )}
      {kelompok.selesai.length > 0 && (
        <section class="cari-kelompok cari-kelompok-selesai">
          <div class="cari-kelompok-kepala"><p class="redup">Sudah selesai</p><span class="cari-jumlah">{kelompok.selesai.length}</span></div>
          <ul class="kartu-daftar">{kelompok.selesai.map((h) => <KartuHasil key={h.id} h={h} />)}</ul>
        </section>
      )}
    </div>
  );
}

function SatuRuang({ q, ruang, onKembali }: { q: string; ruang: RuangCari; onKembali: () => void }) {
  const { gudang, api } = useLayanan();
  const [hasil, setHasil] = useState<HasilCari[]>([]);
  const [kursor, setKursor] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const statusTopikLokal = new Map<string, string>(gudang.data.topik.map((t): [string, string] => [t.id, t.status]));
  const kelompok = ruang === 'topik' ? kelompokkanHasilTopik(hasil, statusTopikLokal) : null;
  const totalHasil = kelompok ? kelompok.belumSelesai.length + kelompok.tidakDiketahui.length + kelompok.selesai.length : hasil.length;
  const ambil = (k: string | null) => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setMuat(true);
    cariRuang(api, token, q, ruang, k)
      .then((r) => {
        setHasil((h) => (k === null ? r.hasil : [...h, ...r.hasil]));
        setKursor(r.kursor);
      })
      .catch(() => setGalat('Pencarian di server belum bisa.'))
      .finally(() => setMuat(false));
  };
  useEffect(() => {
    setHasil([]);
    setKursor(null);
    setGalat(null);
    ambil(null);
  }, [q, ruang]);
  return (
    <div>
      <div class="baris">
        <p class="subjudul">{NAMA_RUANG[ruang]}</p>
        <button type="button" onClick={onKembali}>Kembali</button>
      </div>
      {galat && <p class="galat" role="alert">{galat}</p>}
      {ruang === 'topik' && kelompok ? (
        <DaftarTopikServer kelompok={kelompok} />
      ) : (
        <ul class="kartu-daftar">
          {hasil.map((h) => <KartuHasil key={h.id} h={h} />)}
        </ul>
      )}
      {totalHasil === 0 && !muat && <p class="cari-kosong">Tidak ada hasil di ruang {NAMA_RUANG[ruang]}.</p>}
      {muat && <p class="cari-pesan" role="status">Memuat hasil...</p>}
      {kursor && <button type="button" class="penuh" disabled={muat} onClick={() => ambil(kursor)}>Muat lagi</button>}
    </div>
  );
}

function Sorot({ p }: { p: Potongan }) {
  return <>{p.map((x, i) => (x.tebal ? <strong key={i} class="tebal">{x.teks}</strong> : <span key={i}>{x.teks}</span>))}</>;
}

function KartuHasil({ h }: { h: HasilCari }) {
  if (h.ruang === 'topik') return <KartuTopikCari id={h.id} h={h} />;
  return (
    <li class="kartu hasil-cari">
      {h.judul_sorot.length > 0 && <p class="subjudul"><Sorot p={h.judul_sorot} /></p>}
      {h.potongan.length > 0 && <p class="isi-pesan"><Sorot p={h.potongan} /></p>}
      <p class="redup">
        {h.bidang.map((b) => <span class="label" key={b}>{b}</span>)}
        {waktuSingkat(h.waktu)}
      </p>
      {h.ruang === 'raw' && <AksiRaw id={h.id} />}
      {h.ruang === 'polished' && <AksiPolished id={h.id} />}
    </li>
  );
}

/** Topik hasil pencarian: bisa diselesaikan langsung, tanpa menunggu giliran tampil. */
function KartuTopikCari({ id, h }: { id: string; h?: HasilCari }) {
  const { gudang } = useLayanan();
  const t = gudang.data.topik.find((e) => e.id === id);
  const [menulis, setMenulis] = useState(false);
  return (
    <li class={t?.status === 'selesai' ? 'kartu hasil-cari topik-cari topik-cari-selesai' : 'kartu hasil-cari topik-cari'}>
      <p class="subjudul">{h && h.judul_sorot.length > 0 ? <Sorot p={h.judul_sorot} /> : t?.judul ?? id}</p>
      {h && h.potongan.length > 0 ? <p class="deskripsi"><Sorot p={h.potongan} /></p> : t?.deskripsi && <p class="deskripsi">{t.deskripsi}</p>}
      {(t?.bidang ?? h?.bidang ?? []).length > 0 && (
        <p class="bidang">
          {(t?.bidang ?? h?.bidang ?? []).map((b) => <span class="label" key={b}>{b}</span>)}
        </p>
      )}
      {!t ? (
        <p class="redup">Topik ini belum ada di perangkat ini. Tunggu sinkron, lalu cari lagi.</p>
      ) : t.status === 'selesai' ? (
        <p class="cari-status-selesai"><span aria-hidden="true">✓</span> Sudah selesai</p>
      ) : menulis ? (
        <FormTulis
          judul="Hasil Belajar untuk topik ini"
          tombol="Selesaikan topik"
          batal={() => setMenulis(false)}
          kirim={(teks) => {
            const r = gudang.selesaikanTopik(t.id, teks);
            if (r === null) setMenulis(false);
            return r;
          }}
        />
      ) : (
        <button type="button" onClick={() => setMenulis(true)}>Selesai, tulis Hasil Belajar</button>
      )}
    </li>
  );
}

/** Raw hasil pencarian: lihat isi utuh dengan nilainya, atau hapus. */
function AksiRaw({ id }: { id: string }) {
  const { gudang, api } = useLayanan();
  const [entri, setEntri] = useState<EntriRaw | null | undefined>(undefined);
  const [muat, setMuat] = useState(false);
  const [dihapus, setDihapus] = useState(false);
  if (dihapus) return <p class="redup">Dihapus. Akan hilang dari Raw setelah sinkron.</p>;
  const lihat = () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setMuat(true);
    muatRaw(api, token)
      .then((d) => setEntri(d.find((e) => e.id === id) ?? null))
      .catch(() => setEntri(null))
      .finally(() => setMuat(false));
  };
  return (
    <>
      {entri && (
        <div class="isi-utuh">
          <p class="isi-pesan">{entri.teks}</p>
          <Nilai e={entri} />
        </div>
      )}
      {entri === null && <p class="redup">Isi utuh belum bisa dimuat.</p>}
      <div class="baris aksi-hasil">
        {entri === undefined && (
          <button type="button" class="kecil" disabled={muat} onClick={lihat}>{muat ? 'Memuat' : 'Lihat utuh'}</button>
        )}
        <button
          type="button"
          class="kecil"
          onClick={() => {
            if (!window.confirm('Hapus entri ini? Catatan rapi dan soal yang hanya berasal darinya ikut dikeluarkan.')) return;
            gudang.hapusRaw(id);
            buangRawTersimpan(id);
            setDihapus(true);
          }}
        >
          Hapus
        </button>
      </div>
    </>
  );
}

/** Polished hasil pencarian: ubah catatan (isi utuh diambil dari graf POLISHED). */
function AksiPolished({ id }: { id: string }) {
  const { gudang, api, penyinkron } = useLayanan();
  const [teks, setTeks] = useState<string | null>(null);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [tersimpan, setTersimpan] = useState(false);
  const buka = () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setMuat(true);
    setGalat(null);
    api
      .graf(token, 'polished')
      .then((j) => {
        const s = grafDariJson(j).cari(id);
        if (s) setTeks(s.isi);
        else setGalat('Catatan ini tidak ditemukan di POLISHED.');
      })
      .catch(() => setGalat('Catatan belum bisa dimuat.'))
      .finally(() => setMuat(false));
  };
  if (teks === null)
    return (
      <>
        {tersimpan && <p class="redup">Perubahan tersimpan, terkirim saat sinkron.</p>}
        {galat && <p class="galat" role="alert">{galat}</p>}
        <div class="baris aksi-hasil">
          <button type="button" class="kecil" disabled={muat} onClick={buka}>{muat ? 'Memuat' : 'Ubah catatan'}</button>
          <TombolLapor jenis="polished" id={id} />
        </div>
      </>
    );
  return (
    <form
      class="form-tulis"
      onSubmit={(e) => {
        e.preventDefault();
        const r = gudang.editPolished(id, teks);
        if (r) return setGalat(pesanKode(r));
        setTeks(null);
        setTersimpan(true);
        void penyinkron.sinkron();
      }}
    >
      <textarea rows={8} value={teks} onInput={(e) => setTeks((e.target as HTMLTextAreaElement).value)} aria-label="Isi catatan" />
      {galat && <p class="galat" role="alert">{galat}</p>}
      <div class="baris">
        <button type="button" onClick={() => setTeks(null)}>Batal</button>
        <button type="submit" class="utama">Simpan</button>
      </div>
    </form>
  );
}
