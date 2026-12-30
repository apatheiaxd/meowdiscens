import { useState } from 'preact/hooks';
import { useLangganan, useLayanan, useTabLain } from '../../inti/konteks';
import { jenisHasilSah, NAMA_JENIS_HASIL, pilihanMasalah } from '../../inti/masalah';
import type { ItemAntrean } from '../../inti/model';
import { pesanKode, waktuSingkat } from '../pesan';
import { KeadaanAi } from './keadaan';

const NAMA: Record<string, string> = {
  hasil_belajar: 'Hasil Belajar',
  selesai_topik: 'Topik selesai',
  tambah_topik: 'Topik baru',
  hapus_topik: 'Topik dihapus',
  pulihkan_topik: 'Topik dikembalikan',
  jawaban_assessment: 'Jawaban',
  baca_inbox: 'Baca Inbox',
  baca_inbox_semua: 'Tandai semua dibaca',
  ubah_pengaturan: 'Pengaturan',
  umpan_balik: 'Laporan',
  sesi_kuis: 'Sesi kuis',
  edit_polished: 'Ubah Polished',
  hapus_raw: 'Hapus Raw',
  lapor_hasil: 'Laporan hasil AI',
  batal_lapor: 'Batalkan laporan',
  isi_bidang: 'Deskripsi bidang',
  ubah_bidang: 'Ganti nama bidang',
  hapus_bidang: 'Hapus bidang',
  pulihkan_bidang: 'Pulihkan bidang',
};

/** Tulisan pengguna di dalam satu kiriman (utuh), atau keterangan singkatnya. */
function isiKiriman(i: ItemAntrean): string {
  if (i.jenis === 'isi_bidang') return String(i.isi['nama']);
  if (i.jenis === 'ubah_bidang') return `${i.isi['dari']} menjadi ${i.isi['jadi']}`;
  const t = i.isi['teks'] ?? i.isi['judul'] ?? i.isi['nama'];
  if (typeof t === 'string') return t;
  const jenis = String(i.isi['jenis'] ?? '');
  if (!jenisHasilSah(jenis)) return '';
  const masalah = pilihanMasalah(jenis).find(([k]) => k === i.isi['masalah'])?.[1];
  return [NAMA_JENIS_HASIL[jenis], masalah, i.isi['alasan']].filter((x) => typeof x === 'string' && x !== '').join(', ');
}
const ringkas = (s: string) => (s.length > 90 ? s.slice(0, 90) + '...' : s);

export function Kiriman() {
  useLangganan();
  const { gudang } = useLayanan();
  const [tampil, setTampil] = useState(10);
  const d = gudang.data;
  return (
    <div>
      <Sambungan />
      {d.ditolak.length > 0 && (
        <>
          <p class="subjudul bagian-judul">Tidak bisa dikirim ({d.ditolak.length})</p>
          <p class="redup">Teksnya masih ada di sini. Salin dulu bila masih diperlukan.</p>
          <ul class="kartu-daftar">
            {d.ditolak.map((x) => (
              <Ditolak key={x.item.id} item={x.item} sebab={x.pesan || pesanKode(x.kode)} />
            ))}
          </ul>
          <button
            type="button"
            class="jarak-atas"
            onClick={() => {
              if (window.confirm(`Hapus ${d.ditolak.length} kiriman ini? Teksnya tidak tersimpan di tempat lain.`)) void gudang.bersihkanDitolak();
            }}
          >
            Hapus semua dari daftar
          </button>
        </>
      )}

      <p class="subjudul bagian-judul">Menunggu ({d.antrean.length})</p>
      {d.antrean.length === 0 ? <p class="kosong">Tidak ada yang menunggu.</p> : (
        <ul class="kartu-daftar">
          {d.antrean.slice(0, 50).map((i) => (
            <li class="kartu" key={i.id}>
              <strong>{NAMA[i.jenis] ?? i.jenis}</strong> <span class="redup">{waktuSingkat(i.dibuat)}</span>
              <p class="redup">{ringkas(isiKiriman(i))}</p>
            </li>
          ))}
        </ul>
      )}
      {d.antrean.length > 50 && <p class="redup">Dan {d.antrean.length - 50} lagi.</p>}

      <p class="subjudul bagian-judul">Terkirim</p>
      {d.terkirim.length === 0 ? <p class="kosong">Belum ada riwayat.</p> : (
        <ul class="kartu-daftar">
          {d.terkirim.slice(0, tampil).map((x) => (
            <li class="kartu" key={x.item.id}>
              <strong>{NAMA[x.item.jenis] ?? x.item.jenis}</strong> <span class="redup">{waktuSingkat(x.waktu)}</span>
              <p class="redup">{ringkas(isiKiriman(x.item))}</p>
              {x.status === 'tidak_dipakai' && <p>Tidak dipakai: soal ini sudah dijawab dari perangkat lain.</p>}
            </li>
          ))}
        </ul>
      )}
      {d.terkirim.length > tampil && <button type="button" class="penuh" onClick={() => setTampil(tampil + 30)}>Tampilkan lagi</button>}
    </div>
  );
}

