import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bidangSimpul, jariSimpul, type Graf, type Ruang, type Simpul } from '../../inti/graf';
import { bacaRupaPeta, simpanRupaPeta } from '../../inti/rupa';
import type { CaraWarna, Peta, PilihanPeta } from '../peta/peta';
import { Ikon } from './ikon';

// Peta catatan 3D (#142). Mesinnya di ../peta (kode Galaxy View, MIT), diunduh terpisah saat halaman Visual dibuka.
// Berkas ini hanya menyambungkannya ke halaman: pilihan tampilan, legenda, jalur, dan rincian.
type Mesin = typeof import('../peta/peta');

const JENIS = { catatan: 'Hasil belajar', konsep: 'Catatan rapi', bidang: 'Bidang', topik: 'Topik' };
/** Bidang yang pernah tampil, supaya warnanya sama di RAW dan POLISHED. */
const urutanBidang: string[] = [];
const potong = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '...' : s);
const jenis = (s: Simpul) => (s.jenis_raw?.startsWith('jawaban') ? 'Jawaban soal' : JENIS[s.jenis]);
const kuis = (s: Simpul) => (s.uji ? (s.uji.benar >= s.uji.salah ? 'benar' : 'salah') : undefined);
const temaGelap = () => {
  const t = document.documentElement.dataset.tema;
  return t ? t === 'gelap' : matchMedia('(prefers-color-scheme: dark)').matches;
};

