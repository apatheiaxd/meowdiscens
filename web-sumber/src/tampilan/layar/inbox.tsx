import { useState } from 'preact/hooks';
import { bacaLearningList } from '../../inti/paket';
import { useLangganan, useLayanan } from '../../inti/konteks';
import { pesanKode, waktuSingkat } from '../pesan';
import type { ItemInbox } from '../../inti/model';
import { Dialog } from './dialog';
import { Ikon } from './ikon';

// Inbox: pesan dari server. Catatan kerja AI ada di konsol; hasil yang keliru dilaporkan di tempat hasilnya tampil.
const PER_TAMPILAN = 30;
const terbaru = <T extends { waktu: string }>(x: readonly T[]): T[] => [...x].sort((a, b) => Date.parse(b.waktu) - Date.parse(a.waktu));

export function Inbox() {
  useLangganan();
  const { inbox } = useLayanan().gudang.data;
  return <DaftarPesan semua={inbox} belum={inbox.filter((x) => !x.dibaca).length} />;
}

function DaftarPesan({ semua, belum }: { semua: readonly ItemInbox[]; belum: number }) {
  const { gudang } = useLayanan();
  const [tampil, setTampil] = useState(PER_TAMPILAN);
  if (semua.length === 0) return <p class="kosong">Belum ada pesan.</p>;
  return (
    <>
      {belum > 1 && (
        <div class="baris">
          <span class="redup">{belum} belum dibaca</span>
          <button type="button" onClick={() => gudang.bacaSemuaInbox()}>Tandai semua dibaca</button>
        </div>
      )}
      <ul class="kartu-daftar">
        {terbaru(semua).slice(0, tampil).map((x) => (
          <Pesan key={x.id} x={x} />
        ))}
      </ul>
      {semua.length > tampil && <button type="button" class="penuh" onClick={() => setTampil(tampil + PER_TAMPILAN)}>Tampilkan lagi</button>}
    </>
  );
}

function Pesan({ x }: { x: ItemInbox }) {
  const { gudang } = useLayanan();
  const [terbuka, setTerbuka] = useState(false);
  const [menghapus, setMenghapus] = useState(false);
  return (
    <li class={x.dibaca ? 'kartu' : 'kartu belum-dibaca'}>
      <div class="baris-pesan">
        <button
          type="button"
          class="kepala-pesan"
          aria-expanded={terbuka}
          onClick={() => {
            setTerbuka(!terbuka);
            if (!x.dibaca) gudang.bacaInbox(x.id);
          }}
        >
          <strong>{x.judul}</strong>
          <span class="redup">{waktuSingkat(x.waktu)}</span>
        </button>
        <button type="button" class="tombol-ikon tombol-sampah" aria-label={`Hapus pesan ${x.judul}`} title="Hapus pesan" onClick={() => setMenghapus(true)}>
          <Ikon nama="sampah" />
        </button>
      </div>
      {terbuka && <p class="isi-pesan">{x.isi}</p>}
      {x.paket && x.paket.jenis === 'learning_list' && <TombolPaket x={x} />}
      {menghapus && <DialogHapusPesan x={x} onTutup={() => setMenghapus(false)} />}
    </li>
  );
}

function DialogHapusPesan({ x, onTutup }: { x: ItemInbox; onTutup: () => void }) {
  const { gudang } = useLayanan();
  return (
    <Dialog judul="Hapus pesan ini?" onTutup={onTutup}>
      <div class="lapor-form">
        <p class="lapor-judul">{x.judul}</p>
        {x.paket && !x.paketDitambahkan && <p class="redup">{x.paket.jumlah} butir di paket ini tidak akan masuk Learning List.</p>}
        <div class="baris dialog-aksi">
          <button type="button" onClick={onTutup}>Batal</button>
          <button type="button" class="bahaya" onClick={() => gudang.hapusInbox(x.id)}>Hapus</button>
        </div>
      </div>
    </Dialog>
  );
}

function TombolPaket({ x }: { x: ItemInbox }) {
  const { gudang, api } = useLayanan();
  const [sibuk, setSibuk] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  if (!x.paket) return null;
  const paket = x.paket;
  if (x.paketDitambahkan) return <p class="redup">{info ?? 'Paket sudah ditambahkan.'}</p>;

  const tambah = async () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    setSibuk(true);
    setInfo(null);
    try {
      const teks = await api.paket(token, paket.id);
      const { butir, dilewati } = bacaLearningList(teks);
      const dipakai = butir.filter((b) => !gudang.sudahDilaporkan('topik', `${paket.id}:${b.no}`));
      const dilaporkan = butir.length - dipakai.length;
      if (dipakai.length === 0) {
        setInfo(dilaporkan > 0 ? 'Semua topik di paket ini sudah kamu laporkan.' : 'Paket tidak memuat butir yang bisa dibaca.');
        return;
      }
      const { ok, tolak } = await gudang.tambahBanyakTopik(dipakai);
      await gudang.tandaiPaketDitambahkan(x.id);
      setInfo([`${ok} topik ditambahkan`, ...(tolak + dilewati > 0 ? [`${tolak + dilewati} dilewati`] : []), ...(dilaporkan > 0 ? [`${dilaporkan} yang kamu laporkan tidak ikut`] : [])].join(', ') + '.');
    } catch (e) {
      setInfo(e instanceof Error && e.message ? e.message : pesanKode('tidak_terhubung'));
    } finally {
      setSibuk(false);
    }
  };

  return (
    <div>
      <p class="redup">Paket Learning List, {paket.jumlah} butir.</p>
      <button type="button" class="utama" disabled={sibuk} onClick={() => void tambah()}>
        {sibuk ? 'Menambahkan' : 'Tambahkan ke Learning List'}
      </button>
      {info && <p role="status">{info}</p>}
    </div>
  );
}
