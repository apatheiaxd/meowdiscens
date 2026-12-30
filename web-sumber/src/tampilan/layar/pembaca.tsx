import { useEffect, useRef, useState } from 'preact/hooks';
import { bukaBacaan, type Berkas, type LamaBaca } from '../../inti/bacaan';
import { SEKILAS_DETIK, WaktuBaca } from '../../inti/waktu-baca';
import type { Pdf } from '../../inti/pdf';
import { Ikon } from './ikon';

/** Halaman yang tetap tergambar di atas dan di bawah layar. Selebihnya dikosongkan supaya memori HP tidak habis. */
const DEKAT = '150% 0px';
const PIKSEL_MAKS = 2400;
/** Lama membaca dikirim setiap sebegini, jadi yang hilang paling banyak semenit bila sinyalnya putus saat ditutup. */
const KIRIM_MS = 60_000;
type Simpanan = { hal: number; dibaca?: true; baca?: LamaBaca };

/** Layar baca satu berkas: semua halaman berurutan ke bawah, halaman terakhirnya diingat, dan lama membacanya dihitung. Ditutup di halaman terakhir = terbaca. */
export function Pembaca({ berkas, token, onSimpan, onTutup }: { berkas: Berkas; token: string; onSimpan: (isi: Simpanan) => void; onTutup: (isi: Simpanan | null) => void }) {
  const kotak = useRef<HTMLDialogElement>(null);
  const isi = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [galat, setGalat] = useState(false);
  const mulai = berkas.halaman && berkas.hal >= berkas.halaman ? 1 : Math.max(1, berkas.hal); // yang sudah tamat dibuka lagi dari awal
  const [kini, setKini] = useState(mulai);
  const [bentuk, setBentuk] = useState(1.414);
  const lihat = useRef(mulai);
  const tersimpan = useRef(berkas.hal);
  lihat.current = kini;
  const waktu = useRef<WaktuBaca | null>(null);
  const terkirim = useRef(0);
  const jumlah = useRef(0);
  const tamat = useRef(false);
  /** Tidak ada yang disimpan bila halamannya belum sempat tampil. */
  const isiKini = (pergi: boolean): Simpanan | null => {
    if (jumlah.current === 0) return null;
    const detik = waktu.current?.detik(Date.now()) ?? 0;
    return { hal: lihat.current, ...(pergi && (berkas.dibaca || lihat.current >= jumlah.current) ? { dibaca: true as const } : {}), ...(waktu.current && detik >= SEKILAS_DETIK ? { baca: { sesi: waktu.current.sesi, detik } } : {}) };
  };
  const simpan = (pergi = false) => {
    const isi = isiKini(pergi);
    if (!isi || (isi.hal === tersimpan.current && (isi.baca?.detik ?? 0) === terkirim.current && (!isi.dibaca || tamat.current))) return;
    tersimpan.current = isi.hal;
    tamat.current = isi.dibaca ?? false;
    terkirim.current = isi.baca?.detik ?? 0;
    onSimpan(isi);
  };

  useEffect(() => {
    const k = kotak.current;
    if (k && !k.open) k.showModal();
    let tutup = false;
    let punya: Pdf | null = null;
    bukaBacaan(token, berkas.id)
      .then(async (p) => {
        if (tutup) return p.tutup();
        punya = p;
        const b = await p.bentuk(1);
        if (tutup) return;
        jumlah.current = p.halaman;
        setBentuk(b);
        setPdf(p);
      })
      .catch(() => {
        if (!tutup) setGalat(true);
      });
    return () => {
      tutup = true;
      punya?.tutup();
      k?.close();
    };
  }, []);

  const keHalaman = (n: number) => isi.current?.querySelector(`[data-hal="${n}"]`)?.scrollIntoView({ block: 'start' });
  // Waktunya baru jalan sesudah halamannya tergambar, dan berhenti saat tidak terlihat atau lama tanpa gerakan.
  useEffect(() => {
    const k = kotak.current;
    if (!pdf || !k) return;
    const w = (waktu.current = new WaktuBaca(Date.now()));
    if (document.visibilityState === 'hidden') w.jeda(Date.now());
    const gerak = () => w.gerak(Date.now());
    const macam = ['pointerdown', 'pointermove', 'wheel', 'touchmove', 'keydown', 'scroll'] as const;
    for (const m of macam) k.addEventListener(m, gerak, { passive: true, capture: true });
    const t = setInterval(() => simpan(), KIRIM_MS);
    return () => {
      clearInterval(t);
      for (const m of macam) k.removeEventListener(m, gerak, { capture: true });
    };
  }, [pdf]);
  useEffect(() => {
    if (!pdf) return;
    if (mulai > 1) keHalaman(Math.min(mulai, pdf.halaman));
    gulir(); // berkas yang semuanya muat di layar tidak pernah digulir
  }, [pdf]);
  // Disimpan sesudah berhenti menggulir sebentar, bukan di tiap halaman yang lewat.
  useEffect(() => {
    if (!pdf) return;
    const t = setTimeout(() => {
      if (lihat.current !== tersimpan.current) simpan();
    }, 600);
    return () => clearTimeout(t);
  }, [kini, pdf]);
  // Pindah aplikasi, mengunci HP, atau memuat ulang tidak menunggu jeda itu.
  useEffect(() => {
    const pergi = () => {
      if (document.visibilityState === 'hidden') {
        waktu.current?.jeda(Date.now());
        simpan(true);
      } else waktu.current?.lanjut(Date.now());
    };
    document.addEventListener('visibilitychange', pergi);
    const tinggal = () => simpan(true);
    window.addEventListener('pagehide', tinggal);
    return () => {
      document.removeEventListener('visibilitychange', pergi);
      window.removeEventListener('pagehide', tinggal);
    };
  }, []);

  const gulir = () => {
    const w = isi.current;
    if (!w || !pdf) return;
    if (w.scrollTop + w.clientHeight >= w.scrollHeight - 4) return setKini(pdf.halaman); // di dasar: halaman terakhir yang pendek tidak pernah sampai ke atas layar
    const tengah = w.getBoundingClientRect().top + w.clientHeight / 3;
    let a = 0;
    let z = w.children.length - 1;
    while (a < z) {
      const m = (a + z + 1) >> 1;
      if (w.children[m]!.getBoundingClientRect().top <= tengah) a = m;
      else z = m - 1;
    }
    setKini(a + 1);
  };

  return (
    <dialog
      ref={kotak}
      class="pembaca"
      aria-label={berkas.nama}
      onCancel={(e) => {
        e.preventDefault();
        onTutup(isiKini(true));
      }}
    >
      <div class="pembaca-atas">
        <p class="pembaca-nama">{berkas.nama}</p>
        {pdf && (
          <label class="pembaca-hal">
            <input
              type="text"
              inputMode="numeric"
              aria-label="Halaman"
              value={String(kini)}
              onChange={(e) => {
                const i = e.target as HTMLInputElement;
                const n = Number(i.value);
                i.blur();
                if (Number.isInteger(n) && n >= 1 && n <= pdf.halaman) keHalaman(n);
                else i.value = String(kini);
              }}
            />
            <span>{`/ ${pdf.halaman.toLocaleString('id-ID')}`}</span>
          </label>
        )}
        <button type="button" class="tombol-ikon" aria-label="Tutup" title="Tutup" onClick={() => onTutup(isiKini(true))}><Ikon nama="tutup" /></button>
      </div>
      {pdf ? (
        <div class="pembaca-isi" ref={isi} onScroll={gulir} tabIndex={0} aria-label="Isi berkas">
          {Array.from({ length: pdf.halaman }, (_, i) => <Lembar key={i} pdf={pdf} n={i + 1} bentuk={bentuk} wadah={isi} />)}
        </div>
      ) : (
        <p class={galat ? 'kosong galat' : 'kosong'} role="status">{galat ? 'Berkas ini belum bisa dibuka. Coba lagi.' : 'Memuat'}</p>
      )}
    </dialog>
  );
}

