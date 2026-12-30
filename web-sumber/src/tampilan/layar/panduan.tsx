import { useState } from 'preact/hooks';
import { useLayanan } from '../../inti/konteks';
import { turBaru, turPertama, type LangkahTur } from '../../inti/tur';
import { Dialog } from './dialog';

// Tur dan panduan per halaman (#52). Isinya data dari server; selama belum ada yang diterbitkan, tidak satu pun bagian ini tampil.

const Isi = ({ l }: { l: LangkahTur }) => (
  <dl class="panduan-isi">
    <dt>Fungsi</dt>
    <dd>{l.fungsi}</dd>
    <dt>Cara pakai</dt>
    <dd>{l.cara}</dd>
    <dt>Manfaat</dt>
    <dd>{l.manfaat}</dd>
  </dl>
);
const tanda = (l: readonly LangkahTur[]) => l.map((x) => ({ id: x.id, versi: x.versi }));

/** Tombol "?" di kepala: penjelasan halaman yang sedang dibuka, dengan titik bila ada yang baru. */
export function TombolPanduan({ semua, halaman }: { semua: readonly LangkahTur[]; halaman: string }) {
  const { gudang } = useLayanan();
  const [buka, setBuka] = useState<{ langkah: LangkahTur[]; baru: Set<string> } | null>(null);
  const langkah = semua.filter((l) => l.halaman === halaman);
  if (langkah.length === 0) return null;
  const baru = turBaru(langkah, gudang.data.tur);
  const nama = baru.length > 0 ? 'Panduan halaman ini, ada yang baru' : 'Panduan halaman ini';
  return (
    <>
      <button
        type="button"
        class="tombol-panduan"
        aria-label={nama}
        title={nama}
        onClick={() => {
          setBuka({ langkah, baru: new Set(baru.map((l) => l.id)) });
          if (baru.length > 0) void gudang.tandaiTur(tanda(baru));
        }}
      >
        <span aria-hidden="true">?</span>
        {baru.length > 0 && <span class="titik-baru" />}
      </button>
      {buka && (
        <Dialog judul="Panduan" onTutup={() => setBuka(null)}>
          {buka.langkah.map((l) => (
            <section key={l.id} class="panduan-langkah">
              <p class="subjudul">
                {l.judul} {buka.baru.has(l.id) && <span class="lencana">Baru</span>}
              </p>
              <Isi l={l} />
            </section>
          ))}
        </Dialog>
      )}
    </>
  );
}

/** Tur pertama: paling banyak lima langkah, halamannya ikut berpindah, dan bisa dilewati kapan saja. */
export function TurPertama({ semua, ulangi, onHalaman, onSelesai }: { semua: readonly LangkahTur[]; ulangi: boolean; onHalaman: (h: string) => void; onSelesai: () => void }) {
  const { gudang } = useLayanan();
  const [no, setNo] = useState(0);
  const langkah = turPertama(semua, ulangi ? {} : gudang.data.tur);
  const l = langkah[no];
  if (!l) return null;
  const selesai = () => {
    void gudang.tandaiTur(tanda(semua));
    onSelesai();
  };
  const ke = (n: number) => {
    setNo(n);
    onHalaman(langkah[n].halaman);
  };
  return (
    <Dialog judul={l.judul} onTutup={selesai} bawah>
      <p class="redup" aria-live="polite">Langkah {no + 1} dari {langkah.length}</p>
      <Isi l={l} />
      <div class="baris dialog-aksi">
        {no === 0 ? <button type="button" onClick={selesai}>Lewati</button> : <button type="button" onClick={() => ke(no - 1)}>Kembali</button>}
        {no + 1 < langkah.length ? (
          <button type="button" class="utama" onClick={() => ke(no + 1)}>Lanjut</button>
        ) : (
          <button type="button" class="utama" onClick={selesai}>Selesai</button>
        )}
      </div>
    </Dialog>
  );
}

/** Bagian Panduan di halaman Lainnya. */
export function DaftarPanduan({ semua, onUlangi }: { semua: readonly LangkahTur[]; onUlangi: () => void }) {
  if (semua.length === 0) return null;
  return (
    <section class="kartu pengaturan-kelompok" aria-labelledby="pengaturan-panduan">
      <div class="kotak-kepala pengaturan-kelompok-kepala">
        <p class="subjudul" id="pengaturan-panduan">Cara memakai Meowdiscens</p>
      </div>
      <div class="pengaturan-kartu">
        {semua.map((l) => (
          <details key={l.id} class="panduan-lipat">
            <summary>{l.judul}</summary>
            <Isi l={l} />
          </details>
        ))}
        {semua.some((l) => l.awal !== null) && <button type="button" onClick={onUlangi}>Ulangi tur pertama</button>}
      </div>
    </section>
  );
}
