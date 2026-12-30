import { useEffect, useState } from 'preact/hooks';
import type { Perangkat } from '../../inti/api';
import { useLangganan, useLayanan } from '../../inti/konteks';
import type { Pengaturan } from '../../inti/model';
import type { LangkahTur } from '../../inti/tur';
import { pesanKode, waktuSingkat } from '../pesan';
import { TombolAndroid } from './android';
import { Dialog } from './dialog';
import { DaftarPanduan } from './panduan';
import { Reset } from './reset';
import { adaSemangat } from './semangat';

export function Lainnya({ tur, onUlangiTur, onBidang }: { tur: readonly LangkahTur[]; onUlangiTur: () => void; onBidang: () => void }) {
  useLangganan();
  const { gudang } = useLayanan();
  const p = gudang.data.pengaturan;
  const [info, setInfo] = useState<{ teks: string; gagal: boolean } | null>(null);
  return (
    <div class="pengaturan-layar">
      <header class="pengaturan-header">
        <h2 class="pengaturan-judul">Pengaturan</h2>
        <p class="pengaturan-pengantar">Atur cara Meowdiscens menampilkan pembelajaran.</p>
      </header>

      {/* Formulir dibentuk ulang saat pengaturan berubah dari perangkat lain, supaya isian lama tidak menimpanya. */}
      <Formulir
        key={JSON.stringify(p)}
        p={p}
        info={info}
        onBidang={onBidang}
        onSimpan={(baru) => {
          const r = gudang.ubahPengaturan(baru);
          setInfo(r === null ? { teks: 'Pengaturan tersimpan.', gagal: false } : { teks: pesanKode(r), gagal: true });
        }}
      />
      <Penyemangat />
      <DaftarPanduan semua={tur} onUlangi={onUlangiTur} />
      <Akun />
      <Reset />
      <Laporkan />

      <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-aplikasi">
        <div class="kotak-kepala pengaturan-kelompok-kepala">
          <p class="subjudul" id="pengaturan-aplikasi">Meowdiscens Android</p>
          <p class="pengaturan-keterangan">Gunakan Meowdiscens melalui perangkat Android.</p>
        </div>
        <div class="pengaturan-kartu pengaturan-aplikasi-kartu">
          <TombolAndroid />
        </div>
      </section>
    </div>
  );
}

function Sakelar({ id, nama, bantuan, nyala, tulisan, onUbah }: { id: string; nama: string; bantuan: string; nyala: boolean; tulisan: [nyala: string, mati: string]; onUbah: (x: boolean) => void }) {
  return (
    <div class="pengaturan-item pengaturan-item-toggle">
      <div class="pengaturan-item-teks">
        <label class="pengaturan-label" for={id}>{nama}</label>
        <p class="pengaturan-bantuan" id={`${id}-bantuan`}>{bantuan}</p>
      </div>
      <label class="pengaturan-toggle" for={id}>
        <input id={id} class="pengaturan-checkbox" type="checkbox" checked={nyala} aria-describedby={`${id}-bantuan`} onChange={(e) => onUbah((e.target as HTMLInputElement).checked)} />
        <span>{nyala ? tulisan[0] : tulisan[1]}</span>
      </label>
    </div>
  );
}

