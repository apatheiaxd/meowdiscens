import { useEffect, useRef, useState } from 'preact/hooks';
import { KonteksLayanan, useLangganan, useLayanan, useTabLain, type Layanan } from '../../inti/konteks';
import { Pemutar } from '../../inti/pemutar';
import { ambilTur, type LangkahTur } from '../../inti/tur';
import { pesanKode } from '../pesan';
import { Asisten } from './asisten';
import { HalamanAudio } from './audio';
import { Assessment } from './assessment';
import { Bacaan } from './bacaan';
import { Belajar } from './belajar';
import { Bidang } from './bidang';
import { Cari } from './cari';
import { Debat } from './debat';
import { Ikon } from './ikon';
import { Inbox } from './inbox';
import { Kiriman } from './kiriman';
import { Lainnya } from './lainnya';
import { Masuk } from './masuk';
import { TombolPanduan, TurPertama } from './panduan';
import { Penilaian } from './penilaian';
import { Raw } from './raw';
import { Visual } from './visual';

type Tab = 'belajar' | 'assessment' | 'debat' | 'bacaan' | 'audio' | 'cari' | 'inbox' | 'raw' | 'penilaian' | 'visual' | 'bidang' | 'kiriman' | 'lainnya';
type Tema = 'terang' | 'gelap';

function temaAwal(): Tema {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'terang';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'gelap' : 'terang';
}

const TAB: { id: Tab; nama: string }[] = [
  { id: 'belajar', nama: 'Belajar' },
  { id: 'assessment', nama: 'Assessment' },
  { id: 'debat', nama: 'Debat' },
  { id: 'bacaan', nama: 'Bacaan' },
  { id: 'audio', nama: 'Audio' },
  { id: 'cari', nama: 'Cari' },
  { id: 'inbox', nama: 'Inbox' },
  { id: 'raw', nama: 'Raw' },
  { id: 'penilaian', nama: 'Penilaian' },
  { id: 'visual', nama: 'Visual' },
  { id: 'bidang', nama: 'Bidang' },
  { id: 'kiriman', nama: 'Kiriman' },
  { id: 'lainnya', nama: 'Lainnya' },
];

/** Halaman yang terbuka ditulis di alamat (#bidang), supaya memuat ulang tetap di halaman yang sama. */
function tabAwal(): Tab {
  const id = typeof location === 'undefined' ? '' : location.hash.slice(1);
  return TAB.find((t) => t.id === id)?.id ?? 'belajar';
}

/** Mulai lebar ini navigasi menetap di samping; di bawahnya ia lembar geser. Sama dengan batas di gaya.css. */
const LAYAR_LEBAR = '(min-width: 900px)';
const lebarKini = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(LAYAR_LEBAR).matches;

export function Aplikasi({ layanan }: { layanan: Layanan }) {
  return (
    <KonteksLayanan.Provider value={layanan}>
      <Kerangka />
    </KonteksLayanan.Provider>
  );
}

