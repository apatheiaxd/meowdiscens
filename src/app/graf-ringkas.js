// Graf Meowdiscens untuk konsol (audit 23 Des bagian 8): bentuk jaringannya saja, TANPA isi, istilah, id asli, atau uid. Ditulis ke
// data/state/graf/<label akun>-<ruang>.json; konsol membaca berkasnya, tanpa token dan tanpa membuka basis data. Bentuk = berkas graf Cecilia.
// Judul dan nama bidang hanya ikut bila orang itu sendiri menyalakan "Izinkan developer melihat data" (bawaan mati).
import fs from 'node:fs';
import path from 'node:path';
import { graf } from './visual.js';
import { izinDeveloper, userDb } from './sync.js';
import { petaBidangRaw } from './bank.js';
import { TAG } from './hubungan.js';
import { akun as label, ringkasGalat, stateDir } from './ai/catat.js';

/** Tag garis menjadi [nomor di TAG, dibaca terbalik?]: hanya jenis hubungannya, tanpa kata dari catatannya. */
const nomorTag = (t) => { const i = TAG.findIndex((x) => t?.[0] === x[0] && t?.[1] === x[1]); if (i >= 0) return [i, false]; const k = TAG.findIndex((x) => t?.[1] === x[0] && t?.[0] === x[1]); return k >= 0 ? [k, true] : [0, false]; };
export const grafDir = () => path.join(stateDir(), 'graf');
/** Murni: hasil `graf()` → bentuk ringkas. bidangRaw: Map id Raw → nama bidang (ruang raw). */
export function ringkas(g, ruang, { judul = false, bidangRaw = null, dibuat = new Date().toISOString() } = {}) {
  const bidang = new Map(); const noBidang = (id, nama) => { if (!bidang.has(id)) bidang.set(id, { nama, catatan: 0 }); return id; };
  const milik = new Map(); const induk = new Map();
  for (const s of g.simpul) if (s.jenis === 'bidang') noBidang(s.id, s.label);
  for (const x of g.garis) if (x.jenis === 'induk') { if (bidang.has(x.dari)) { if (!milik.has(x.ke)) milik.set(x.ke, x.dari); } else if (!induk.has(x.ke)) induk.set(x.ke, x.dari); }
  const isi = g.simpul.filter((s) => s.jenis !== 'bidang'); const no = new Map(isi.map((s, i) => [s.id, i]));
  const bidangDari = (s) => { if (bidangRaw && s.jenis === 'catatan') { const b = bidangRaw.get(s.id); return b && b !== 'umum' ? noBidang('b:' + b, b) : null; } return milik.get(s.id) ?? milik.get(induk.get(s.id)) ?? null; };
  const TANPA = ' tanpa'; const punya = isi.map((s) => bidangDari(s) ?? TANPA); if (punya.includes(TANPA)) bidang.set(TANPA, { nama: 'Tanpa bidang', catatan: 0 }); for (const b of punya) bidang.get(b).catatan++;
  const urut = [...bidang.keys()].sort((a, b) => (a === TANPA) - (b === TANPA) || bidang.get(b).catatan - bidang.get(a).catatan || (a < b ? -1 : 1)); const ix = new Map(urut.map((b, i) => [b, i]));
  const derajat = new Array(isi.length).fill(0); const sisi = []; const antar = new Map(); const bobotMaks = Math.max(1, ...g.garis.map((x) => x.bobot || 1));
  for (const x of g.garis) {
    const a = no.get(x.dari), b = no.get(x.ke); if (a === undefined || b === undefined) continue; derajat[a]++; derajat[b]++;
    const [t, balik] = nomorTag(x.tag); sisi.push([balik ? b : a, balik ? a : b, x.jenis === 'induk' ? 1 : Number(((x.bobot || 1) / bobotMaks).toFixed(2)), x.jenis === 'induk' ? 'i' : 's', t]);
    const p = ix.get(punya[a]), q = ix.get(punya[b]); if (p !== q) { const k = p < q ? `${p},${q}` : `${q},${p}`; antar.set(k, (antar.get(k) || 0) + 1); }
  }
  return { v: 1, dibuat, lingkup: ruang, jumlah: { catatan: isi.filter((s) => s.jenis !== 'topik').length, topik: isi.filter((s) => s.jenis === 'topik').length, sisi: sisi.length, yatim: derajat.filter((n) => !n).length },
    bidang: urut.map((b, i) => ({ id: `b${i + 1}`, nama: judul || b === TANPA ? bidang.get(b).nama : `Bidang ${i + 1}`, catatan: bidang.get(b).catatan })), antar: [...antar].map(([k, n]) => [...k.split(',').map(Number), n]).sort((a, b) => b[2] - a[2]),
    simpul: isi.map((s, i) => [String(i + 1), judul ? s.label : null, ix.get(punya[i]), derajat[i], null, s.waktu ? String(s.waktu).slice(0, 10) : null, s.jenis === 'topik' ? 't' : 'c']), sisi };
}
/** Graf satu akun. Dipanggil juga begitu izinnya berubah atau datanya direset, supaya judul lama tidak tertinggal di berkasnya. @returns {string[]} nama berkas yang ditulis */
export function tulisGrafSatu(uid, now = Date.now()) {
  const dir = grafDir(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const db = userDb(uid); const judul = izinDeveloper(db);
  return ['raw', 'polished'].map((ruang) => {
    const g = graf(uid, ruang, { hierarki: true }).body; const f = `${label(uid)}-${ruang}.json`; const t = path.join(dir, f);
    fs.writeFileSync(t + '.tmp', JSON.stringify(ringkas(g, ruang, { judul, bidangRaw: ruang === 'raw' ? petaBidangRaw(db) : null, dibuat: new Date(now).toISOString() })), { mode: 0o600 }); fs.renameSync(t + '.tmp', t); return f;
  });
}
/** Tulis berkas graf tiap akun; berkas akun yang sudah tidak ada dibuang. @returns {number} berkas ditulis */
export function tulisGraf(uids, { now = Date.now(), log = () => {} } = {}) {
  const dir = grafDir(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const ada = new Set(); let n = 0;
  for (const uid of uids) {
    try { for (const ruang of ['raw', 'polished']) ada.add(`${label(uid)}-${ruang}.json`); n += tulisGrafSatu(uid, now).length; } catch (e) { log('graf.gagal', { a: label(uid), err: ringkasGalat(e) }); }
  }
  for (const f of fs.readdirSync(dir)) if (/^[0-9a-f]{6}-(raw|polished)\.json$/.test(f) && !ada.has(f)) fs.rmSync(path.join(dir, f), { force: true });
  return n;
}