export function PetaCatatan(p: {
  graf: Graf;
  ruang: Ruang;
  /** Titik yang ditandai: hasil pencarian atau sumber sebuah catatan. */
  tanda: Set<string>;
  dipilih: string | null;
  atur: boolean;
  onAtur: (v: boolean) => void;
  onPilih: (id: string | null) => void;
  rincian: (aksi: ComponentChildren) => ComponentChildren;
}) {
  const akar = useRef<HTMLDivElement>(null);
  const wadah = useRef<HTMLDivElement>(null);
  const peta = useRef<Peta | null>(null);
  const kini = useRef(p);
  kini.current = p;
  const [mesin, setMesin] = useState<Mesin | null>(null);
  const [rupa, setRupa] = useState<PilihanPeta | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [ulang, setUlang] = useState(0);
  const [, setWarnaBaru] = useState(0);
  const [sembunyi, setSembunyi] = useState<ReadonlySet<string>>(new Set());
  const [hanya, setHanya] = useState<ReadonlySet<number> | null>(null);
  const [jalur, setJalur] = useState<string[]>([]);
  const [jelajah, setJelajah] = useState(false);
  const [penuh, setPenuh] = useState(false);
  const [asalJalur, setAsalJalur] = useState<number | null>(null);
  const asal = useRef<number | null>(null);
  asal.current = asalJalur;
  const disaring = useRef(false);

  const indeks = useMemo(() => new Map(p.graf.simpul.map((s, i) => [s.id, i])), [p.graf]);
  const nomor = (id: string | null) => (id === null ? -1 : (indeks.get(id) ?? -1));

  useEffect(() => {
    let batal = false;
    import('../peta/peta').then(
      (m) => {
        if (batal) return;
        if (!m.Peta.bisa()) return setGalat('Peramban ini tidak bisa menggambar peta 3D. Catatannya tetap bisa dicari di atas.');
        setRupa(m.rapikan(bacaRupaPeta()));
        setMesin(m);
      },
      () => !batal && setGalat('Peta belum terbaca. Muat ulang halaman ini.'),
    );
    return () => {
      batal = true;
    };
  }, []);

  const saatPilih = (i: number) => {
    const { graf, onPilih } = kini.current;
    const dari = asal.current;
    if (dari !== null && i >= 0 && i !== dari) {
      setAsalJalur(null);
      asal.current = null;
      const j = peta.current?.jalur(dari, i) ?? [];
      if (j.length > 0) {
        setJalur(j.map((x) => graf.simpul[x].id));
        return onPilih(null);
      }
      setGalat('Dua catatan ini tidak tersambung.');
      peta.current?.pilih(dari, true);
      return;
    }
    setGalat(null);
    setJalur([]);
    if (i < 0) setAsalJalur(null);
    onPilih(i < 0 ? null : graf.simpul[i].id);
  };
  const panggil = useRef(saatPilih);
  panggil.current = saatPilih;

  useEffect(() => {
    if (!mesin || !rupa || !wadah.current) return;
    const m = new mesin.Peta(wadah.current, rupa, {
      gelap: temaGelap,
      saatPilih: (i) => panggil.current(i),
      saatJelajah: setJelajah,
      saatHilang: () => (ulang < 2 ? setUlang(ulang + 1) : setGalat('Petanya terlalu berat untuk peramban ini. Catatannya tetap bisa dicari di atas.')),
      nama: 'Peta catatan. Pakai kolom cari untuk membuka catatan tanpa menyentuh peta.',
    });
    peta.current = m;
    const ganti = () => {
      m.tema();
      setWarnaBaru((n) => n + 1);
    };
    const amati = new MutationObserver(ganti);
    amati.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    const sistem = matchMedia('(prefers-color-scheme: dark)');
    sistem.addEventListener('change', ganti);
    return () => {
      amati.disconnect();
      sistem.removeEventListener('change', ganti);
      m.lepas();
      peta.current = null;
    };
  }, [mesin, ulang]);

  useEffect(() => {
    const m = peta.current;
    if (!m) return;
    const bidang = bidangSimpul(p.graf);
    for (const b of [...new Set(bidang.values())].sort()) if (!urutanBidang.includes(b)) urutanBidang.push(b);
    m.muat(
      p.graf.simpul.map((s) => ({
        nama: potong(s.label || 'Tanpa judul', 32),
        kelompok: bidang.get(s.id) ?? 'Umum',
        besar: 0.2 + (0.8 * (jariSimpul(p.graf, s.id) - 5)) / 17,
        hari: s.waktu?.slice(0, 10),
        jenis: jenis(s),
        kuis: kuis(s),
      })),
      p.graf.garis.map((g) => [indeks.get(g.dari) as number, indeks.get(g.ke) as number, g.tag ?? 0]),
      urutanBidang,
    );
    disaring.current = false;
    setSembunyi(new Set());
    setHanya(null);
    setJalur([]);
    setAsalJalur(null);
    setWarnaBaru((n) => n + 1);
  }, [mesin, ulang, p.graf]);

  // Yang digambar: sekitar titik terpilih saja, tanpa golongan yang disembunyikan, dan dengan atau tanpa yang belum berhubungan.
  useEffect(() => {
    const m = peta.current;
    if (!m || !rupa) return;
    const perlu = hanya !== null || sembunyi.size > 0 || !rupa.yatim;
    if (!perlu && !disaring.current) return;
    disaring.current = perlu;
    const isi = p.graf.simpul.map((_, i) => i).filter((i) => (!hanya || hanya.has(i)) && !sembunyi.has(m.golongan(i)) && (rupa.yatim || p.graf.derajat(p.graf.simpul[i].id) > 0));
    m.saring(perlu ? new Set(isi) : null);
    m.pas();
    const i = nomor(kini.current.dipilih);
    if (i >= 0) m.pilih(i, false);
  }, [mesin, ulang, p.graf, hanya, sembunyi, rupa?.yatim]);

  const kunciTanda = [...p.tanda].join(' ');
  useEffect(() => peta.current?.tandai([...p.tanda].map((id) => nomor(id)).filter((i) => i >= 0)), [mesin, ulang, p.graf, kunciTanda]);

  // Dipilih dari daftar, pencarian, atau rincian: kamera terbang ke sana, dan yang tersembunyi ditampilkan lagi.
  useEffect(() => {
    const m = peta.current;
    if (!m) return;
    const i = nomor(p.dipilih);
    if (i >= 0 && ((hanya && !hanya.has(i)) || sembunyi.has(m.golongan(i)))) {
      setHanya(null);
      setSembunyi(new Set());
    }
    if (i < 0) setHanya(null);
    if (m.terpilih !== i) m.pilih(i, true);
  }, [mesin, ulang, p.graf, p.dipilih]);

  // Di HP rinciannya menutup bagian bawah layar: petanya dinaikkan supaya titik terpilih tetap terlihat.
  useEffect(() => {
    const w = wadah.current;
    const d = akar.current?.querySelector('.detail');
    if (!w || !peta.current) return;
    const lembar = d && getComputedStyle(d).position === 'fixed';
    if (lembar && !penuh) w.scrollIntoView({ block: 'start' });
    const k = w.getBoundingClientRect();
    peta.current.geserTengah(lembar ? Math.min(Math.max(0, k.bottom - d.getBoundingClientRect().top), k.height * 0.8) / 2 : 0);
  }, [mesin, p.dipilih, penuh, jalur]);

  // Peta dan legendanya pas satu layar di ukuran apa pun. Tinggi layar dibaca dari halaman, supaya bilah alamat HP yang keluar masuk tidak mengubahnya.
  useEffect(() => {
    const a = akar.current, w = wadah.current;
    if (!mesin || !a || !w) return;
    // Jarak dari atas hanya diukur saat dibuka dan saat layarnya berubah: hasil pencarian yang muncul di atas peta tidak boleh mengecilkan petanya.
    let atas = 0;
    const ukur = () => {
      const kolom = w.closest('.peta-kolom') as HTMLElement;
      const legenda = a.querySelector<HTMLElement>('.legenda')?.offsetHeight ?? 0;
      const { tinggi } = mesin.ukurPeta({ lebar: kolom.clientWidth, layar: document.documentElement.clientHeight, atas, lain: legenda, panel: 0 });
      if (!penuh) a.style.setProperty('--peta-tinggi', `${tinggi}px`);
    };
    const layar = () => {
      atas = w.getBoundingClientRect().top + scrollY;
      ukur();
    };
    layar();
    const ro = new ResizeObserver(ukur);
    ro.observe(a);
    addEventListener('resize', layar);
    return () => {
      ro.disconnect();
      removeEventListener('resize', layar);
    };
  }, [mesin, penuh]);

  useEffect(() => {
    document.documentElement.classList.toggle('peta-penuh', penuh);
    if (!penuh) return;
    const tutup = (e: KeyboardEvent) => e.key === 'Escape' && setPenuh(false);
    document.addEventListener('keydown', tutup);
    return () => {
      document.removeEventListener('keydown', tutup);
      document.documentElement.classList.remove('peta-penuh');
    };
  }, [penuh]);

  const terapkan = (baru: Partial<PilihanPeta>) => {
    if (!rupa) return;
    const r = { ...rupa, ...baru };
    setRupa(r);
    simpanRupaPeta(r);
    if (r.warna !== rupa.warna) setSembunyi(new Set());
    peta.current?.atur(baru);
  };

  const i = nomor(p.dipilih);
  const aksi = peta.current && i >= 0 && p.graf.derajat(p.graf.simpul[i].id) > 0 && (
    <div class="detail-aksi">
      <button type="button" aria-pressed={hanya !== null} onClick={() => setHanya(hanya ? null : new Set(peta.current?.sekitar(i)))}>{hanya ? 'Tampilkan semua' : 'Sekitarnya saja'}</button>
      <button type="button" aria-pressed={asalJalur !== null} onClick={() => setAsalJalur(asalJalur === null ? i : null)}>{asalJalur === null ? 'Cari jalur' : 'Pilih tujuannya'}</button>
    </div>
  );
  const rincian = jalur.length > 0 ? (
    <aside class="detail" aria-label="Jalur">
      <div class="dialog-kepala">
        <p class="subjudul">Jalur ({jalur.length})</p>
        <button type="button" class="tombol-ikon" aria-label="Tutup jalur" onClick={() => { setJalur([]); peta.current?.pilih(-1, false); peta.current?.pas(); }}>×</button>
      </div>
      <ol class="peta-jalur">
        {jalur.map((id) => <li key={id}><button type="button" class="tautan" onClick={() => p.onPilih(id)}>{p.graf.cari(id)?.label}</button></li>)}
      </ol>
      <div class="detail-aksi"><button type="button" class="utama" onClick={() => peta.current?.jelajah(jalur.map((id) => nomor(id)))}>Susuri</button></div>
    </aside>
  ) : p.rincian(aksi);

  return (
    <div ref={akar} class={`visual-isi${rincian ? ' ada-detail' : ''}${penuh ? ' penuh' : ''}`}>
      <div class="peta-kolom">
        <div class="kanvas-bingkai">
          <div ref={wadah} class="kanvas" />
          {galat && <p class="peta-pesan" role="alert">{galat}</p>}
          {rupa && mesin && (
            <div class="kanvas-alat" role="group" aria-label="Alat peta">
              <button type="button" aria-label="Perkecil" onClick={() => peta.current?.perbesar(1 / 1.35)}>−</button>
              <button type="button" aria-label="Perbesar" onClick={() => peta.current?.perbesar(1.35)}>+</button>
              <button type="button" onClick={() => peta.current?.pas()}>Pas</button>
              <div class="segmen" role="group" aria-label="Bentuk peta">
                {([2, 3] as const).map((n) => <button type="button" key={n} class={rupa.dimensi === n ? 'aktif' : ''} aria-pressed={rupa.dimensi === n} onClick={() => terapkan({ dimensi: n })}>{n}D</button>)}
              </div>
              <button type="button" aria-pressed={jelajah} onClick={() => peta.current?.jelajah()}>Jelajah</button>
              {penuh && <button type="button" aria-expanded={p.atur} onClick={() => p.onAtur(!p.atur)}>Tampilan</button>}
              <button type="button" class="tombol-ikon peta-tombol-penuh" aria-label={penuh ? 'Keluar dari layar penuh' : 'Layar penuh'} aria-pressed={penuh} onClick={() => setPenuh(!penuh)}><Ikon nama={penuh ? 'ciut' : 'penuh'} /></button>
            </div>
          )}
        </div>
        {rupa && mesin && peta.current && <Legenda peta={peta.current} mesin={mesin} warna={rupa.warna} sembunyi={sembunyi} onSembunyi={setSembunyi} />}
        {rupa && mesin && p.atur && <Tampilan mesin={mesin} rupa={rupa} adaKuis={p.graf.simpul.some((s) => s.uji)} onAtur={terapkan} />}
      </div>
      {rincian}
    </div>
  );
}

