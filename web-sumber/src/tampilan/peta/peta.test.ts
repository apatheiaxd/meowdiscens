import { describe, expect, it } from 'vitest';
import { gayaBola, jariBola, jariKe, urutanJari } from './bola';
import { fillLinkPositions } from './galaxy/render/linkCurves';
import { BIASA, TAG, lebihBerarti, pecahKata, pembaca, tagDari } from './hubungan';
import { jaringanSaraf } from './latar';
import { AWAL, GESER, LATAR, PALET, peringkat, rapikan, ronaKelompok, ronaTingkat, warnaPalet } from './peta';
import { PISAH_MAKS, pisahkanGaris, type GarisMesin } from './pisah';
import { BENTUK, tataLetak } from './tata';
import { ALAT, setengahPandang, ukurPeta } from './ukuran';

describe('pilihan tampilan peta (#141, #142, #143)', () => {
  it('simpanan yang rusak atau asing kembali ke bawaan', () => {
    for (const x of [null, undefined, 'x', 3, [], { titik: 'besar', gaya: 'x', dimensi: 4, warna: '<b>', putar: 'ya' }]) expect(rapikan(x)).toEqual(AWAL);
    expect(rapikan({ __proto__: { palet: 'x' }, lain: 1 })).toEqual(AWAL);
  });
  it('angka di luar batas dijepit, yang sah dipakai', () => {
    const r = rapikan({ versi: 4, titik: 99, garis: -1, dimensi: 2, warna: 'kuis', palet: 'aurora', kualitas: 'hemat', yatim: true, tag: false });
    expect(r).toMatchObject({ titik: GESER.titik[1], garis: 0, dimensi: 2, warna: 'kuis', palet: 'aurora', kualitas: 'hemat', yatim: true, tag: false });
  });
  it('simpanan zaman galaksi: warnanya tetap, ukuran dan gayanya diganti bola neuron', () => {
    expect(rapikan({ gaya: 'spiral', pipih: 0.75, bintang: true, garis: 0.14, tolak: 300, palet: 'sunset', warna: 'hubungan' })).toEqual({ ...AWAL, palet: 'sunset', warna: 'hubungan' });
    expect(JSON.stringify(AWAL)).not.toMatch(/gaya|bintang|kabut|debu|spiral|pipih/);
  });
  it('titiknya tanpa nama, juga bagi yang dulu menyimpannya; pilihan sesudah itu dihormati (#144)', () => {
    expect(AWAL.simpul).toBe(false);
    for (const versi of [2, 3]) expect(rapikan({ versi, nama: 2, garis: 0.5 })).toMatchObject({ simpul: false, nama: 1, garis: 0.5 });
    expect(rapikan({ versi: 4, nama: 0 })).toMatchObject({ simpul: false, nama: 1 });
    expect(rapikan({ versi: 4, nama: 0.6 })).toMatchObject({ simpul: true, nama: 0.6 });
    expect(rapikan({ versi: 5, simpul: true, tag: false })).toMatchObject({ simpul: true, tag: false, nama: 1 });
    expect(rapikan({ versi: 5, simpul: 'ya' }).simpul).toBe(false);
  });
  it('latarnya jaringan saraf, bisa diganti, dan yang asing ditolak (#144)', () => {
    expect(AWAL.latar).toBe('saraf');
    for (const [l] of LATAR) expect(rapikan({ versi: 4, latar: l }).latar).toBe(l);
    expect(rapikan({ versi: 4, latar: 'galaksi' }).latar).toBe('saraf');
  });
  it('bawaan ada di dalam batas penggeser, semua garis tampil, dan paletnya ada', () => {
    for (const [k, [a, b]] of Object.entries(GESER)) expect(AWAL[k as 'titik'] >= a && AWAL[k as 'titik'] <= b).toBe(true);
    expect(AWAL.banyak).toBe(1);
    for (const [id] of PALET.slice(1)) expect(warnaPalet(id)?.length).toBeGreaterThan(2);
  });
  it('peringkat: nilai sama mendapat peringkat sama, terkecil 0, terbesar 1', () => {
    expect(peringkat([5, 1, 5, 3])).toEqual([1, 0, 1, 0.5]);
    expect(peringkat(['2026-12-01', '', '2026-12-25'])).toEqual([0.5, 0, 1]);
    expect(peringkat([7, 7])).toEqual([1, 1]);
  });
  it('dua puluhan bidang mendapat rona yang berbeda', () => {
    expect(new Set(Array.from({ length: 24 }, (_, i) => ronaKelompok(i, true))).size).toBe(24);
    expect(ronaTingkat(0, true)).not.toBe(ronaTingkat(1, true));
  });
});

