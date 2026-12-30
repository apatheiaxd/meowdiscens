// GET /v1/visual/graf?ruang=raw|polished (kontrak HP 0.1.4 dari sesi laptop, 26 Nov; arahan pemilik "selesaikan").
// Respons: { simpul:[{id, label, jenis, waktu, isi, sumber:[id Raw]}], garis:[{dari, ke, alasan}] }. Hanya data akun itu sendiri.
// raw: satu simpul "catatan" per Raw (hasil_belajar, jawaban_assessment; per entri; tanpa yang dihapus), waktu = dibuat (wajib).
// polished: satu simpul "konsep" per catatan Polished (gabung/lebur/pecah, putaran 7), sumber = id Raw asal. Garis: istilah bersama (putaran 7).
// Murni baca; tidak menulis apa pun. Semua catatan, tanpa batas jumlah.
import { userDb, RAW_JENIS } from './sync.js';
import { iso } from './rules.js';
import { nodeDb } from './kerja.js';
import { petaBidangRaw } from './bank.js';
import { BIASA, TAG, TAMBAHAN, TERDIRI, lebihBerarti, pecahKata, pembaca } from './hubungan.js';

export const VISUAL = Object.freeze({ ruang: ['raw', 'polished'], labelChars: 60, istilahMin: 1, garisPerSimpul: 5, umumMulai: 500, umumMaks: 0.05 });   // putaran 7: satu istilah bersama cukup

const STOP = new Set(('yang dan atau dengan untuk dari pada dalam oleh tentang sebagai adalah serta antara terhadap secara para kepada bagi agar karena juga lebih sangat tidak bukan ' +
  'akan sudah telah masih bisa dapat harus ini itu tersebut seperti setiap semua banyak sedikit menjadi merupakan memiliki mempunyai ketika sehingga namun tetapi kalau bahwa ' +
  'mereka kita kami saya aku kamu dia apa siapa mana bagaimana mengapa kapan where which there their about would could should these those with from into that this have ' +
  'adalah apakah sebuah beberapa sesuatu seseorang setelah sebelum kemudian biasanya misalnya contohnya yaitu yakni terhadap terutama hampir selalu sering jarang pernah ' +
  'begitu begini dengan tanpa hingga sampai sejak selama ketika sambil bahkan hanya cukup sangat paling lebih kurang tetap masih sudah belum bisa dapat harus perlu ' +
  'membuat dibuat menjadi jadinya memiliki punya terjadi melakukan dilakukan menggunakan digunakan berbagai bagian banyak lainnya sendiri bersama hari waktu tahun').split(' '));
const istilah = (t) => new Set(String(t).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w.length >= 5 && !STOP.has(w) && !/^\d+$/.test(w)));
const label = (t) => { const s = String(t).replace(/\s+/g, ' ').trim(); const first = s.split(/(?<=[.!?])\s/)[0] || s; const l = first.length <= VISUAL.labelChars ? first : first.slice(0, VISUAL.labelChars - 1).replace(/\s+\S*$/, '') + '…'; return l || '(kosong)'; };
const isi = (t) => String(t).trim();   // bug -80 (putaran 16): isi simpul tampil utuh; hanya label yang dipendekkan

/**
 * Garis antar simpul (putaran 7): istilah/sebutan bersama (≥ 1, bukan kata sambung), paling banyak 5 garis per simpul, terkuat dulu. Murni.
 * 23 Des (audit O18): dihitung lewat indeks kata → simpul, bukan membandingkan semua pasangan; hasilnya sama, 500 catatan tidak lagi menahan layanan.
 * 25 Des (#142): jumlah catatan tidak dibatasi. Di atas 500 catatan, kata yang ada di lebih dari 5% catatan tidak dihitung: ia tidak menunjukkan hubungan, dan
 * pasangannya bertambah kuadrat (3.000 catatan: 4,5 juta pasang dari satu kata).
 */