/** Arti warnanya. Menekan satu golongan menyembunyikan atau menampilkannya lagi. */
function Legenda(p: { peta: Peta; mesin: Mesin; warna: CaraWarna; sembunyi: ReadonlySet<string>; onSembunyi: (s: ReadonlySet<string>) => void }) {
  if (p.warna === 'hubungan' || p.warna === 'terbaru') {
    return (
      <p class="legenda">
        {p.warna === 'terbaru' ? 'Lama' : 'Sedikit'}
        {[0, 0.25, 0.5, 0.75, 1].map((x) => <Titik key={x} warna={p.mesin.ronaTingkat(x, temaGelap())} />)}
        {p.warna === 'terbaru' ? 'Baru' : 'Banyak'}
      </p>
    );
  }
  const isi = p.peta.legenda();
  if (isi.length < 2) return null;
  const tekan = (nama: string) => {
    const s = new Set(p.sembunyi);
    if (!s.delete(nama)) s.add(nama);
    p.onSembunyi(s);
  };
  return (
    <ul class="legenda" aria-label="Arti warna">
      {isi.map((x) => (
        <li key={x.nama}>
          <button type="button" class={p.sembunyi.has(x.nama) ? 'mati' : ''} aria-pressed={!p.sembunyi.has(x.nama)} onClick={() => tekan(x.nama)}><Titik warna={x.warna} />{x.nama} <span class="redup">{x.banyak}</span></button>
        </li>
      ))}
      {p.sembunyi.size > 0 && <li><button type="button" onClick={() => p.onSembunyi(new Set())}>Tampilkan semua</button></li>}
    </ul>
  );
}