/** Keadaan sambungan dengan kalimat, bukan hanya titik berwarna. */
function Sambungan() {
  const { gudang, penyinkron: p } = useLayanan();
  const tabLain = useTabLain();
  const n = gudang.menunggu;
  const kalimat = !p.sudahCoba
    ? 'Menghubungkan ke server.'
    : !p.terhubung
      ? n > 0
        ? `Luring. ${n} kiriman tersimpan di perangkat ini dan berangkat sendiri saat tersambung.`
        : 'Luring. Kamu tetap bisa menulis; kirimannya menyusul saat tersambung.'
      : p.tertahan !== null && n > 0
        ? `Server belum menerima ${n} kiriman (${pesanKode(p.tertahan).replace(/\.$/, '')}). Dicoba lagi sendiri.`
        : p.tungguDetik !== null
          ? `Server meminta jeda. Dicoba lagi sesudah ${Math.ceil(p.tungguDetik / 60)} menit.`
          : n > 0
            ? `Tersambung. ${n} kiriman sedang dikirim.`
            : 'Tersambung. Semua sudah terkirim.';
  return (
    <section class="kartu kartu-isi sambungan" aria-label="Sambungan">
      <div class="baris">
        <p role="status">{kalimat}</p>
        <button type="button" disabled={p.sedang} onClick={() => void p.denyut()}>{p.sedang ? 'Mengirim' : n > 0 ? 'Kirim sekarang' : 'Periksa'}</button>
      </div>
      {gudang.gagalSimpan && <p class="galat">Peramban ini tidak bisa menyimpan. Jangan tutup halaman sebelum semuanya terkirim.</p>}
      {tabLain && <p class="redup">Meowdiscens terbuka di tab lain. Perubahan di kedua tab tetap tersimpan.</p>}
      <KeadaanAi />
    </section>
  );
}

function Ditolak({ item, sebab }: { item: ItemAntrean; sebab: string }) {
  const [info, setInfo] = useState<string | null>(null);
  const isi = isiKiriman(item);
  const salin = async () => {
    try {
      await navigator.clipboard.writeText(isi);
      setInfo('Tersalin.');
    } catch {
      setInfo('Belum bisa disalin otomatis. Buka teks lengkapnya, lalu salin sendiri.');
    }
  };
  return (
    <li class="kartu galat-kartu">
      <strong>{NAMA[item.jenis] ?? item.jenis}</strong> <span class="redup">{waktuSingkat(item.dibuat)}</span>
      <p>{sebab}</p>
      {isi.length > 0 && (
        <>
          <details class="lipat">
            <summary>{ringkas(isi)}</summary>
            <p class="isi-pesan">{isi}</p>
          </details>
          <button type="button" onClick={() => void salin()}>Salin teks</button>
        </>
      )}
      {info && <p class="redup" role="status">{info}</p>}
    </li>
  );
}