function Formulir({ p, info, onSimpan, onBidang }: { p: Pengaturan; info: { teks: string; gagal: boolean } | null; onSimpan: (baru: Pengaturan) => void; onBidang: () => void }) {
  const [jumlah, setJumlah] = useState(String(p.jumlah_tampil));
  const [fokus, setFokus] = useState(p.mode_fokus);
  const [izin, setIzin] = useState(p.izin_rangkuman);
  const [developer, setDeveloper] = useState(p.izin_developer);
  return (
    <form
      class="pengaturan-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSimpan({
          jumlah_tampil: Number.parseInt(jumlah, 10) || 0,
          mode_fokus: fokus,
          fokus_bidang: p.fokus_bidang,
          izin_rangkuman: izin,
          izin_developer: developer,
        });
      }}
    >
      <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-pembelajaran">
        <div class="kotak-kepala pengaturan-kelompok-kepala">
          <p class="subjudul" id="pengaturan-pembelajaran">Preferensi belajar</p>
          <p class="pengaturan-keterangan">Sesuaikan jumlah topik dan bidang yang ingin diprioritaskan.</p>
        </div>
        <div class="pengaturan-kartu">
          <div class="pengaturan-item">
            <div class="pengaturan-item-teks">
              <label class="pengaturan-label" for="jumlah">Jumlah topik tampil</label>
              <p class="pengaturan-bantuan" id="jumlah-bantuan">Berapa topik yang tampil di halaman Belajar, 1 sampai 50.</p>
            </div>
            <div class="pengaturan-item-kontrol pengaturan-kontrol-angka">
              <input
                id="jumlah"
                class="pengaturan-input-angka"
                type="number"
                min={1}
                max={50}
                value={jumlah}
                aria-describedby="jumlah-bantuan"
                onInput={(e) => setJumlah((e.target as HTMLInputElement).value)}
              />
              <span class="pengaturan-satuan">topik</span>
            </div>
          </div>
          <Sakelar id="focus-mode" nama="Focus Mode" bantuan="Prioritaskan topik dari bidang yang kamu tentukan." nyala={fokus} tulisan={['Aktif', 'Nonaktif']} onUbah={setFokus} />
          <div class="pengaturan-item">
            <div class="pengaturan-item-teks">
              <p class="pengaturan-label">Bidang fokus</p>
              <p class="pengaturan-bantuan">{p.fokus_bidang.length > 0 ? p.fokus_bidang.join(', ') : 'Belum ada yang dipilih.'}</p>
            </div>
            <div class="pengaturan-item-kontrol">
              <button type="button" class="kecil" onClick={onBidang}>Atur bidang</button>
            </div>
          </div>
        </div>
      </section>

      <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-privasi">
        <div class="kotak-kepala pengaturan-kelompok-kepala">
          <p class="subjudul" id="pengaturan-privasi">Yang keluar dari ruang belajarmu</p>
          <p class="pengaturan-keterangan">Keduanya mati sampai kamu menyalakannya.</p>
        </div>
        <div class="pengaturan-kartu">
          <Sakelar
            id="izin-rangkuman"
            nama="Izinkan rangkuman ke Cecilia"
            bantuan="Saat aktif, Cecilia menerima ringkasan topik dan bidang dari 7 hari terakhir, paling sering sekali sehari. Isi catatan, jawaban, dan nilai tidak disertakan."
            nyala={izin}
            tulisan={['Diizinkan', 'Tidak diizinkan']}
            onUbah={setIzin}
          />
          {p.izin_rangkuman && !izin && <p class="pengaturan-privasi">Rangkuman berikutnya berhenti dikirim. Yang sudah terkirim tidak ditarik kembali.</p>}
          <Sakelar
            id="izin-developer"
            nama="Izinkan developer melihat data"
            bantuan="Saat aktif, developer bisa membaca Learning List, Raw, Polished, Bidang, soal beserta penilaiannya, dan judul Bacaan serta Audio. Saat mati, yang terlihat hanya angkanya."
            nyala={developer}
            tulisan={['Diizinkan', 'Tidak diizinkan']}
            onUbah={setDeveloper}
          />
        </div>
      </section>

      <div class="pengaturan-simpan">
        <div class="pengaturan-simpan-info" role="status" aria-live="polite">
          {info && <p class={info.gagal ? 'pengaturan-simpan-galat' : ''}>{info.teks}</p>}
        </div>
        <button type="submit" class="utama pengaturan-tombol-simpan">Simpan pengaturan</button>
      </div>
    </form>
  );
}

/** Sakelar penyemangat (#53): hanya tampil bila memang ada kalimatnya, atau bila sudah pernah diatur. */
function Penyemangat() {
  const { gudang } = useLayanan();
  const a = gudang.data.semangat;
  if (!adaSemangat() && !a.mati && a.sembunyi.length === 0) return null;
  return (
    <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-semangat">
      <div class="kotak-kepala pengaturan-kelompok-kepala">
        <p class="subjudul" id="pengaturan-semangat">Penyemangat harian</p>
      </div>
      <div class="pengaturan-kartu">
        <Sakelar id="semangat" nama="Tampilkan penyemangat" bantuan="Satu kalimat di halaman Belajar, paling banyak sekali sehari. Berlaku di perangkat ini." nyala={!a.mati} tulisan={['Aktif', 'Nonaktif']} onUbah={(x) => void gudang.aturSemangat({ mati: !x })} />
        {a.sembunyi.length > 0 && (
          <button type="button" onClick={() => void gudang.aturSemangat({ sembunyi: [] })}>Tampilkan lagi {a.sembunyi.length} kalimat yang disembunyikan</button>
        )}
      </div>
    </section>
  );
}

