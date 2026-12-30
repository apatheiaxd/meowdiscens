import { useEffect, useRef, useState } from 'preact/hooks';
import { tanyaAsisten, type Pesan, type Rujukan } from '../../inti/asisten';
import { useLayanan } from '../../inti/konteks';
import { Ikon } from './ikon';

const SARAN = ['Cara pakai halaman ini?', 'Kenapa berkasku belum dinamai?', 'Carikan buku tentang logika'];
const NAMA = { bacaan: 'bacaan', audio: 'audio', topik: 'cari', raw: 'cari', polished: 'cari' } as const;

/** Tombol mengambang dan jendela tanya: cara pakai, masalah, dan mencari berkas atau catatan sendiri. */
export function Asisten({ halaman, onBuka }: { halaman: string; onBuka: (tab: string, cari?: string) => void }) {
  const { gudang, api } = useLayanan();
  const [terbuka, setTerbuka] = useState(false);
  const [obrolan, setObrolan] = useState<Pesan[]>([]);
  const [isi, setIsi] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const bawah = useRef<HTMLDivElement>(null);
  const saran = SARAN[obrolan.filter((p) => p.dari === 'aku').length % SARAN.length]!;

  useEffect(() => bawah.current?.scrollIntoView({ block: 'end' }), [obrolan, sibuk, terbuka]);

  const kirim = async () => {
    const t = isi.trim();
    const token = gudang.tokenAktif;
    if (!t || !token || sibuk) return;
    const baru: Pesan[] = [...obrolan, { dari: 'aku', teks: t }];
    setObrolan(baru);
    setIsi('');
    setSibuk(true);
    const jawab = await tanyaAsisten(api, token, baru, halaman);
    setObrolan((o) => [...o, jawab]);
    setSibuk(false);
  };
  const keRujukan = (r: Rujukan) => {
    setTerbuka(false);
    onBuka(NAMA[r.jenis] ?? 'cari', r.judul);
  };
  /** Pertanyaan yang tidak terjawab dikirim sebagai laporan, sekali saja. */
  const laporkan = (i: number) => {
    const tanya = obrolan[i - 1]?.teks ?? '';
    const galat = gudang.laporkan(`Asisten belum tahu (halaman ${halaman}): ${tanya}`.slice(0, 300));
    setObrolan((o) => o.map((p, k) => (k === i ? { ...p, lapor: false, teks: galat === null ? `${p.teks}\n\nSudah dilaporkan.` : p.teks } : p)));
  };

  if (!terbuka) {
    return <button type="button" class="asisten-tombol" aria-label="Tanya asisten" title="Tanya asisten" onClick={() => setTerbuka(true)}><Ikon nama="tanya" /></button>;
  }
  return (
    <section class="asisten" aria-label="Asisten" onKeyDown={(e) => e.key === 'Escape' && setTerbuka(false)}>
      <div class="asisten-kepala">
        <p class="subjudul">Asisten</p>
        <button type="button" class="tombol-ikon" aria-label="Tutup asisten" title="Tutup" onClick={() => setTerbuka(false)}><Ikon nama="tutup" /></button>
      </div>
      <div class="asisten-isi" aria-live="polite">
        {obrolan.map((p, i) => (
          <div key={i} class={p.dari === 'aku' ? 'asisten-saya' : 'asisten-ai'}>
            <p>{p.teks}</p>
            {p.rujuk?.map((r) => <button type="button" class="tautan" key={r.id} onClick={() => keRujukan(r)}>{r.judul}</button>)}
            {p.halaman && p.halaman !== halaman && !p.rujuk?.length && <button type="button" onClick={() => { setTerbuka(false); onBuka(p.halaman!); }}>Buka halamannya</button>}
            {p.lapor && <button type="button" onClick={() => laporkan(i)}>Laporkan</button>}
          </div>
        ))}
        {sibuk && <p class="redup">Menjawab</p>}
        <div ref={bawah} />
      </div>
      <form
        class="asisten-kotak"
        onSubmit={(e) => {
          e.preventDefault();
          void kirim();
        }}
      >
        <input aria-label="Pertanyaan" maxLength={600} value={isi} placeholder={saran} onInput={(e) => setIsi((e.target as HTMLInputElement).value)} autoFocus />
        {isi === '' ? (
          <button type="button" aria-label="Pakai saran" title="Pakai saran" onClick={() => setIsi(saran)}>&gt;</button>
        ) : (
          <button type="button" class="tombol-ikon" aria-label="Hapus tulisan" title="Hapus" onClick={() => setIsi('')}><Ikon nama="tutup" /></button>
        )}
        <button type="submit" class="utama" aria-label="Kirim" title="Kirim" disabled={sibuk || isi.trim() === ''}>&rarr;</button>
      </form>
    </section>
  );
}