const acak = (b: number) => () => (b = (b * 16807) % 2147483647) / 2147483647;
const lebar = (p: ArrayLike<number>, c: number) => {
  const v = Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + c]);
  const r = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - r) ** 2, 0) / v.length);
};

describe('bola neuron (#143)', () => {
  const r = acak(11), n = 160;
  const titik = Array.from({ length: n }, (_, i): [string, string, number] => [`t${i}`, `bidang ${i % 4}`, 3]);
  const garis = Array.from({ length: n * 3 }, () => Math.floor(r() * n));
  const p = tataLetak(titik, garis);
  it('bentuknya bola, bukan piringan: tingginya tidak kalah dari lebarnya', () => {
    const [x, y, z] = [0, 1, 2].map((c) => lebar(p, c));
    expect(Math.min(x, y, z) / Math.max(x, y, z)).toBeGreaterThan(0.7);
  });
  it('titik sebidang berkumpul di satu wilayah', () => {
    const jarak = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
    let dalam = 0, luar = 0, a = 0, b = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (i % 4 === j % 4) [dalam, a] = [dalam + jarak(i, j), a + 1]; else [luar, b] = [luar + jarak(i, j), b + 1];
    expect(dalam / a).toBeLessThan((luar / b) * 0.9);
  });
  it('diteruskan dari letak kemarin: hampir tidak berpindah', () => {
    const q = tataLetak(titik, garis, { lama: (i) => p.slice(i * 3, i * 3 + 3) });
    const pindah = titik.map((_, i) => Math.hypot(...[0, 1, 2].map((c) => q[i * 3 + c] - p[i * 3 + c]))).sort((a, b) => a - b);
    expect(pindah[n / 2]).toBeLessThan(2 * jariBola(n, AWAL.tolak, AWAL.jarak, false) * 0.3);
    expect(BENTUK).toMatch(/^bola/);
  });
  it('titik yang semuanya di satu sisi kembali mengelilingi pusat: bolanya tidak boleh menjadi separuh', () => {
    const b = Array.from({ length: 600 }, () => ({ x: 60 + r() * 100, y: r() * 100 - 50, z: r() * 100 - 50, vx: 0, vy: 0, vz: 0 }));
    const g = gayaBola(200, AWAL.rongga, false, b.map(() => 'satu'));
    g.initialize?.(b as never, () => 0.5, 3);
    for (let k = 0; k < 200; k++) {
      g(0.3);
      for (const t of b) for (const [c, v] of [['x', 'vx'], ['y', 'vy'], ['z', 'vz']] as const) t[c] += t[v] *= 0.6;
    }
    const pusat = (['x', 'y', 'z'] as const).map((c) => b.reduce((j, t) => j + t[c], 0) / b.length);
    expect(Math.hypot(...pusat) / 200).toBeLessThan(0.1);
  });
  it('isinya merata dari rongga sampai kulit, di 3D dan 2D', () => {
    expect(jariKe(1, 0.3, false)).toBeCloseTo(1);
    expect(jariKe(0, 0.3, false)).toBeCloseTo(0.3);
    expect(jariKe(0.25, 0, true)).toBeCloseTo(0.5);
    expect([...urutanJari(3, (i) => [9, 1, 4][i])]).toEqual([2.5 / 3, 0.5 / 3, 1.5 / 3]);
    expect(() => gayaBola(1, 0, true, [])(1)).not.toThrow();
  });
});