/** Laporan bebas untuk developer; dibacanya di konsol. */
function Laporkan() {
  const { gudang } = useLayanan();
  const [buka, setBuka] = useState(false);
  const [teks, setTeks] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  const [terkirim, setTerkirim] = useState(false);
  return (
    <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-lapor">
      <div class="kotak-kepala pengaturan-kelompok-kepala">
        <p class="subjudul" id="pengaturan-lapor">Laporkan</p>
      </div>
      <div class="pengaturan-kartu">
        <div class="pengaturan-item">
          <div class="pengaturan-item-teks">
            <p class="pengaturan-label">Ada yang salah?</p>
            {terkirim && <p class="pengaturan-bantuan" role="status">Laporanmu dikirim ke developer.</p>}
          </div>
          <div class="pengaturan-item-kontrol">
            <button type="button" class="kecil" onClick={() => setBuka(true)}>Tulis laporan</button>
          </div>
        </div>
      </div>
      {buka && (
        <Dialog judul="Laporkan" onTutup={() => setBuka(false)}>
          <form
            class="lapor-form"
            onSubmit={(e) => {
              e.preventDefault();
              const r = gudang.laporkan(teks);
              if (r) {
                setGalat(pesanKode(r));
                return;
              }
              setTeks('');
              setGalat(null);
              setTerkirim(true);
              setBuka(false);
            }}
          >
            <label for="laporan-teks">Apa yang terjadi?</label>
            <textarea id="laporan-teks" rows={4} maxLength={500} value={teks} onInput={(e) => setTeks((e.target as HTMLTextAreaElement).value)} />
            {galat && <p class="galat" role="alert">{galat}</p>}
            <div class="baris dialog-aksi">
              <button type="button" onClick={() => setBuka(false)}>Batal</button>
              <button type="submit" class="utama">Kirim</button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

function Akun() {
  const { gudang, api, penyinkron } = useLayanan();
  const [daftar, setDaftar] = useState<Perangkat[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [tanya, setTanya] = useState(false);
  const [sibuk, setSibuk] = useState(false);

  const muat = () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setGalat(null);
    api.perangkat(token).then(setDaftar).catch(() => setGalat('Daftar perangkat belum bisa dimuat.'));
  };
  useEffect(muat, []);

  const keluarkan = (x: Perangkat) => {
    const token = gudang.tokenAktif;
    if (!token || !window.confirm(`Keluarkan ${x.nama}? Perangkat itu harus masuk lagi dengan kode baru.`)) return;
    api.cabutPerangkat(token, x.id).then(muat).catch(() => setGalat('Perangkat belum bisa dikeluarkan. Coba lagi.'));
  };
  const keluar = async (buang: boolean) => {
    setSibuk(true);
    const token = gudang.tokenAktif;
    penyinkron.berhenti();
    try {
      if (token) await api.keluar(token);
    } catch {
      /* tetap keluar di browser ini */
    }
    await gudang.akhiriSesi(buang);
  };
  const n = gudang.menunggu + gudang.data.ditolak.length;

  return (
    <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-akun">
      <div class="kotak-kepala pengaturan-kelompok-kepala">
        <p class="subjudul" id="pengaturan-akun">Perangkat yang masuk</p>
        <p class="pengaturan-keterangan">Keluarkan perangkat yang tidak kamu kenal atau tidak kamu pakai lagi.</p>
      </div>
      <div class="pengaturan-kartu pengaturan-akun-kartu">
        {daftar === null && !galat && <p class="redup">Memuat daftar perangkat</p>}
        {galat && (
          <p class="galat" role="alert">
            {galat} <button type="button" class="tautan" onClick={muat}>Coba lagi</button>
          </p>
        )}
        {daftar && (
          <ul class="perangkat">
            {daftar.map((x) => (
              <li key={x.id}>
                <div class="pengaturan-item-teks">
                  <strong class="pengaturan-label-teks">{x.nama}{x.ini ? ' (perangkat ini)' : ''}</strong>
                  <p class="pengaturan-bantuan">Terakhir dipakai {waktuSingkat(x.terakhir) || 'belum tercatat'} · masuk sejak {waktuSingkat(x.dibuat)}</p>
                </div>
                {!x.ini && <button type="button" onClick={() => keluarkan(x)}>Keluarkan</button>}
              </li>
            ))}
          </ul>
        )}
        <button type="button" class="pengaturan-tombol-keluar" onClick={() => (n > 0 ? setTanya(true) : void keluar(false))}>
          Keluar dari perangkat ini
        </button>
      </div>
      {tanya && (
        <Dialog judul="Masih ada yang belum terkirim" onTutup={() => setTanya(false)}>
          <p>{n} kiriman belum sampai ke server. Bila kamu keluar sekarang, kirimannya disimpan di peramban ini dan dikirim saat kamu masuk lagi.</p>
          <div class="dialog-pilihan">
            {gudang.menunggu > 0 && (
              <button
                type="button"
                class="utama"
                disabled={sibuk || penyinkron.sedang}
                onClick={() => void penyinkron.denyut().then(() => setTanya(gudang.menunggu + gudang.data.ditolak.length > 0))}
              >
                {penyinkron.sedang ? 'Mengirim' : 'Kirim dulu'}
              </button>
            )}
            <button type="button" disabled={sibuk} onClick={() => void keluar(false)}>Keluar, simpan di peramban ini</button>
            <button
              type="button"
              class="bahaya"
              disabled={sibuk}
              onClick={() => {
                if (window.confirm(`Hapus ${n} kiriman yang belum terkirim? Teksnya tidak tersimpan di tempat lain.`)) void keluar(true);
              }}
            >
              Keluar dan hapus dari peramban ini
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