function Titik({ warna }: { warna: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.style.background = warna;
  }, [warna]);
  return <span ref={ref} class="titik" aria-hidden="true" />;
}

function Tampilan(p: { mesin: Mesin; rupa: PilihanPeta; adaKuis: boolean; onAtur: (r: Partial<PilihanPeta>) => void }) {
  const { mesin: m, rupa } = p;
  const pilih = (nama: string, nilai: string, opsi: [string, string][], ubah: (v: string) => void) => (
    <label class="peta-geser">
      <span>{nama}</span>
      <select value={nilai} onChange={(e) => ubah((e.target as HTMLSelectElement).value)}>
        {opsi.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
  const centang = (k: 'putar' | 'tag' | 'simpul' | 'yatim', nama: string) => (
    <label class="peta-centang"><input type="checkbox" checked={rupa[k]} onChange={(e) => p.onAtur({ [k]: (e.target as HTMLInputElement).checked })} />{nama}</label>
  );
  const warna: [string, string][] = [['bidang', 'Bidang'], ['jenis', 'Jenis'], ['hubungan', 'Banyak hubungan'], ['terbaru', 'Terbaru'], ...(p.adaKuis ? ([['kuis', 'Hasil kuis']] as [string, string][]) : [])];
  return (
    <div class="peta-tampilan" role="group" aria-label="Tampilan peta">
      {pilih('Warna menurut', rupa.warna, warna, (v) => p.onAtur({ warna: v as CaraWarna }))}
      {pilih('Palet', rupa.palet, m.PALET, (v) => p.onAtur({ palet: v }))}
      {pilih('Mutu gambar', rupa.kualitas, [['otomatis', 'Otomatis'], ['tinggi', 'Tinggi'], ['hemat', 'Hemat']], (v) => p.onAtur({ kualitas: v as PilihanPeta['kualitas'] }))}
      {pilih('Latar', rupa.latar, m.LATAR, (v) => p.onAtur({ latar: v as PilihanPeta['latar'] }))}
      {Object.entries(m.GESER).map(([k, [a, b, langkah, nama]]) => (
        <label key={k} class="peta-geser">
          <span>{nama}</span>
          <input type="range" min={a} max={b} step={langkah} value={rupa[k as 'nama']} onInput={(e) => p.onAtur({ [k]: Number((e.target as HTMLInputElement).value), ...(k === 'nama' ? { simpul: true } : {}) })} />
        </label>
      ))}
      <div class="peta-banyak">
        {centang('putar', 'Berputar sendiri')}
        {centang('tag', 'Tag garis')}
        {centang('simpul', 'Tag node')}
        {centang('yatim', 'Tanpa hubungan')}
        <button type="button" onClick={() => p.onAtur({ ...m.AWAL })}>Kembalikan awal</button>
      </div>
    </div>
  );
}