describe('latar jaringan saraf (#144)', () => {
  const j = jaringanSaraf(60);
  it('semua letaknya sah, selalu di belakang kamera yang berjarak 1 dari pusat, dan tiap ujung ruas punya terang', () => {
    expect(j.sel.length).toBe(180);
    expect(j.terang.length).toBe(j.ruas.length / 3);
    expect([...j.sel, ...j.ruas, ...j.terang].every(Number.isFinite)).toBe(true);
    const jauh = Array.from({ length: j.ruas.length / 3 }, (_, i) => Math.hypot(j.ruas[i * 3], j.ruas[i * 3 + 1], j.ruas[i * 3 + 2]));
    expect(Math.min(...jauh)).toBeGreaterThan(1.5);
    expect(Math.min(...j.terang)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...j.terang)).toBeLessThanOrEqual(1);
  });
  it('mengelilingi peta dari segala arah, dan selalu sama tiap dibuka', () => {
    for (let c = 0; c < 3; c++) for (const s of [1, -1]) expect(Array.from({ length: 60 }, (_, i) => j.sel[i * 3 + c] * s).filter((x) => x > 1).length).toBeGreaterThan(6);
    expect(jaringanSaraf(60).ruas).toEqual(j.ruas);
  });
});

describe('ukuran peta menurut layar (#144)', () => {
  const layar = (lebar: number, tinggi: number, lain = 108) => ukurPeta({ lebar, layar: tinggi, atas: 200, lain, panel: 312 });
  it('peta dan legendanya pas satu layar, tidak gepeng dan tidak lebih tinggi dari layar', () => {
    for (const [w, t] of [[326, 640], [356, 844], [385, 915], [719, 1024], [721, 768], [1042, 650], [1593, 940], [2236, 1300], [976, 2560]]) {
      const { sisi, tinggi } = layar(w, t);
      const kanvas = sisi ? w - 312 : w;
      expect(tinggi + 108).toBeLessThan(t);
      expect(tinggi / kanvas).toBeLessThanOrEqual(1.26);
      if (t > 700 && tinggi < kanvas * 1.24) expect(200 + tinggi + 108).toBeGreaterThan(t - 80);      // sisa layarnya terpakai
    }
  });
  it('membuka rincian di samping peta tidak mengubah tinggi petanya', () => {
    const t = (lebar: number) => ukurPeta({ lebar, layar: 650, atas: 112, lain: 37, panel: 0 }).tinggi;
    expect(t(754)).toBe(t(1110));
  });
  it('panelnya di samping di layar lebar dan di HP yang dimiringkan, selain itu di bawah', () => {
    expect([layar(1042, 650), layar(812, 390), layar(356, 844), layar(721, 768)].map((x) => x.sisi)).toEqual([true, true, false, false]);
  });
  it('sudut pandangnya mengikuti sisi yang tersempit dan tidak tertutup tombol alat', () => {
    const tan = (w: number, h: number) => Math.tan(setengahPandang(60, w, h)) / Math.tan(Math.PI / 6);
    expect(tan(356, 445)).toBeCloseTo(356 / 445);
    expect(tan(1278, 640)).toBeCloseTo((640 - ALAT) / 640);
    expect(tan(500, 100)).toBeCloseTo(0.6);
  });
});

