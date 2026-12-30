import { useEffect, useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { hitungKata } from '../../inti/aturan';
import { useLayanan } from '../../inti/konteks';
import { kalimatAi, pesanKode, waktuSingkat } from '../pesan';
import { KeadaanAi } from './keadaan';
import {
  BATAS_MANUAL_BYTE,
  formatUkuran,
  manual,
  materiMenunggu,
  NAMA_STATUS_MANUAL,
  ukuranByte,
  type MateriManual,
} from '../../inti/putaran19';

// Input Manual: materi panjang diproses menjadi topik, ditinjau, lalu ditambahkan ke Learning List.

const pesanGalat = (e: unknown, cadangan: string): string => {
  if (e instanceof GalatApi) {
    if (e.tidakTerhubung) return pesanKode('tidak_terhubung');
    if (e.status === 429) return 'Batas harian Input Manual tercapai (5 per hari). Coba lagi besok.';
    if (e.status === 413) return 'Materi terlalu besar (maksimal 1 MB).';
    return e.message;
  }
  return cadangan;
};

export function InputManual({ onTutup }: { onTutup: () => void }) {
  const { gudang, api } = useLayanan();
  const [daftar, setDaftar] = useState<MateriManual[] | null>(null);
  const [buka, setBuka] = useState<string | 'baru' | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [muatDaftar, setMuatDaftar] = useState(true);

  const muat = () => {
    const token = gudang.tokenAktif;
    if (!token) {
      setMuatDaftar(false);
      return;
    }
    setMuatDaftar(true);
    setGalat(null);
    manual
      .daftar(api, token)
      .then((hasil) => setDaftar(hasil))
      .catch((e: unknown) => setGalat(pesanGalat(e, 'Daftar materi belum bisa dimuat.')))
      .finally(() => setMuatDaftar(false));
  };
  useEffect(muat, []);

  if (buka !== null) {
    return (
      <LayarMateri
        id={buka === 'baru' ? null : buka}
        onKembali={() => {
          setBuka(null);
          muat();
        }}
      />
    );
  }

  return (
    <div class="manual-layar">
      <div class="manual-header">
        <div>
          <h2>Input Manual</h2>
          <p class="manual-keterangan">Ubah materi panjang menjadi topik-topik yang bisa kamu tinjau sebelum masuk ke Learning List.</p>
        </div>
        <button type="button" onClick={onTutup}>Kembali</button>
      </div>

      <section class="manual-ringkasan" aria-label="Ketentuan Input Manual">
        <div class="manual-ringkasan-item">
          <strong>1 MB</strong>
          <span>Batas ukuran per materi</span>
        </div>
        <div class="manual-ringkasan-item">
          <strong>5 kali</strong>
          <span>Batas pengiriman per hari</span>
        </div>
      </section>

      <div class="manual-daftar-kepala">
        <div>
          <p class="subjudul">Materi yang pernah dikirim</p>
          <p class="redup">Buka materi untuk melihat proses dan hasil pemecahan topiknya.</p>
        </div>
        <div class="manual-daftar-aksi">
          <button type="button" class="manual-tombol-baru utama" onClick={() => setBuka('baru')}>
            Tulis materi baru
          </button>
          <button type="button" class="manual-tombol-muat" onClick={muat} disabled={muatDaftar}>
            {muatDaftar ? 'Memuat...' : 'Muat ulang'}
          </button>
        </div>
      </div>

      {galat && <p class="manual-galat" role="alert">{galat}</p>}
      {muatDaftar && <p class="manual-status-muat" role="status">Memuat daftar materi...</p>}
      {!muatDaftar && daftar !== null && daftar.length === 0 && (
        <div class="manual-kosong">
          <strong>Belum ada materi.</strong>
          <p>Mulai dengan menempelkan materi yang ingin kamu pecah menjadi topik pembelajaran.</p>
          <button type="button" class="utama" onClick={() => setBuka('baru')}>Tulis materi pertama</button>
        </div>
      )}
      {daftar !== null && daftar.length > 0 && (
        <ul class="manual-daftar">
          {daftar.map((m) => (
            <li class="manual-daftar-item" key={m.id}>
              <button type="button" class="manual-daftar-tombol" onClick={() => setBuka(m.id)}>
                <span class="manual-daftar-kiri">
                  <span class={`manual-status manual-status-${m.status}`}>
                    {NAMA_STATUS_MANUAL[m.status] ?? m.status}
                  </span>
                  <span class="manual-ukuran">{formatUkuran(m.ukuran)}</span>
                </span>
                <span class="manual-tanggal">{waktuSingkat(m.dibuat)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Hitungan dari server yang berarti bagi pembaca; sisanya hanya untuk pemeriksaan. */
const NAMA_RINGKAS: readonly (readonly [string, string])[] = [
  ['baru', 'Baru'],
  ['sudah_ada', 'Sudah ada'],
  ['mirip', 'Mirip yang ada'],
  ['ganda', 'Ganda di materi ini'],
];

function LayarMateri({ id: idAwal, onKembali }: { id: string | null; onKembali: () => void }) {
  const { gudang, api, penyinkron } = useLayanan();
  const [teks, setTeks] = useState('');
  const [m, setM] = useState<MateriManual | null>(null);
  const [kirim, setKirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [pilih, setPilih] = useState<Set<number>>(new Set());
  const [info, setInfo] = useState<string | null>(null);
  const [muatDetail, setMuatDetail] = useState(Boolean(idAwal));
  const [membatalkan, setMembatalkan] = useState(false);
  const token = gudang.tokenAktif;
  const id = m?.id ?? idAwal;
  const menungguAi = m?.status === 'menunggu' || (penyinkron.terhubung && kalimatAi(api.ai) !== null);

  const terima = (x: MateriManual) => {
    setM(x);
    setPilih(new Set(x.topik.filter((t) => t.status === 'baru').map((t) => t.no)));
  };

  const ambilMateri = (materiId: string) => {
    if (!token) return;
    setMuatDetail(true);
    setGalat(null);
    manual
      .ambil(api, token, materiId)
      .then(terima)
      .catch((e: unknown) => setGalat(pesanGalat(e, 'Materi belum bisa dimuat.')))
      .finally(() => setMuatDetail(false));
  };

  useEffect(() => {
    if (!token || !idAwal) return;
    let aktif = true;
    setMuatDetail(true);
    manual
      .ambil(api, token, idAwal)
      .then((hasil) => {
        if (aktif) terima(hasil);
      })
      .catch((e: unknown) => {
        if (aktif) setGalat(pesanGalat(e, 'Materi belum bisa dimuat.'));
      })
      .finally(() => {
        if (aktif) setMuatDetail(false);
      });
    return () => {
      aktif = false;
    };
  }, []);

  // Perbarui status selama materi masih diproses. Jeda mengikuti perilaku yang sudah ada.
  useEffect(() => {
    if (!token || !m || !materiMenunggu(m)) return;
    const waktu = window.setTimeout(() => {
      manual.ambil(api, token, m.id).then(terima).catch(() => undefined);
    }, 6000);
    return () => window.clearTimeout(waktu);
  }, [m]);

  if (!token) return null;

  const ukuran = ukuranByte(teks);
  const kata = hitungKata(teks);
  const karakter = teks.length;
  const ukuranMaksimal = Math.min(ukuran, BATAS_MANUAL_BYTE);
  const lebihBesar = ukuran > BATAS_MANUAL_BYTE;

  if (!id) {
    return (
      <div class="manual-layar">
        <div class="manual-header">
          <div>
            <h2>Materi baru</h2>
            <p class="manual-keterangan">Tempel materi lengkap. AI memecahnya menjadi beberapa topik untuk kamu tinjau.</p>
          </div>
          <button type="button" onClick={onKembali}>Kembali</button>
        </div>

        <form
          class="manual-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (teks.trim() === '') return setGalat('Tulis isinya dulu.');
            if (ukuran > BATAS_MANUAL_BYTE) return setGalat('Materi terlalu besar (maksimal 1 MB).');
            setKirim(true);
            setGalat(null);
            manual
              .kirim(api, token, teks)
              .then(terima)
              .catch((e: unknown) => setGalat(pesanGalat(e, 'Materi belum terkirim.')))
              .finally(() => setKirim(false));
          }}
        >
          <label class="manual-label" for="materi-manual-teks">Isi materi</label>
          <p class="manual-petunjuk" id="materi-manual-petunjuk">
            Tempel teks dari dokumen atau sumber belajarmu. Batas ukuran satu materi adalah 1 MB.
          </p>
          <textarea
            id="materi-manual-teks"
            class="manual-area"
            rows={14}
            value={teks}
            placeholder="Tempel atau ketik materi lengkap di sini..."
            aria-describedby="materi-manual-petunjuk materi-manual-metrik materi-manual-ukuran"
            onInput={(e) => {
              setTeks((e.target as HTMLTextAreaElement).value);
              if (galat) setGalat(null);
            }}
          />

          <div class="manual-metrik" id="materi-manual-metrik">
            <div class="manual-metrik-item">
              <span>Kata</span>
              <strong>{kata.toLocaleString('id-ID')}</strong>
            </div>
            <div class="manual-metrik-item">
              <span>Karakter</span>
              <strong>{karakter.toLocaleString('id-ID')}</strong>
            </div>
            <div class="manual-metrik-item">
              <span>Ukuran materi</span>
              <strong class={lebihBesar ? 'manual-metrik-galat' : ''}>{formatUkuran(ukuran)}</strong>
            </div>
          </div>

          <div class="manual-ukuran" id="materi-manual-ukuran">
            <div class="manual-ukuran-kepala">
              <span>Penggunaan batas ukuran</span>
              <strong class={lebihBesar ? 'manual-metrik-galat' : ''}>{formatUkuran(ukuran)} / 1 MB</strong>
            </div>
            <progress
              class={lebihBesar ? 'manual-progress manual-progress-galat' : 'manual-progress'}
              max={BATAS_MANUAL_BYTE}
              value={ukuranMaksimal}
              aria-label="Penggunaan batas ukuran materi"
            />
            {lebihBesar && (
              <p class="manual-galat-kecil" role="alert">
                Materi melebihi batas sebesar {formatUkuran(ukuran - BATAS_MANUAL_BYTE)}. Kurangi ukuran sebelum mengirim.
              </p>
            )}
          </div>

          {galat && <p class="manual-galat" role="alert">{galat}</p>}
          <div class="manual-aksi">
            <button type="button" onClick={onKembali} disabled={kirim}>Batal</button>
            <button type="submit" class="utama" disabled={kirim || lebihBesar}>
              {kirim ? 'Mengirim materi...' : 'Kirim materi'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const ubahPilih = (no: number) =>
    setPilih((s) => {
      const baru = new Set(s);
      if (baru.has(no)) baru.delete(no);
      else baru.add(no);
      return baru;
    });
  const kategori = [...new Set((m?.topik ?? []).map((t) => t.kategori ?? 'Lainnya'))];
  const persenProses = m?.proses && m.proses.total > 0
    ? Math.min(100, Math.round((m.proses.selesai / m.proses.total) * 100))
    : null;

  if (!m) {
    return (
      <div class="manual-layar">
        <div class="manual-header">
          <div>
            <h2>Memuat materi</h2>
          </div>
          <button type="button" onClick={onKembali}>Kembali</button>
        </div>
        {galat && <p class="manual-galat" role="alert">{galat}</p>}
        {muatDetail ? (
          <p class="manual-status-muat" role="status">Mengambil status dan hasil materi...</p>
        ) : (
          <button type="button" onClick={() => ambilMateri(idAwal!)}>Coba muat lagi</button>
        )}
      </div>
    );
  }

  return (
    <div class="manual-layar">
      <div class="manual-header">
        <div>
          <h2>{NAMA_STATUS_MANUAL[m.status] ?? m.status}</h2>
          <p class="manual-keterangan">Materi {formatUkuran(m.ukuran)} · Dikirim {waktuSingkat(m.dibuat)}</p>
        </div>
        <button type="button" onClick={onKembali}>Kembali</button>
      </div>

      {galat && <p class="manual-galat" role="alert">{galat}</p>}
      {info && <p class="manual-sukses" role="status">{info}</p>}

      {materiMenunggu(m) && (
        <section class="manual-proses" aria-labelledby="manual-proses-judul">
          <div class="manual-proses-kepala">
            <span class="manual-status manual-status-proses">{menungguAi ? 'Menunggu AI' : 'Sedang dianalisis'}</span>
            {persenProses !== null && <strong>{persenProses}%</strong>}
          </div>
          <p class="subjudul" id="manual-proses-judul">{menungguAi ? 'Menunggu AI' : 'AI sedang membaca materimu'}</p>
          <KeadaanAi />
          {m.proses && m.proses.total > 0 ? (
            <>
              <p class="manual-petunjuk">{m.proses.selesai} dari {m.proses.total} bagian selesai.</p>
              <progress
                class="manual-progress"
                max={m.proses.total}
                value={Math.min(m.proses.selesai, m.proses.total)}
                aria-label="Kemajuan analisis materi"
              />
            </>
          ) : (
            <progress class="manual-progress" aria-label="Analisis materi sedang berlangsung" />
          )}
          <p class="manual-petunjuk">Status diperbarui otomatis. Kamu tidak perlu mengirim materi ini lagi.</p>
          <button
            type="button"
            class="manual-batal-proses"
            disabled={membatalkan}
            onClick={() => {
              if (!window.confirm('Batalkan analisis materi ini?')) return;
              setMembatalkan(true);
              manual
                .batal(api, token, m.id)
                .then(() => manual.ambil(api, token, m.id).then(terima))
                .catch((e: unknown) => setGalat(pesanGalat(e, 'Belum bisa dibatalkan.')))
                .finally(() => setMembatalkan(false));
            }}
          >
            {membatalkan ? 'Membatalkan...' : 'Batalkan analisis'}
          </button>
        </section>
      )}

      {m.status === 'siap' && (
        <>
          <section class="manual-hasil-ringkas">
            <div>
              <span>Topik ditemukan</span>
              <strong>{m.topik.length.toLocaleString('id-ID')}</strong>
            </div>
            <div>
              <span>Topik dipilih</span>
              <strong>{pilih.size.toLocaleString('id-ID')}</strong>
            </div>
            {NAMA_RINGKAS.filter(([k]) => Number(m.ringkas[k] ?? 0) > 0).map(([k, nama]) => (
              <div class="manual-hasil-tag" key={k}>
                <span>{nama}</span>
                <strong>{Number(m.ringkas[k]).toLocaleString('id-ID')}</strong>
              </div>
            ))}
          </section>
          {Number(m.ringkas['belum_terbaca'] ?? 0) > 0 && (
            <p class="peringatan manual-belum-terbaca" role="status">
              {m.ringkas['belum_terbaca']} bagian materi belum terbaca AI. Topik dari bagian itu belum ada di daftar; kirim lagi bagian itu bila perlu.
            </p>
          )}
          <p class="manual-petunjuk">Topik berstatus baru dipilih otomatis. Tinjau daftar ini dan sesuaikan pilihan sebelum menambahkannya.</p>

          {kategori.map((k) => {
            const butirKategori = m.topik.filter((t) => (t.kategori ?? 'Lainnya') === k);
            return (
              <section class="kartu" key={k}>
                <div class="kotak-kepala">
                  <p class="subjudul">{k}</p>
                  <span class="manual-jumlah">{butirKategori.length}</span>
                </div>
                <ul class="manual-topik-daftar">
                  {butirKategori.map((t) => (
                    <li class="manual-topik-item" key={t.no}>
                      <label class="topik-manual manual-topik-pilih">
                        <input type="checkbox" checked={pilih.has(t.no)} onChange={() => ubahPilih(t.no)} />
                        <span class="manual-topik-isi">
                          <span class="manual-topik-judul">{t.judul}</span>
                          {t.status === 'baru' ? (
                            <span class="manual-topik-status manual-topik-status-baru">Baru</span>
                          ) : (
                            <span class="manual-topik-status manual-topik-status-lain">
                              {t.status === 'mirip' ? `Mirip dengan: ${t.mirip_dengan ?? 'topik lain'}` : t.status}
                            </span>
                          )}
                          {t.deskripsi && <span class="manual-topik-deskripsi">{t.deskripsi}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          <div class="manual-tambah">
            <div class="manual-tambah-info">
              <strong>{pilih.size.toLocaleString('id-ID')} topik dipilih</strong>
              <span>Topik akan ditambahkan ke Learning List.</span>
            </div>
            <button
              type="button"
              class="utama"
              disabled={pilih.size === 0 || kirim}
              onClick={() => {
                setKirim(true);
                setGalat(null);
                manual
                  .tambahkan(api, token, m.id, [...pilih].sort((a, b) => a - b))
                  .then((r) => {
                    const n = typeof r['ditambahkan'] === 'number' ? r['ditambahkan'] : pilih.size;
                    setInfo(`${n} topik ditambahkan ke Learning List.`);
                    void penyinkron.sinkron();
                    return manual.ambil(api, token, m.id).then(terima);
                  })
                  .catch((e: unknown) => setGalat(pesanGalat(e, 'Topik belum bisa ditambahkan.')))
                  .finally(() => setKirim(false));
              }}
            >
              {kirim ? 'Menambahkan...' : 'Tambahkan ke Learning List'}
            </button>
          </div>
        </>
      )}

      {m.status === 'ditambahkan' && (
        <section class="manual-hasil-akhir manual-hasil-berhasil">
          <strong>Topik berhasil ditambahkan.</strong>
          <p>Materi ini sudah diproses dan topiknya masuk ke Learning List.</p>
        </section>
      )}
      {(m.status === 'batal' || m.status === 'gagal') && (
        <section class="manual-hasil-akhir">
          <strong>{m.status === 'batal' ? 'Analisis dibatalkan.' : 'Analisis tidak berhasil.'}</strong>
          <p>{m.status === 'batal' ? 'Materi ini tidak dilanjutkan.' : 'Kamu dapat kembali ke daftar materi dan mengirim materi baru.'}</p>
        </section>
      )}
    </div>
  );
}
