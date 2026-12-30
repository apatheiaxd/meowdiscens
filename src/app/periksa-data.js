// #48 (23 Des): pemeriksa data Meowdiscens satu akun. HANYA MEMBACA (basis data dibuka baca-saja); pola Anki "Check Database" (daftar masalah
// tetap, masing-masing dihitung) dan Paperless sanity checker (tiga tingkat, hanya melapor). Perbaikan ada di rawat-data.js, terpisah.
// Keluarannya hitungan dan id acak; isi catatan tidak pernah ikut kecuali diminta (`isi`) untuk akun yang diizinkan pemanggil.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { countWords, wibDay } from './rules.js';
import { userDbFile } from './sync.js';
import { inti } from './manual.js';
import { ringkasGalat } from './ai/catat.js';
import { intiTanya, soalSama, bersihkanSoal, menyebutCatatan, menyebutPenulis } from './ai/pagar.js';

const HARI = 86400_000;
export const TINGKAT = Object.freeze(['merusak', 'perlu-dilihat', 'catatan']);
const J = (t, d) => { try { return JSON.parse(t); } catch { return d; } };
const kataIsi = (s) => new Set(String(s ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter((w) => w.length >= 4));
const mirip = (A, B) => { if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };
/** Tulisan yang hampir pasti bukan catatan: kurang dari 3 kata bermakna, atau kata yang itu-itu saja. */
export function acak(teks) {
  const w = String(teks ?? '').toLowerCase().normalize('NFC').split(/\s+/).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).slice(0, 100); if (countWords(teks) < 3) return true;   // 100 kata pertama: kata berulang wajar pada tulisan panjang
  if (w.length >= 6 && new Set(w).size / w.length < 0.25) return true;
  const huruf = w.filter((x) => /\p{L}/u.test(x)); const ganjil = huruf.filter((x) => /(.)\1{3,}/u.test(x) || (x.length >= 6 && !/[aeiouyàâéèêëîïôûùü]/i.test(x)));
  return huruf.length > 0 && ganjil.length / huruf.length > 0.5;
}