describe('garis yang dipisahkan (#143)', () => {
  const K = 12;
  const lengkung = (p: Float32Array, g: GarisMesin[]) => {
    const out = new Float32Array(g.length * K * 6);
    fillLinkPositions(out, p, g, K, 0.6);
    return (i: number) => [0, 1, 2].map((c) => out[(i * K + K / 2) * 6 + c]);
  };
  const beda = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  it('garis yang bertumpuk persis menjadi berjauhan, di 3D maupun 2D', () => {
    const p = Float32Array.from([-50, 0, 0, 50, 0, 0, -50, 0, 1, 50, 0, 1, -50, 0, 2, 50, 0, 2]);
    for (const datar of [false, true]) {
      const g: GarisMesin[] = [{ source: 0, target: 1 }, { source: 2, target: 3 }, { source: 4, target: 5 }];
      const awal = lengkung(p, g);
      expect(beda(awal(0), awal(1))).toBeLessThan(35);
      pisahkanGaris(p, g, 0.6, datar).forEach((t, i) => (g[i].tekuk = t));
      const m = lengkung(p, g);
      expect(Math.min(beda(m(0), m(1)), beda(m(1), m(2)), beda(m(0), m(2)))).toBeGreaterThan(5);
      if (datar) expect(g.every((x) => Math.abs((x.tekuk as number[])[1]) < 1e-9)).toBe(true);
    }
  });
  it('garis menghindari bola yang bukan ujungnya', () => {
    const p = Float32Array.from([-50, 0, 0, 50, 0, 0, 0, 9, 0]);
    const g: GarisMesin[] = [{ source: 0, target: 1 }];
    g[0].tekuk = pisahkanGaris(p, g, 0.6)[0];
    expect(beda(lengkung(p, g)(0), [0, 9, 0])).toBeGreaterThan(5);
  });
  it('peta besar tidak dihitung berpasangan, tetapi tiap garis tetap mendapat arah yang sah', () => {
    const r = acak(5), p = Float32Array.from({ length: 900 }, () => r() * 100);
    const g = Array.from({ length: PISAH_MAKS + 50 }, () => ({ source: Math.floor(r() * 300), target: Math.floor(r() * 300) }));
    expect(pisahkanGaris(p, g, 0.6).every((t) => t.length === 3 && t.every(Number.isFinite))).toBe(true);
  });
});

describe('tag garis (#143)', () => {
  const baca = (teks: string, ...nama: string[]) => {
    const t = pecahKata(teks), p = pembaca(t);
    return nama.map((x) => TAG[p(t.kata.indexOf(x), 1)][0]);
  };
  it('kata sebelum nama catatan menjadi tagnya; tanpa petunjuk = Terhubung dengan', () => {
    expect(baca('Mamalia laut seperti paus.', 'paus')).toEqual(['Contoh']);
    expect(baca('Inti adalah bagian dari sel.', 'sel')).toEqual(['Bagian dari']);
    expect(baca('Ia hidup pada akhir abad renaisans', 'renaisans')).toEqual(['Pada masa']);
    expect(baca('Cahaya matahari dan klorofil.', 'klorofil')).toEqual(['Terhubung dengan']);
    expect(tagDari('')).toBe(BIASA);
  });
  it('deretan "seperti A, B, dan C" memakai tag yang sama, tetapi tidak melewati kalimat', () => {
    expect(baca('Contohnya banyak, seperti paus, lumba, dan anjing. Kucing tidur.', 'paus', 'lumba', 'anjing', 'kucing')).toEqual(['Contoh', 'Contoh', 'Contoh', 'Terhubung dengan']);
  });
  it('tiap tag satu sampai tiga kata, punya sebutan dari dua arah, dan yang khusus menang', () => {
    for (const t of TAG) for (const x of t) expect(x.split(' ').length).toBeLessThanOrEqual(3);
    expect(new Set(TAG.map((t) => t[0])).size).toBe(TAG.length);
    expect(TAG.length).toBeLessThanOrEqual(36);                          // satu huruf basis 36 di berkas Cecilia
    expect(TAG[lebihBerarti(1, 2)][0]).toBe('Contoh');
    expect(lebihBerarti(2, 0)).toBe(2);
  });
});