function Kerangka() {
  useLangganan();
  useTabLain(); // mulai menjaga sejak halaman dibuka, supaya tab berikutnya tahu
  const { gudang, penyinkron, api } = useLayanan();
  const [pemutar] = useState(() => new Pemutar(api)); // di sini, supaya tetap berbunyi saat pindah halaman
  const [tur, setTur] = useState<LangkahTur[]>([]);
  const [ulangiTur, setUlangiTur] = useState(false);
  const [tab, setTab] = useState<Tab>(tabAwal);
  const [titip, setTitip] = useState<{ tab: Tab; cari: string } | null>(null); // kata cari yang dibawa dari asisten
  const [dibuka, setDibuka] = useState<Set<Tab>>(() => new Set([tab]));
  const [tema, setTema] = useState<Tema>(temaAwal);
  const [menuTerbuka, setMenuTerbuka] = useState(false);
  const [lebar, setLebar] = useState(lebarKini);
  const tombolMenuRef = useRef<HTMLButtonElement>(null);
  const itemPertamaRef = useRef<HTMLButtonElement>(null);
  const navigasiRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const akar = document.documentElement;
    akar.dataset.tema = tema;
    return () => {
      delete akar.dataset.tema;
    };
  }, [tema]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(LAYAR_LEBAR);
    const ganti = () => {
      setLebar(m.matches);
      if (m.matches) setMenuTerbuka(false);
    };
    m.addEventListener('change', ganti);
    return () => m.removeEventListener('change', ganti);
  }, []);

  useEffect(() => {
    if (!menuTerbuka) return;

    itemPertamaRef.current?.focus();
    const tanganiKeyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuTerbuka(false);
        tombolMenuRef.current?.focus();
        return;
      }
      if (e.key !== 'Tab') return;

      const tombol = navigasiRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      if (!tombol || tombol.length === 0) return;
      const pertama = tombol[0];
      const terakhir = tombol[tombol.length - 1];
      if (e.shiftKey && document.activeElement === pertama) {
        e.preventDefault();
        terakhir.focus();
      } else if (!e.shiftKey && document.activeElement === terakhir) {
        e.preventDefault();
        pertama.focus();
      }
    };

    document.addEventListener('keydown', tanganiKeyboard);
    return () => document.removeEventListener('keydown', tanganiKeyboard);
  }, [menuTerbuka]);

  useEffect(() => {
    if (!gudang.sudahMasuk) {
      pemutar.tutup();
      penyinkron.berhenti();
      return;
    }
    penyinkron.mulaiOtomatis();
    const lihat = () => {
      if (document.visibilityState === 'visible') void penyinkron.denyut();
    };
    document.addEventListener('visibilitychange', lihat);
    const putus = () => penyinkron.tandaiLuring();
    window.addEventListener('online', lihat);
    window.addEventListener('offline', putus);
    return () => {
      penyinkron.berhenti();
      document.removeEventListener('visibilitychange', lihat);
      window.removeEventListener('online', lihat);
      window.removeEventListener('offline', putus);
    };
  }, [gudang.sudahMasuk, penyinkron]);

  // Panduan (#52): kosong sampai diterbitkan; gagal memuat tidak mengganggu apa pun.
  const { terhubung } = penyinkron;
  useEffect(() => {
    const token = gudang.tokenAktif;
    if (!token || !terhubung || tur.length > 0) return;
    ambilTur(api, token).then(setTur).catch(() => undefined);
  }, [gudang.sudahMasuk, terhubung]);

  if (!gudang.sudahMasuk) return <Masuk pesanAwal={penyinkron.sesiBerakhir} />;

  const pilih = (t: Tab) => {
    setTab(t);
    history.replaceState(null, '', `#${t}`);
    setDibuka((s) => new Set(s).add(t));
    setMenuTerbuka(false);
    window.scrollTo(0, 0);
    document.getElementById('konten-utama')?.focus({ preventScroll: true });
  };
  const tutupMenu = () => {
    setMenuTerbuka(false);
    tombolMenuRef.current?.focus();
  };
  const tidakAdaInbox = gudang.data.inbox.filter((x) => !x.dibaca).length;
  const ringkas = gudang.data.sisi_ringkas;
  const namaTombolMenu = lebar ? (ringkas ? 'Lebarkan navigasi' : 'Ciutkan navigasi') : menuTerbuka ? 'Tutup menu' : 'Buka menu';

  return (
    <div class={ringkas ? 'kerangka sisi-ringkas' : 'kerangka'}>
      <a class="lewati-ke-isi" href="#konten-utama">Lewati ke konten utama</a>
      <header class="atas">
        <button
          ref={tombolMenuRef}
          type="button"
          class="tombol-menu"
          aria-expanded={lebar ? !ringkas : menuTerbuka}
          aria-controls="navigasi-utama"
          aria-label={namaTombolMenu}
          title={namaTombolMenu}
          onClick={() => (lebar ? void gudang.aturSisi(!ringkas) : setMenuTerbuka((buka) => !buka))}
        >
          <Ikon nama="menu" />
        </button>
        <h1>Meowdiscens</h1>
        {/* Di HP navigasinya tersembunyi, jadi nama halaman yang terbuka ditulis di sini. */}
        <p class="halaman-kini"><Ikon nama={tab} />{TAB.find((t) => t.id === tab)?.nama}</p>
        <div class="aksi-atas">
          <TombolPanduan semua={tur} halaman={tab} />
          <button
            type="button"
            class="tombol-tema"
            aria-label={`Ganti ke tema ${tema === 'gelap' ? 'terang' : 'gelap'}`}
            aria-pressed={tema === 'gelap'}
            title={`Ganti ke tema ${tema === 'gelap' ? 'terang' : 'gelap'}`}
            onClick={() => setTema((sekarang) => (sekarang === 'gelap' ? 'terang' : 'gelap'))}
          >
            <Ikon nama={tema} />
            <span class="tombol-tema-teks">{tema === 'gelap' ? 'Gelap' : 'Terang'}</span>
          </button>
          <Status />
        </div>
      </header>
      <Strip diKiriman={tab === 'kiriman'} onKiriman={() => pilih('kiriman')} />
      {menuTerbuka && <button type="button" class="lapisan-menu" aria-label="Tutup menu" tabIndex={-1} onClick={tutupMenu} />}
      <nav id="navigasi-utama" ref={navigasiRef} class={`tab${menuTerbuka ? ' terbuka' : ''}`} aria-label="Navigasi utama">
        <div class="navigasi-kepala">
          <p class="subjudul">Meowdiscens</p>
          <button type="button" class="tombol-ikon" aria-label="Tutup menu" onClick={tutupMenu}><Ikon nama="tutup" /></button>
        </div>
        {TAB.map((t, i) => (
          <button
            type="button"
            key={t.id}
            id={`navigasi-${t.id}`}
            ref={i === 0 ? itemPertamaRef : undefined}
            aria-current={tab === t.id ? 'page' : undefined}
            class={tab === t.id ? 'aktif' : ''}
            title={lebar && ringkas ? t.nama : undefined}
            onClick={() => pilih(t.id)}
          >
            <Ikon nama={t.id} />
            <span class="tab-teks">{t.nama}</span>
            {t.id === 'inbox' && tidakAdaInbox > 0 && <span class="lencana" aria-label={`${tidakAdaInbox} belum dibaca`}>{tidakAdaInbox}</span>}
            {t.id === 'kiriman' && gudang.data.ditolak.length > 0 && <span class="lencana lencana-galat" aria-label={`${gudang.data.ditolak.length} tidak bisa dikirim`}>{gudang.data.ditolak.length}</span>}
          </button>
        ))}
      </nav>
      <main class="isi" id="konten-utama" tabIndex={-1}>
        {dibuka.has('belajar') && <Panel id="belajar" aktif={tab === 'belajar'}><Belajar /></Panel>}
        {dibuka.has('assessment') && <Panel id="assessment" aktif={tab === 'assessment'}><Assessment /></Panel>}
        {dibuka.has('debat') && <Panel id="debat" aktif={tab === 'debat'}><Debat aktif={tab === 'debat'} /></Panel>}
        {dibuka.has('bacaan') && <Panel id="bacaan" aktif={tab === 'bacaan'}><Bacaan aktif={tab === 'bacaan'} awal={titip?.tab === 'bacaan' ? titip : null} /></Panel>}
        {dibuka.has('audio') && <Panel id="audio" aktif={tab === 'audio'}><HalamanAudio aktif={tab === 'audio'} pemutar={pemutar} awal={titip?.tab === 'audio' ? titip : null} /></Panel>}
        {dibuka.has('cari') && <Panel id="cari" aktif={tab === 'cari'}><Cari awal={titip?.tab === 'cari' ? titip : null} /></Panel>}
        {dibuka.has('inbox') && <Panel id="inbox" aktif={tab === 'inbox'}><Inbox /></Panel>}
        {dibuka.has('raw') && <Panel id="raw" aktif={tab === 'raw'}><Raw aktif={tab === 'raw'} /></Panel>}
        {dibuka.has('penilaian') && <Panel id="penilaian" aktif={tab === 'penilaian'}><Penilaian aktif={tab === 'penilaian'} /></Panel>}
        {dibuka.has('kiriman') && <Panel id="kiriman" aktif={tab === 'kiriman'}><Kiriman /></Panel>}
        {dibuka.has('visual') && <Panel id="visual" aktif={tab === 'visual'}><Visual aktif={tab === 'visual'} /></Panel>}
        {dibuka.has('bidang') && <Panel id="bidang" aktif={tab === 'bidang'}><Bidang /></Panel>}
        {dibuka.has('lainnya') && <Panel id="lainnya" aktif={tab === 'lainnya'}><Lainnya tur={tur} onBidang={() => pilih('bidang')} onUlangiTur={() => { pilih('belajar'); setUlangiTur(true); }} /></Panel>}
      </main>
      <Asisten
        halaman={tab}
        onBuka={(t, cari) => {
          if (cari !== undefined) setTitip({ tab: t as Tab, cari });
          pilih(t as Tab);
        }}
      />
      <TurPertama key={ulangiTur ? 'ulang' : 'awal'} semua={tur} ulangi={ulangiTur} onHalaman={(h) => { if (TAB.some((t) => t.id === h)) pilih(h as Tab); }} onSelesai={() => setUlangiTur(false)} />
    </div>
  );
}