/** Daftar masalah: kode, tingkat, kalimat untuk pemilik, akibat, perbaikan ('bisa' tanpa menghapus | 'hapus' = butuh persetujuan | null), dan pencarinya. */
export const MASALAH = Object.freeze([
  { kode: 'berkas-rusak', tingkat: 'merusak', kata: 'Berkas basis data rusak', akibat: 'Sebagian data bisa tidak terbaca.', perbaikan: null, cari: (c) => c.db.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]).filter((x) => x !== 'ok').map((_, i) => `baris-${i + 1}`) },
  { kode: 'polished-terpotong', tingkat: 'merusak', kata: 'Catatan rapi yang jauh lebih pendek dari sumbernya', akibat: 'Sebagian isi catatan mentahnya tidak ikut (bug lama saat melebur).', perbaikan: 'bisa', cari: (c) => c.node.filter((n) => { const s = n.ids.map((i) => c.raw.get(i)).filter(Boolean).reduce((a, r) => a + countWords(r.teks), 0); return !n.diubah_manual && s >= 80 && countWords(n.teks) < s * 0.4; }).map((n) => n.id) },
  { kode: 'kuis-rusak', tingkat: 'merusak', kata: 'Soal kuis tanpa pilihan lengkap atau tanpa kunci', akibat: 'Tidak bisa dijawab atau selalu dinilai salah.', perbaikan: 'bisa', cari: (c) => c.db.prepare("SELECT s.id, s.pilihan, j.kunci FROM soal s LEFT JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.tipe = 'kuis' AND s.status = 'antre'").all().filter((s) => { const p = J(s.pilihan, null); return !p || ['A', 'B', 'C', 'D'].some((h) => !String(p[h] ?? '').trim()) || !['A', 'B', 'C', 'D'].includes(s.kunci); }).map((s) => s.id) },
  { kode: 'paket-hilang', tingkat: 'merusak', kata: 'Pesan paket yang berkasnya tidak ada', akibat: 'Tombol tambahkan akan gagal.', perbaikan: null, cari: (c) => c.db.prepare('SELECT id, paket FROM inbox WHERE paket IS NOT NULL').all().filter((i) => { const k = J(i.paket, {})?.id; return !/^k[0-9a-f]{16}$/.test(String(k)) || !fs.existsSync(path.join(c.dir, 'paket', `${k}.txt`)); }).map((i) => i.id) },
  { kode: 'raw-macet', tingkat: 'perlu-dilihat', kata: 'Catatan mentah yang lebih dari 7 hari belum dirapikan', akibat: 'Tidak menjadi catatan rapi dan jarang dipakai sebagai bahan.', perbaikan: 'bisa', cari: (c) => { const ada = new Set(c.node.flatMap((n) => n.ids)); return [...c.raw.values()].filter((r) => r.jenis !== 'jawaban_kuis' && !r.dihapus && !ada.has(r.id) && String(r.teks).trim() && c.now - r.diterima > 7 * HARI).map((r) => r.id); } },
  { kode: 'nilai-macet', tingkat: 'perlu-dilihat', kata: 'Jawaban esai yang berhenti dinilai karena AI sedang mati', akibat: 'Tidak pernah mendapat nilai.', perbaikan: 'bisa', cari: (c) => c.db.prepare("SELECT soal_id AS id FROM nilai WHERE status = 'gagal' AND (catatan IS NULL OR catatan = 'model-gagal')").all().map((r) => r.id) },
  { kode: 'polished-yatim', tingkat: 'perlu-dilihat', kata: 'Catatan rapi yang semua sumbernya sudah kamu hapus', akibat: 'Tidak tampil di graf, tetapi masih tersimpan.', perbaikan: 'hapus', cari: (c) => c.node.filter((n) => n.ids.length && n.ids.every((i) => !c.raw.get(i) || c.raw.get(i).dihapus)).map((n) => n.id) },
  { kode: 'polished-kembar', tingkat: 'perlu-dilihat', kata: 'Catatan rapi yang isinya hampir sama', akibat: 'Bahan soal berulang.', perbaikan: null, cari: (c) => { const k = c.node.map((n) => kataIsi(n.teks)); const out = new Set(); for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) if (mirip(k[i], k[j]) >= 0.9) out.add(c.node[j].id); return [...out]; } },
  { kode: 'raw-acak', tingkat: 'perlu-dilihat', kata: 'Tulisan yang tampak bukan catatan', akibat: 'Bisa ikut menjadi catatan rapi atau soal.', perbaikan: null, cari: (c) => [...c.raw.values()].filter((r) => r.jenis === 'hasil_belajar' && !r.dihapus && acak(r.teks)).map((r) => r.id) },
  { kode: 'topik-kembar', tingkat: 'perlu-dilihat', kata: 'Topik yang sama tercatat dua kali', akibat: 'Muncul dua kali di Learning List.', perbaikan: 'bisa', cari: (c) => { const m = new Map(); const out = []; for (const t of c.db.prepare("SELECT id, judul FROM topik WHERE status = 'antre' ORDER BY dibuat, id").all()) { const k = inti(t.judul); if (m.has(k)) out.push(t.id); else m.set(k, t.id); } return out; } },
  { kode: 'soal-tanpa-sumber', tingkat: 'perlu-dilihat', kata: 'Soal yang catatan asalnya sudah tidak ada', akibat: 'Menanyakan hal yang sudah kamu hapus.', perbaikan: 'bisa', cari: (c) => { const pol = new Map(c.node.map((n) => [n.id, n])); return c.db.prepare("SELECT s.id, j.sumber FROM soal s LEFT JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.status = 'antre'").all().filter((s) => { const ids = J(s.sumber, []).map(String); return !ids.length || !ids.some((i) => (c.raw.get(i) && !c.raw.get(i).dihapus) || (pol.get(i) && pol.get(i).ids.some((r) => c.raw.get(r) && !c.raw.get(r).dihapus))); }).map((s) => s.id); } },
  { kode: 'soal-kembar', tingkat: 'perlu-dilihat', kata: 'Soal yang menanyakan hal yang sama dengan soal lain', akibat: 'Pertanyaan yang sama muncul berulang.', perbaikan: 'bisa', cari: (c) => { const out = []; for (const tipe of ['kuis', 'essay']) { const ada = []; for (const s of c.db.prepare("SELECT id, pertanyaan FROM soal WHERE status = 'antre' AND tipe = ? ORDER BY dibuat, urutan, id").all(tipe)) { const k = intiTanya(bersihkanSoal(s.pertanyaan)); if (ada.some((x) => soalSama(x, k))) out.push(s.id); else ada.push(k); } } return out; } },
  { kode: 'soal-menyebut-catatan', tingkat: 'perlu-dilihat', kata: 'Soal yang menyebut catatan atau penulisnya', akibat: 'Tidak jelas bila dibaca tanpa catatannya.', perbaikan: 'bisa', cari: (c) => { const pol = new Map(c.node.map((n) => [n.id, n])); return c.db.prepare("SELECT s.id, s.pertanyaan, j.sumber FROM soal s LEFT JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.status = 'antre'").all().filter((s) => bersihkanSoal(s.pertanyaan) !== String(s.pertanyaan).replace(/\s+/g, ' ').trim() || menyebutCatatan(s.pertanyaan) || menyebutPenulis(s.pertanyaan, J(s.sumber, []).map((i) => (c.raw.get(String(i)) || pol.get(String(i)))?.teks || '').join('\n'))).map((s) => s.id); } },
  { kode: 'indeks-cari', tingkat: 'perlu-dilihat', kata: 'Daftar pencarian tidak sama dengan datanya', akibat: 'Sebagian catatan tidak ditemukan saat dicari.', perbaikan: 'bisa', cari: (c) => { if (!c.db.prepare("SELECT 1 FROM meta WHERE k = 'cari_v1'").get()) return []; const n = (q) => c.db.prepare(q).get().n; const beda = []; if (n("SELECT COUNT(*) AS n FROM cari_fts WHERE ruang = 'topik'") !== n('SELECT COUNT(*) AS n FROM topik')) beda.push('topik'); if (n("SELECT COUNT(*) AS n FROM cari_fts WHERE ruang = 'raw'") !== n('SELECT COUNT(*) AS n FROM raw WHERE dihapus IS NULL')) beda.push('raw'); if (n("SELECT COUNT(*) AS n FROM cari_fts WHERE ruang = 'polished'") !== n('SELECT COUNT(*) AS n FROM polished_node')) beda.push('polished'); return beda; } },
  { kode: 'topik-tanpa-bidang', tingkat: 'catatan', kata: 'Topik tanpa bidang', akibat: 'Tidak ikut Focus Mode.', perbaikan: null, cari: (c) => c.db.prepare("SELECT id, bidang FROM topik WHERE status = 'antre'").all().filter((t) => !J(t.bidang, []).length).map((t) => t.id) },
  { kode: 'soal-tanpa-kunci', tingkat: 'catatan', kata: 'Soal esai tanpa kunci', akibat: 'Jawabannya tidak bisa dinilai.', perbaikan: null, cari: (c) => c.db.prepare("SELECT s.id FROM soal s LEFT JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.tipe = 'essay' AND s.status = 'antre' AND j.kunci IS NULL").all().map((s) => s.id) },
  { kode: 'paket-yatim', tingkat: 'catatan', kata: 'Berkas paket yang pesannya sudah tidak ada', akibat: 'Memakan sedikit tempat.', perbaikan: 'hapus', cari: (c) => { const pakai = new Set(c.db.prepare('SELECT paket FROM inbox WHERE paket IS NOT NULL').all().map((i) => J(i.paket, {})?.id)); let f = []; try { f = fs.readdirSync(path.join(c.dir, 'paket')); } catch { /* tidak ada */ } return f.map((x) => x.replace(/\.txt$/, '')).filter((x) => /^k[0-9a-f]{16}$/.test(x) && !pakai.has(x)); } },
  { kode: 'inbox-lama', tingkat: 'catatan', kata: 'Pesan yang lebih dari 30 hari belum dibaca', akibat: 'Tidak ada.', perbaikan: null, cari: (c) => c.db.prepare('SELECT id FROM inbox WHERE dibaca IS NULL AND waktu < ?').all(c.now - 30 * HARI).map((i) => i.id) },
  { kode: 'raw-terhapus-lama', tingkat: 'catatan', kata: 'Catatan yang kamu hapus lebih dari 30 hari lalu dan masih tersimpan', akibat: 'Belum benar-benar dibuang.', perbaikan: 'hapus', cari: (c) => [...c.raw.values()].filter((r) => r.dihapus && c.now - r.dihapus > 30 * HARI).map((r) => r.id) },
  { kode: 'salinan-lama', tingkat: 'catatan', kata: 'Salinan basis data sisa perawatan', akibat: 'Memakan tempat dan memuat catatan lama.', perbaikan: 'hapus', cari: (c) => { try { return fs.readdirSync(c.dir).filter((f) => /\.sebelum-.*\.db$/.test(f)); } catch { return []; } } },
]);

