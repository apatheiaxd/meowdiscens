import { useState } from 'preact/hooks';
import { hitungKata, kunciBidang } from '../../inti/aturan';
import { antreanTopik, topikArsip, topikTampil } from '../../inti/antrean';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { namaAlasanHapus, pilihanHapus } from '../../inti/masalah';
import { pesanKode, waktuSingkat } from '../pesan';
import { Dialog } from './dialog';
import { Ikon } from './ikon';
import { InputManual } from './manual';
import { KartuSemangat } from './semangat';

export function Belajar() {
  useLangganan();
  const { gudang } = useLayanan();
  const d = gudang.data;
  const daftar = topikTampil(d.topik, d.pengaturan);
  const [bebas, setBebas] = useState(false);
  const [manual, setManual] = useState(false);
  const total = d.penghitung.completed_topics_total;
  if (manual) return <InputManual onTutup={() => setManual(false)} />;

  return (
    <div>
      <KartuSemangat />
      <div class="belajar-kepala">
        <p class="redup">{total} topik selesai</p>
        <span>
          <button type="button" class="tenang" onClick={() => setManual(true)}>Input Manual</button>
          <button type="button" class="utama" onClick={() => setBebas(true)}>Tulis Hasil Belajar</button>
        </span>
      </div>
      {bebas && (
        <FormTulis
          judul="Hasil Belajar bebas"
          tombol="Simpan"
          batal={() => setBebas(false)}
          kirim={(t) => {
            const r = gudang.tambahHasilBelajar(t);
            if (r === null) setBebas(false);
            return r;
          }}
        />
      )}
      <section class="kartu" aria-labelledby="belajar-daftar">
        <div class="kotak-kepala">
          <p class="subjudul" id="belajar-daftar">Learning List</p>
          {daftar.length > 0 && <p class="redup">{daftar.length} dari {antreanTopik(d.topik, d.pengaturan).length} topik</p>}
        </div>
        {daftar.length === 0 ? (
          <p class="kosong">Belum ada topik. Learning List akan muncul di sini.</p>
        ) : (
          <ul class="daftar-topik">
            {daftar.map((t) => <KartuTopik key={t.id} id={t.id} />)}
          </ul>
        )}
      </section>
      <HasilBelajarTerakhir />
      <Arsip />
    </div>
  );
}

const besar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ARSIP_TAMPIL = 50;

/** Topik yang dihapus dari Learning List, beserta alasannya (#135). Tertutup sampai dibuka. */
function Arsip() {
  const { gudang } = useLayanan();
  const semua = topikArsip(gudang.data.topik);
  if (semua.length === 0) return null;
  return (
    <section class="kartu arsip" aria-label="Arsip">
      <details>
        <summary class="kotak-kepala">
          <p class="subjudul">Arsip</p>
          <span class="redup">{semua.length} topik dihapus</span>
        </summary>
        <ul class="daftar-terakhir">
          {semua.slice(0, ARSIP_TAMPIL).map((t) => (
            <li key={t.id}>
              <p>{t.judul}</p>
              <p class="redup">
                {[besar(namaAlasanHapus(t.hapus_sebab) ?? 'tanpa alasan'), waktuSingkat(t.dihapus!)].join(' · ')}
              </p>
              {t.hapus_alasan && <p class="redup">"{t.hapus_alasan}"</p>}
            </li>
          ))}
          {semua.length > ARSIP_TAMPIL && <li><p class="redup">{ARSIP_TAMPIL} terbaru ditampilkan.</p></li>}
        </ul>
      </details>
    </section>
  );
}