function Panel({ id, aktif, children }: { id: Tab; aktif: boolean; children: preact.ComponentChildren }) {
  return (
    <section
      id={`panel-${id}`}
      class={aktif ? 'panel' : 'panel sembunyi'}
      hidden={!aktif}
      role="region"
      aria-labelledby={`navigasi-${id}`}
    >
      {children}
    </section>
  );
}

/** Satu pesan terpenting di bawah kepala; yang rinci ada di halaman Kiriman. */
function Strip({ diKiriman, onKiriman }: { diKiriman: boolean; onKiriman: () => void }) {
  const { gudang, penyinkron: p } = useLayanan();
  const [, segar] = useState(0);
  const n = gudang.menunggu;
  if (p.perluPerbarui) return <p class="peringatan" role="alert">Versi baru tersedia. Muat ulang halaman ini.</p>;
  if (gudang.gagalSimpan) return <p class="peringatan" role="alert">Peramban ini tidak bisa menyimpan. Jangan tutup halaman sebelum tulisanmu terkirim.</p>;
  if (diKiriman) return null; // halamannya sendiri sudah menjelaskan
  if (p.sudahCoba && !p.terhubung)
    return (
      <p class="strip" role="status">
        Luring. {n > 0 ? `${n} kiriman tersimpan di sini dan berangkat sendiri saat tersambung.` : 'Kamu tetap bisa menulis; kirimannya menyusul.'}
      </p>
    );
  if (p.terhubung && p.tertahan !== null && n > 0)
    return (
      <p class="strip" role="status">
        {pesanKode(p.tertahan)} {n} kiriman menunggu dan dicoba lagi sendiri.{' '}
        <button type="button" class="tautan" onClick={onKiriman}>Lihat</button>
      </p>
    );
  if (gudang.dipulihkan > 0)
    return (
      <p class="strip" role="status">
        {gudang.dipulihkan} kiriman dari sebelumnya {n > 0 ? 'sedang dikirim' : 'sudah terkirim'}.{' '}
        <button
          type="button"
          class="tautan"
          onClick={() => {
            gudang.dipulihkan = 0;
            segar((x) => x + 1);
          }}
        >
          Tutup
        </button>
      </p>
    );
  return null;
}

function Status() {
  const { gudang, penyinkron } = useLayanan();
  const menunggu = gudang.menunggu;
  const teks = !penyinkron.sudahCoba
    ? 'Menghubungkan'
    : penyinkron.terhubung
      ? penyinkron.sedang
        ? 'Menyinkron'
        : menunggu > 0
          ? `Terhubung, ${menunggu} menunggu`
          : 'Terhubung'
      : menunggu > 0
        ? `Luring, ${menunggu} menunggu`
        : 'Luring';
  return (
    <button
      type="button"
      class="status"
      onClick={() => void penyinkron.denyut()}
      title="Sinkron sekarang"
      aria-label={`Status koneksi: ${teks}. Tekan untuk menyinkronkan.`}
    >
      <span class={!penyinkron.terhubung ? 'titik merah' : penyinkron.sedang ? 'titik biru' : 'titik hijau'} />
      <span class="status-teks">{teks}</span>
    </button>
  );
}