export function garisDari(items, { bobot = false } = {}) {
  const tag = bobot ? pemberiTag(items) : null;
  const terms = items.map((x) => istilah(x.teks)); const n = items.length; const milik = new Map();
  terms.forEach((s, i) => { for (const w of s) { const a = milik.get(w); if (a) a.push(i); else milik.set(w, [i]); } });
  if (n > VISUAL.umumMulai) for (const [w, a] of milik) if (a.length > n * VISUAL.umumMaks) { for (const i of a) terms[i].delete(w); milik.delete(w); }
  const ember = []; const hit = new Uint16Array(n);                                         // ember[skor] = pasangan (i*n+j) urut i lalu j
  for (let i = 0; i < n; i++) {
    const kena = []; for (const w of terms[i]) for (const j of milik.get(w)) if (j > i) { if (!hit[j]) kena.push(j); hit[j]++; }
    kena.sort((a, b) => a - b); for (const j of kena) { if (hit[j] >= VISUAL.istilahMin) (ember[hit[j]] ||= []).push(i * n + j); hit[j] = 0; }
  }
  const deg = new Uint8Array(n); const out = [];
  for (let s = ember.length - 1; s > 0; s--) for (const k of ember[s] || []) {
    const i = Math.floor(k / n), j = k % n;
    if (deg[i] >= VISUAL.garisPerSimpul || deg[j] >= VISUAL.garisPerSimpul) continue;
    deg[i]++; deg[j]++; const sama = []; for (const w of terms[i]) if (terms[j].has(w)) { sama.push(w); if (sama.length === 3) break; }
    out.push({ dari: items[i].nid, ke: items[j].nid, alasan: `istilah bersama: ${sama.join(', ')}`, ...(bobot ? { bobot: s, tag: tag(i, j) } : {}) });
  }
  return out;
}

/**
 * Tag tiap garis, tanpa AI: dibaca dari kata sebelum judul catatan lain disebut. Tidak
 * disebut tetapi satu topik: yang lebih baru adalah penjelasan tambahan. @returns {(i:number, j:number) => [string, string]} [dilihat dari i, dilihat dari j]
 */
function pemberiTag(items) {
  const simpan = new Map(); const baca = (i) => { let x = simpan.get(i); if (!x) { x = { teks: pecahKata(items[i].teks), judul: istilah(items[i].simpul?.label ?? items[i].teks) }; simpan.set(i, x); } return x; };
  const sebut = (i, j) => { const t = baca(i).teks, cari = baca(j).judul, milikku = baca(i).judul; const p = pembaca(t); let h = BIASA; t.kata.forEach((w, k) => { if (cari.has(w) && !milikku.has(w)) h = lebihBerarti(h, p(k, 1)); }); return h; };
  return (i, j) => {
    const maju = sebut(i, j), balik = sebut(j, i); const h = lebihBerarti(maju, balik); if (h !== BIASA) return h === maju ? TAG[h] : [TAG[h][1], TAG[h][0]];
    const satu = items[i].topik && items[j].topik && items[i].topik.some((t) => items[j].topik.includes(t)); return satu ? TAG[TAMBAHAN] : TAG[BIASA];
  };
}

/**
 * Putaran 19 (RANCANGAN 179, 19.7a): Polished berhierarki LEWAT KODE (tanpa model): bidang > topik > konsep. Induk konsep = topik Learning List
 * dari Raw sumbernya; induk topik = bidang pertama topik itu; Raw jawaban tanpa topik → bidang soalnya. Garis `jenis:"induk"` (dari induk ke anak).
 * Hanya bila klien meminta (`x-app-kap: hierarki`), supaya aplikasi lama tetap menerima simpul `konsep` saja.
 */
function hierarki(db, items) {
  const simpul = new Map(); const garis = []; const ada = new Set();
  const tambah = (id, s) => { if (!simpul.has(id)) simpul.set(id, s); };
  const sambung = (dari, ke) => { const k = `${dari}>${ke}`; if (!ada.has(k)) { ada.add(k); garis.push({ dari, ke, alasan: 'induk', jenis: 'induk', tag: TAG[TERDIRI] }); } };
  const raw = db.prepare('SELECT r.topik_id, t.judul, t.bidang, s.bidang AS sb FROM raw r LEFT JOIN topik t ON t.id = r.topik_id LEFT JOIN soal s ON s.id = r.soal_id WHERE r.id = ?');
  for (const it of items) for (const rid of it.simpul.sumber) {
    const r = raw.get(rid); if (!r) continue;
    let b = null; try { b = r.bidang ? JSON.parse(r.bidang)[0] : null; } catch { /* rusak */ }
    b = b || r.sb || null;
    const bid = b ? 'b:' + String(b).toLowerCase() : null;
    if (bid) tambah(bid, { id: bid, label: label(b), jenis: 'bidang', waktu: null, isi: String(b), sumber: [] });
    if (r.topik_id) {
      const tid = 't:' + r.topik_id; tambah(tid, { id: tid, label: label(r.judul || ''), jenis: 'topik', waktu: null, isi: String(r.judul || ''), sumber: [] });
      if (bid) sambung(bid, tid); sambung(tid, it.simpul.id);
    } else if (bid) sambung(bid, it.simpul.id);
  }
  return { simpul: [...simpul.values()], garis };
}

/** #96: hasil kuis yang terkait sebuah catatan = soal yang berjejak ke catatan itu atau ke Raw sumbernya. Hanya hitungan saat dibaca: tidak ada teks buatan AI yang
 *  masuk Polished, dan nilai maupun Raw tidak disentuh. @returns {(ids:string[])=>({benar:number,salah:number,terakhir:string|null}|null)} */