function Lembar({ pdf, n, bentuk, wadah }: { pdf: Pdf; n: number; bentuk: number; wadah: { current: HTMLDivElement | null } }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dekat, setDekat] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.aspectRatio = String(1 / bentuk); // tempatnya disediakan sebelum halamannya digambar, supaya guliran tidak melompat
    const p = new IntersectionObserver((e) => setDekat(e[e.length - 1]!.isIntersecting), { root: wadah.current, rootMargin: DEKAT });
    p.observe(el);
    return () => p.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!dekat || !el) return;
    const k = document.createElement('canvas');
    const kerja = pdf.gambar(n, k, Math.min(PIKSEL_MAKS, Math.round(el.clientWidth * Math.max(2, window.devicePixelRatio || 1))));
    let lepas = false;
    kerja.selesai
      .then(() => {
        if (lepas || k.width === 0) return;
        el.style.aspectRatio = `${k.width} / ${k.height}`;
        el.replaceChildren(k);
      })
      .catch(() => undefined);
    return () => {
      lepas = true;
      kerja.batal();
      el.replaceChildren();
      k.width = 0;
      k.height = 0;
    };
  }, [dekat]);
  return <div class="lembar" ref={ref} data-hal={n} role="img" aria-label={`Halaman ${n}`} />;
}