/** Konfirmasi sekaligus alasan menghapus. Sesudah ini tidak ada Urungkan: topiknya pindah ke Arsip. */
function DialogHapus({ id, judul, onTutup }: { id: string; judul: string; onTutup: () => void }) {
  const { gudang } = useLayanan();
  const [masalah, setMasalah] = useState<string | null>(null);
  const [alasan, setAlasan] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  return (
    <Dialog judul="Hapus topik ini?" onTutup={onTutup}>
      <form
        class="lapor-form"
        onSubmit={(e) => {
          e.preventDefault();
          const r = gudang.hapusTopik(id, masalah, alasan);
          if (r) setGalat(pesanKode(r));
          else onTutup();
        }}
      >
        <p class="lapor-judul">{judul}</p>
        <div role="group" aria-label="Kenapa dihapus?">
          <p class="lapor-tanya">Kenapa dihapus?</p>
          <div class="chip-baris">
            {pilihanHapus().map(([kode, label]) => (
              <button
                type="button"
                key={kode}
                class={masalah === kode ? 'chip-pilih aktif' : 'chip-pilih'}
                aria-pressed={masalah === kode}
                onClick={() => {
                  setMasalah(kode);
                  setGalat(null);
                }}
              >
                {besar(label)}
              </button>
            ))}
          </div>
        </div>
        <label for="hapus-alasan">{masalah === 'lainnya' ? 'Alasannya' : 'Penjelasan (boleh kosong)'}</label>
        <textarea
          id="hapus-alasan"
          rows={2}
          maxLength={500}
          value={alasan}
          onInput={(e) => {
            setAlasan((e.target as HTMLTextAreaElement).value);
            setGalat(null);
          }}
        />
        {galat && <p class="galat" role="alert">{galat}</p>}
        <p class="redup">Topiknya pindah ke Arsip. Alasanmu dipakai AI saat menyusun Learning List berikutnya.</p>
        <div class="baris dialog-aksi">
          <button type="button" onClick={onTutup}>Batal</button>
          <button type="submit" class="bahaya">Hapus</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Status Hasil Belajar terakhir dari perangkat ini: menunggu, terkirim, atau ditolak. */
export function HasilBelajarTerakhir() {
  const { gudang } = useLayanan();
  const d = gudang.data;
  const jenis = new Set(['hasil_belajar', 'selesai_topik']);
  const semua = [
    ...d.antrean.filter((i) => jenis.has(i.jenis)).map((i) => ({ item: i, status: 'Menunggu dikirim', waktu: i.dibuat, galat: false })),
    ...d.ditolak.filter((x) => jenis.has(x.item.jenis)).map((x) => ({ item: x.item, status: `Ditolak: ${x.pesan || pesanKode(x.kode)}`, waktu: x.item.dibuat, galat: true })),
    ...d.terkirim.filter((x) => jenis.has(x.item.jenis)).map((x) => ({ item: x.item, status: 'Terkirim', waktu: x.waktu, galat: false })),
  ]
    .sort((a, b) => (a.waktu < b.waktu ? 1 : -1))
    .slice(0, 5);
  if (semua.length === 0) return null;
  return (
    <section class="kartu" aria-labelledby="belajar-terakhir">
      <div class="kotak-kepala"><p class="subjudul" id="belajar-terakhir">Hasil Belajar terakhir</p></div>
      <ul class="daftar-terakhir">
        {semua.map((x) => (
          <li key={x.item.id}>
            <p class={x.galat ? 'redup galat' : 'redup'}>{x.status} · {waktuSingkat(x.waktu)}</p>
            <p>{String(x.item.isi['teks'] ?? '').replace(/\s+/g, ' ').slice(0, 160)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function KartuTopik({ id }: { id: string }) {
  const { gudang } = useLayanan();
  const t = gudang.data.topik.find((e) => e.id === id);
  const [menulis, setMenulis] = useState(false);
  const [menghapus, setMenghapus] = useState(false);
  if (!t) return null;
  const tanya = t.judul.trim().endsWith('?'); // butir berbentuk pertanyaan sudah lengkap tanpa penjelasan
  const { mode_fokus, fokus_bidang } = gudang.data.pengaturan;
  const fokus = new Set(mode_fokus ? fokus_bidang.map(kunciBidang) : []);
  return (
    <li class="kartu-topik">
      <div class="topik-konten">
        <p class="subjudul topik-judul">{t.judul}</p>
        {!tanya && t.deskripsi && <p class="deskripsi topik-deskripsi">{t.deskripsi}</p>}
        {t.bidang.length > 0 && (
          <p class="topik-bidang" aria-label={`Bidang topik: ${t.bidang.join(', ')}`}>
            {t.bidang.map((b) => <span key={b} class={fokus.has(kunciBidang(b)) ? 'label label-fokus' : 'label'}>{b}</span>)}
          </p>
        )}
      </div>
      {!menulis && (
        <div class="topik-aksi">
          <button type="button" class="tombol-ikon tombol-sampah" aria-label={`Hapus ${t.judul} dari Learning List`} title="Hapus dari daftar" onClick={() => setMenghapus(true)}>
            <Ikon nama="sampah" />
          </button>
          <button type="button" class="kecil" aria-label={`Selesai, tulis Hasil Belajar untuk ${t.judul}`} onClick={() => setMenulis(true)}>Tulis hasil</button>
        </div>
      )}
      {menghapus && <DialogHapus id={t.id} judul={t.judul} onTutup={() => setMenghapus(false)} />}
      {menulis && (
        <div class="topik-form">
          <FormTulis
            judul="Hasil Belajar untuk topik ini"
            tombol="Selesaikan topik"
            batal={() => setMenulis(false)}
            kirim={(teks) => gudang.selesaikanTopik(t.id, teks)}
          />
        </div>
      )}
    </li>
  );
}

export function FormTulis(props: {
  judul: string;
  tombol: string;
  batal: () => void;
  kirim: (teks: string) => string | null;
}) {
  const [teks, setTeks] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  const kata = hitungKata(teks);
  return (
    <form
      class="form-tulis"
      onSubmit={(e) => {
        e.preventDefault();
        const r = props.kirim(teks);
        setGalat(r === null ? null : pesanKode(r));
      }}
    >
      <div class="form-tulis-kepala">
        <div>
          <p class="subjudul form-tulis-judul">{props.judul}</p>
          <p class="form-tulis-keterangan">Tulis dengan kata-katamu sendiri. Pendek pun tetap tersimpan.</p>
        </div>
      </div>
      <label class="form-tulis-label">
        <span class="form-tulis-label-teks">Hasil belajar</span>
        <textarea
          class="form-tulis-area"
          rows={6}
          value={teks}
          placeholder="Mulai tulis pemahaman atau catatanmu di sini..."
          onInput={(e) => {
            setTeks((e.target as HTMLTextAreaElement).value);
            if (galat) setGalat(null);
          }}
        />
      </label>
      <div class="form-tulis-info">
        <div class="form-tulis-metrik">
          <p class="form-tulis-hitung">
            <strong>{kata.toLocaleString('id-ID')}</strong>
            <span>kata</span>
          </p>
        </div>
        {kata > 0 && kata < 8 && <p class="form-tulis-batas">Di bawah 8 kata tersimpan, tetapi tidak dinilai.</p>}
      </div>
      {galat && <p class="form-tulis-galat" role="alert">{galat}</p>}
      <div class="form-tulis-aksi">
        <button type="button" onClick={props.batal}>Batal</button>
        <button type="submit" class="utama">{props.tombol}</button>
      </div>
    </form>
  );
}