export function hasilUji(db) {
  const per = new Map();
  for (const r of db.prepare("SELECT j.sumber, k.soal_id, k.benar, MAX(k.jawab_pada) AS t FROM kuis_jawab k JOIN jejak j ON j.item_id = k.soal_id AND j.jenis = 'soal' WHERE k.status = 'dijawab' GROUP BY k.soal_id").all()) {
    let ids = []; try { ids = JSON.parse(r.sumber).map(String); } catch { /* rusak */ } for (const id of ids) { if (!per.has(id)) per.set(id, new Map()); per.get(id).set(r.soal_id, r); }
  }
  return (ids) => { const m = new Map(ids.flatMap((id) => [...(per.get(id) || [])])); if (!m.size) return null; const a = [...m.values()]; const t = Math.max(...a.map((x) => x.t || 0)); return { benar: a.filter((x) => x.benar).length, salah: a.filter((x) => !x.benar).length, terakhir: t ? iso(t) : null }; };
}

/** @returns {{status:number, body:object}|{error:object}} */
export function graf(uid, ruang, { hierarki: pakaiHierarki = false } = {}) {
  if (!VISUAL.ruang.includes(ruang)) return { error: { http: 422, kode: 'validasi_gagal', pesan: 'ruang harus raw atau polished.', rinci: { ruang: 'raw|polished' } } };
  const db = userDb(uid);
  let items;
  if (ruang === 'raw') {
    items = db.prepare(`SELECT id, jenis, dibuat, teks, topik_id FROM raw WHERE dihapus IS NULL AND jenis IN (${RAW_JENIS.map(() => '?').join(',')}) ORDER BY dibuat DESC, id`)
      .all(...RAW_JENIS).reverse()
      .map((r) => ({ nid: r.id, teks: r.teks, topik_id: r.topik_id, simpul: { id: r.id, label: label(r.teks), jenis: 'catatan', waktu: iso(r.dibuat), isi: isi(r.teks), sumber: [r.id], jenis_raw: r.jenis } }));
  } else {
    // Putaran 7: Polished = catatan hasil gabung/lebur/pecah (polished_node). Sumber yang Raw-nya sudah dihapus dibuang; catatan tanpa sumber tersisa tidak tampil.
    nodeDb(uid);
    const hidup = new Set(db.prepare('SELECT id FROM raw WHERE dihapus IS NULL').all().map((r) => r.id));
    items = db.prepare('SELECT * FROM polished_node WHERE ditahan IS NULL ORDER BY diubah DESC').all().reverse()
      .map((n) => ({ ...n, sumber: JSON.parse(n.sumber).filter((id) => hidup.has(id)) })).filter((n) => n.sumber.length)
      .map((n) => ({ nid: n.id, teks: `${n.judul}\n${n.teks}`, simpul: { id: n.id, label: label(n.judul || n.teks), jenis: 'konsep', waktu: iso(n.diubah), isi: isi(n.teks), sumber: n.sumber } }));
  }
  if (ruang === 'polished') for (const x of items) { const n = db.prepare('SELECT diubah_manual, sumber FROM polished_node WHERE id = ?').get(x.simpul.id); if (n?.diubah_manual) x.simpul.diubah_manual = true; try { const asal = JSON.parse(n?.sumber || '[]'); if (asal.length > x.simpul.sumber.length) x.simpul.sumber_hilang = asal.length - x.simpul.sumber.length; } catch { /* rusak */ } }   // 19.7b
  if (ruang === 'polished') { const u = hasilUji(db); for (const x of items) { const h = u([x.simpul.id, ...x.simpul.sumber]); if (h) x.simpul.uji = h; } }   // #96
  if (ruang === 'raw' && pakaiHierarki) { const b = petaBidangRaw(db); for (const x of items) x.simpul.bidang = b.get(x.simpul.id) || 'umum'; }   // #142: warna peta; klien lama tidak menerimanya
  if (pakaiHierarki) { const topik = new Map(db.prepare('SELECT id, topik_id FROM raw WHERE topik_id IS NOT NULL').all().map((r) => [r.id, r.topik_id])); for (const x of items) x.topik = [...new Set(x.simpul.sumber.map((id) => topik.get(id)).filter(Boolean))]; }
  const garis = garisDari(items, { bobot: pakaiHierarki });                                // bobot (jumlah istilah bersama) dan tag hanya untuk klien baru dan graf konsol
  if (ruang === 'polished' && pakaiHierarki) { const h = hierarki(db, items); return { status: 200, body: { simpul: [...h.simpul, ...items.map((x) => x.simpul)], garis: [...h.garis, ...garis.map((g) => ({ ...g, jenis: 'istilah' }))] } }; }
  return { status: 200, body: { simpul: items.map((x) => x.simpul), garis } };
}