function bukaBaca(file) { const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite'); return new DatabaseSync(file, { readOnly: true }); }
/** @returns {{uid:string, ukuran_mb:number, jumlah:object, temuan:object[]}|null} null = akun belum punya data */
export function periksa(uid, { now = Date.now(), contoh = 5, isi = false } = {}) {
  const file = userDbFile(uid); if (!fs.existsSync(file)) return null;
  const db = bukaBaca(file);
  try {
    const n = (q, ...a) => { try { return db.prepare(q).get(...a).n; } catch { return null; } };
    const c = { db, now, dir: path.dirname(file), raw: new Map(db.prepare('SELECT id, jenis, teks, diterima, dihapus FROM raw').all().map((r) => [r.id, r])),
      node: db.prepare('SELECT * FROM polished_node').all().map((x) => ({ ...x, ids: J(x.sumber, []).map(String) })) };
    const ambil = (id) => { const r = c.raw.get(id) || c.node.find((x) => x.id === id) || db.prepare('SELECT judul AS teks FROM topik WHERE id = ?').get(id) || db.prepare('SELECT pertanyaan AS teks FROM soal WHERE id = ?').get(id); return r ? String(r.teks).replace(/\s+/g, ' ').slice(0, 80) : null; };
    const temuan = [];
    for (const m of MASALAH) {
      let ids; try { ids = m.cari(c); } catch (e) { temuan.push({ kode: m.kode, tingkat: 'catatan', kata: m.kata, jumlah: null, galat: ringkasGalat(e) }); continue; }
      if (ids.length) temuan.push({ kode: m.kode, tingkat: m.tingkat, kata: m.kata, akibat: m.akibat, jumlah: ids.length, perbaikan: m.perbaikan, id: ids.slice(0, contoh), ...(isi ? { isi: ids.slice(0, contoh).map(ambil).filter(Boolean) } : {}) });
    }
    temuan.sort((a, b) => TINGKAT.indexOf(a.tingkat) - TINGKAT.indexOf(b.tingkat) || (b.jumlah || 0) - (a.jumlah || 0));
    return { hari: wibDay(now), ukuran_mb: Number((fs.statSync(file).size / 1048576).toFixed(1)), temuan, jumlah: {
      raw: n('SELECT COUNT(*) AS n FROM raw WHERE dihapus IS NULL'), raw_dihapus: n('SELECT COUNT(*) AS n FROM raw WHERE dihapus IS NOT NULL'), polished: c.node.length,
      topik_antre: n("SELECT COUNT(*) AS n FROM topik WHERE status = 'antre'"), topik_selesai: n("SELECT COUNT(*) AS n FROM topik WHERE status = 'selesai'"),
      kuis_antre: n("SELECT COUNT(*) AS n FROM soal WHERE status = 'antre' AND tipe = 'kuis'"), esai_antre: n("SELECT COUNT(*) AS n FROM soal WHERE status = 'antre' AND tipe = 'essay'"),
      soal_dijawab: n("SELECT COUNT(*) AS n FROM soal WHERE status = 'dijawab'"), soal_ditahan: n("SELECT COUNT(*) AS n FROM soal WHERE status = 'ditahan'"),
      sesi_kuis: n('SELECT COUNT(*) AS n FROM kuis_sesi'), nilai: n("SELECT COUNT(*) AS n FROM nilai WHERE status = 'ok'"), inbox: n('SELECT COUNT(*) AS n FROM inbox'), inbox_belum_dibaca: n('SELECT COUNT(*) AS n FROM inbox WHERE dibaca IS NULL') } };
  } finally { db.close(); }
}
/** Ringkasan untuk dibaca manusia. */
export function teksLaporan(r, nama = 'akun ini') {
  if (!r) return `Belum ada data Meowdiscens untuk ${nama}.`;
  const j = r.jumlah; const out = [`Data Meowdiscens ${nama} · ${r.hari} · ${r.ukuran_mb} MB`, `Catatan mentah ${j.raw} (dihapus ${j.raw_dihapus}) · catatan rapi ${j.polished} · topik ${j.topik_antre} menunggu, ${j.topik_selesai} selesai`,
    `Soal: kuis ${j.kuis_antre}, esai ${j.esai_antre} siap · ${j.soal_dijawab} dijawab, ${j.soal_ditahan} disisihkan · sesi kuis ${j.sesi_kuis} · nilai ${j.nilai} · Inbox ${j.inbox} (${j.inbox_belum_dibaca} belum dibaca)`, ''];
  const nm = { merusak: 'MERUSAK', 'perlu-dilihat': 'PERLU DILIHAT', catatan: 'CATATAN' }; const pb = { bisa: 'bisa diperbaiki tanpa menghapus', hapus: 'perbaikannya menghapus, butuh persetujuan' };
  if (!r.temuan.length) out.push('Tidak ada temuan.');
  for (const t of TINGKAT) { const x = r.temuan.filter((y) => y.tingkat === t); if (!x.length) continue; out.push(nm[t]); for (const y of x) { out.push(y.galat ? `- ${y.kata}: tidak bisa diperiksa` : `- ${y.kata}: ${y.jumlah}. ${y.akibat}${pb[y.perbaikan] ? ` (${y.kode}: ${pb[y.perbaikan]})` : ` (${y.kode})`}`); for (const s of y.isi || []) out.push(`    "${s}"`); } }
  return out.join('\n');
}
