import { useEffect, useState } from 'preact/hooks';
import { GalatApi } from '../../inti/api';
import { useLayanan } from '../../inti/konteks';
import { batalkanReset, jalankanReset, kataCocok, muatReset, ukuranTeks, type BagianReset, type BatalReset, type BerkasReset, type Hilang, type KeadaanReset } from '../../inti/reset';
import { waktuSingkat } from '../pesan';
import { Dialog } from './dialog';

const jumlah = (n: number) => n.toLocaleString('id-ID');
const pesan = (e: unknown) => (e instanceof GalatApi ? e.message : 'Belum bisa dijalankan. Coba lagi.');
const ringkas = (h: readonly Hilang[]) => h.filter((x) => x.n > 0).slice(0, 2).map((x) => `${jumlah(x.n)} ${x.nama[0].toLowerCase()}${x.nama.slice(1)}`).join(', ');

/** Reset tiap bagian data. Yang akan hilang dihitung server lebih dulu, dan bisa dibatalkan dari sini juga. */
export function Reset() {
  const { gudang, api, penyinkron } = useLayanan();
  const [d, setD] = useState<KeadaanReset | null>(null);
  const [pilih, setPilih] = useState<BagianReset | null>(null);
  const [kembali, setKembali] = useState<BatalReset | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [info, setInfo] = useState<{ teks: string; gagal: boolean } | null>(null);

  const muat = async () => {
    const token = gudang.tokenAktif;
    if (!token) return;
    try {
      setD(await muatReset(api, token));
    } catch (e) {
      setInfo({ teks: pesan(e), gagal: true });
    }
  };
  useEffect(() => void muat(), []);

  /** Kiriman yang masih di perangkat dikirim dulu, supaya tulisan lama tidak datang lagi sesudah direset. */
  const kerjakan = async (jalan: (token: string) => Promise<unknown>, beres: string) => {
    const token = gudang.tokenAktif;
    if (!token || sibuk) return;
    setSibuk(true);
    setInfo(null);
    try {
      if (gudang.menunggu > 0) await penyinkron.denyut();
      if (gudang.menunggu > 0) {
        setInfo({ teks: `${jumlah(gudang.menunggu)} kiriman belum sampai ke server. Coba lagi sesudah terkirim.`, gagal: true });
        return;
      }
      await jalan(token);
      setInfo({ teks: beres, gagal: false });
      await penyinkron.denyut();
      await muat();
    } catch (e) {
      setInfo({ teks: pesan(e), gagal: true });
    } finally {
      setSibuk(false);
      setPilih(null);
      setKembali(null);
    }
  };

  return (
    <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-reset">
      <div class="kotak-kepala pengaturan-kelompok-kepala">
        <p class="subjudul" id="pengaturan-reset">Reset</p>
        <p class="pengaturan-keterangan">Membersihkan data. Bisa dibatalkan selama {d?.hari ?? 7} hari.</p>
      </div>
      <div class="pengaturan-kartu">
        {info && <p class={info.gagal ? 'galat' : 'pengaturan-bantuan'} role={info.gagal ? 'alert' : 'status'}>{info.teks}</p>}
        {!d && !info && <p class="redup">Memuat</p>}
        {d?.bagian.map((x) => (
          <div class="pengaturan-item" key={x.id}>
            <div class="pengaturan-item-teks">
              <p class="pengaturan-label">{x.nama}</p>
              <p class="pengaturan-bantuan">{x.kosong ? 'Kosong' : ringkas(x.hilang)}</p>
            </div>
            <div class="pengaturan-item-kontrol">
              <button type="button" class="kecil bahaya" aria-label={`Reset ${x.nama}`} disabled={sibuk || (x.kosong && x.id !== 'akun')} onClick={() => setPilih(x)}>Reset</button>
            </div>
          </div>
        ))}
        {d?.batal.map((x) => (
          <div class="pengaturan-item" key={x.id}>
            <div class="pengaturan-item-teks">
              <p class="pengaturan-label">{x.nama} direset {waktuSingkat(x.waktu)}</p>
              <p class="pengaturan-bantuan">Bisa dibatalkan sampai {waktuSingkat(x.sampai)}</p>
            </div>
            <div class="pengaturan-item-kontrol">
              <button type="button" class="kecil" aria-label={`Batalkan reset ${x.nama}`} disabled={sibuk} onClick={() => setKembali(x)}>Batalkan</button>
            </div>
          </div>
        ))}
      </div>
      {pilih && d && <DialogReset x={pilih} berkas={d.berkas} hari={d.hari} sibuk={sibuk} onTutup={() => setPilih(null)} onYa={(kata, ikut) => void kerjakan((t) => jalankanReset(api, t, pilih.id, kata, ikut), `${pilih.nama} sudah direset.`)} />}
      {kembali && (
        <Dialog judul={`Batalkan reset ${kembali.nama}?`} onTutup={() => setKembali(null)}>
          <DaftarHilang judul="Yang dikembalikan" isi={kembali.hilang} />
          <p class="redup">Yang kamu buat sesudah direset tetap ada.</p>
          <div class="baris dialog-aksi">
            <button type="button" onClick={() => setKembali(null)}>Tutup</button>
            <button type="button" class="utama" disabled={sibuk} onClick={() => void kerjakan((t) => batalkanReset(api, t, kembali.id), `${kembali.nama} sudah dikembalikan.`)}>{sibuk ? 'Mengembalikan' : 'Kembalikan'}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function DaftarHilang({ judul, isi }: { judul: string; isi: readonly Hilang[] }) {
  return (
    <div>
      <p class="subjudul">{judul}</p>
      <ul class="reset-hilang">
        {isi.filter((x) => x.n > 0).map((x) => (
          <li key={x.nama}>
            <span>{x.nama}</span>
            <strong>{jumlah(x.n)}{x.byte ? `, ${ukuranTeks(x.byte)}` : ''}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DialogReset({ x, berkas, hari, sibuk, onTutup, onYa }: { x: BagianReset; berkas: readonly BerkasReset[]; hari: number; sibuk: boolean; onTutup: () => void; onYa: (kata: string, ikut: string[]) => void }) {
  const [kata, setKata] = useState('');
  const [ikut, setIkut] = useState<string[]>([]);
  const pilihan = x.id === 'akun' ? berkas.filter((b) => b.n > 0) : [];
  const isi = [...x.hilang, ...pilihan.filter((b) => ikut.includes(b.id)).map((b) => ({ nama: b.nama, n: b.n, byte: b.byte }))];
  return (
    <Dialog judul={`Reset ${x.nama}?`} onTutup={onTutup}>
      <form
        class="lapor-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (kataCocok(kata, x.kata) && !sibuk) onYa(kata, ikut);
        }}
      >
        <DaftarHilang judul="Yang hilang" isi={isi} />
        {pilihan.map((b) => (
          <label class="reset-ikut" key={b.id}>
            <input type="checkbox" checked={ikut.includes(b.id)} onChange={(e) => setIkut((e.target as HTMLInputElement).checked ? [...ikut, b.id] : ikut.filter((y) => y !== b.id))} />
            <span>Hapus juga {b.nama}: {jumlah(b.n)} berkas, {ukuranTeks(b.byte)}</span>
          </label>
        ))}
        <p>{x.lagi}</p>
        <p class="redup">Bisa dibatalkan selama {hari} hari. Cadangan malam server masih menyimpannya sampai 14 hari.</p>
        {x.kata && (
          <>
            <label for="reset-kata">Ketik "{x.kata}"</label>
            <input id="reset-kata" type="text" autocomplete="off" autocapitalize="none" spellcheck={false} value={kata} onInput={(e) => setKata((e.target as HTMLInputElement).value)} />
          </>
        )}
        <div class="baris dialog-aksi">
          <button type="button" onClick={onTutup}>Batal</button>
          <button type="submit" class="bahaya" disabled={sibuk || isi.every((y) => y.n === 0) || !kataCocok(kata, x.kata)}>{sibuk ? 'Mereset' : `Reset ${x.nama}`}</button>
        </div>
      </form>
    </Dialog>
  );
}
