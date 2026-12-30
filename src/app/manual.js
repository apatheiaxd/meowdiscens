// Putaran 19 (RANCANGAN 179, 19.3; ide 59): Input Manual Learning List. Jalur TERSENDIRI: materi tidak masuk Raw, tidak jadi bahan soal,
// tidak menunggu jeda 24 jam Learning List, dan tidak menjalankan pekerjaan rutin lain. Analisis tiga tahap: (a) KODE mengurai struktur
// (judul #, nomor 1. / 1.1, huruf a., butir -, indentasi) menjadi kategori > topik; (b) model (AI Meowdiscens, #123) HANYA untuk bagian
// tak berstruktur, dengan pagar tanpa pengetahuan luar; (c) KODE menandai duplikat terhadap Learning List. Pemilik meninjau, lalu menambahkan.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { userDb, addTopikManual, terjaga } from './sync.js';
import { cleanText, codePoints, judulKey, wibDay, iso } from './rules.js';
import { panggil } from './ai/jalur.js';

export const MANUAL = Object.freeze({ maksBytes: 1024 * 1024, perHari: 5, maksTopik: 5000, judulMaks: 160, potongModel: 4000, potongPerPutaran: 3, potongGagalMaks: 3, mirip: 0.85, kategoriMaks: 60, bidangMaks: 60 });
const ERR = (http, kode, pesan, rinci = {}) => ({ error: { http, kode, pesan, rinci } });

// ---------- (a) pengurai kode: murni ----------
/** Jenis dan peringkat satu baris. Peringkat lebih kecil = lebih tinggi (induk). Baris polos menjadi anak butir bertanda terakhir. */
function infoBaris(line) {
  const raw = line.replace(/\t/g, '    '); const indent = raw.match(/^ */)[0].length; let s = raw.trim(); let m;
  if ((m = s.match(/^(#{1,6})\s+(.+)$/))) return { jenis: 'judul', rank: m[1].length, teks: m[2] };
  const ind = Math.floor(indent / 2) * 2;
  if ((m = s.match(/^(\d{1,3}(?:\.\d{1,3})+)\.?\s+(.+)$/))) return { jenis: 'nomor', rank: 10 + 2 * (m[1].split('.').length - 1) + ind, teks: m[2] };
  if ((m = s.match(/^(\d{1,5})[.)]\s+(.+)$/))) return { jenis: 'nomor', rank: 10 + ind, teks: m[2] };   // daftar bisa sampai puluhan ribu butir
  if ((m = s.match(/^([a-zA-Z])[.)]\s+(.+)$/))) return { jenis: 'huruf', rank: 15 + ind, teks: m[2] };
  if ((m = s.match(/^[-*•+▪◦‣·]\s+(.+)$/))) return { jenis: 'butir', rank: 16 + ind, teks: m[1] };
  return { jenis: 'polos', rank: null, teks: s, indent };
}
const kalimatBanyak = (s) => (s.match(/[.!?](\s|$)/g) || []).length > 1;
/** Pengantar yang tidak ikut jalur kategori ("Hal-hal yang perlu dipelajari:"). */
const PENGANTAR = /(perlu dipelajari|yang dipelajari|^berikut\b|^daftar\b|^hal[- ]hal\b)/i;
const bersih = (s) => String(s).replace(/\s+/g, ' ').replace(/[:：]\s*$/, '').trim();
const tanpaTitik = (s) => String(s).replace(/(?<!\.)[.;,]+$/, '').trim();
/** "judul: deskripsi" atau format paket "pelajari X (deskripsi: D; bidang: B)". */
function pecahJudul(t) {
  let m = t.match(/^(.*?)\s*\(deskripsi:\s*(.*?);\s*bidang:\s*(.*?)\)\s*$/i);
  if (m) return { judul: m[1].trim(), deskripsi: m[2].trim() || null, bidang: m[3].split(',').map((x) => x.trim()).filter(Boolean) };
  m = t.match(/^(.{2,80}?)\s*[:–—]\s+(.{3,})$/);
  if (m && m[1].split(/\s+/).length <= 8 && !/[.!?]$/.test(m[1])) return { judul: m[1].trim(), deskripsi: m[2].trim(), bidang: null };
  return { judul: t, deskripsi: null, bidang: null };
}

/**
 * Urai materi menjadi topik (dari struktur) dan potongan tak berstruktur untuk model. Murni.
 * @returns {{topik:{judul,deskripsi,jalur,bidang?}[], potong:{teks,jalur}[], diabaikan:number, berstruktur:boolean}}
 */
export function urai(teks, { judulMaks = MANUAL.judulMaks, potongMaks = MANUAL.potongModel } = {}) {
  const lines = String(teks ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const nodes = []; const stack = []; let lastMarked = null, lastIndent = 0; let berstruktur = false; const preamble = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const b = infoBaris(line);
    if (b.jenis !== 'polos') { berstruktur = true; lastMarked = b.rank; lastIndent = line.replace(/\t/g, '    ').match(/^ */)[0].length; }
    else if (lastMarked === null) { preamble.push(b.teks); continue; }
    else b.rank = b.indent >= lastIndent ? lastMarked + 1 : 10 + Math.floor(b.indent / 2) * 2;   // teks polos yang menjorok keluar bukan anak butir terakhir
    const node = { ...b, anak: [], induk: null };
    while (stack.length && stack.at(-1).rank >= node.rank) stack.pop();
    node.induk = stack.at(-1) || null; if (node.induk) node.induk.anak.push(node);
    nodes.push(node); stack.push(node);
  }
  const topik = []; const bebas = []; let diabaikan = 0;
  if (!berstruktur) { for (const p of preamble) bebas.push({ teks: p, jalur: [] }); }
  else diabaikan += preamble.length;
  const jalurOf = (n) => { const j = []; for (let x = n.induk; x; x = x.induk) if (!(x.jenis === 'polos' && PENGANTAR.test(x.teks))) j.unshift(bersih(x.teks)); return j.filter(Boolean); };
  for (const n of nodes) {
    if (n.anak.length) continue;                                                                 // kategori
    const t = bersih(n.teks); if (!t) { diabaikan++; continue; }
    if (n.jenis === 'polos' && PENGANTAR.test(t)) { diabaikan++; continue; }
    const p = pecahJudul(t);                                                                    // format paket / "judul: deskripsi" dipecah dulu, baru diukur
    const panjang = codePoints(p.judul) > judulMaks || kalimatBanyak(p.judul) || (n.jenis === 'polos' && p.judul.split(/\s+/).length > 12);   // kalimat polos panjang = isi, bukan judul
    if (panjang) { bebas.push({ teks: t, jalur: jalurOf(n) }); continue; }
    topik.push({ judul: tanpaTitik(p.judul), deskripsi: p.deskripsi, jalur: jalurOf(n), ...(p.bidang ? { bidang: p.bidang } : {}) });
  }
  const potong = [];
  for (const x of bebas) {
    const k = x.jalur.join(' > '); const last = potong.at(-1);
    if (last && last.k === k && codePoints(last.teks) + codePoints(x.teks) + 2 <= potongMaks) last.teks += '\n\n' + x.teks;
    else for (let i = 0; i < x.teks.length; i += potongMaks) potong.push({ k, teks: x.teks.slice(i, i + potongMaks), jalur: x.jalur });
  }
  return { topik, potong: potong.map(({ teks, jalur }) => ({ teks, jalur })), diabaikan, berstruktur };
}

// ---------- (c) duplikat terhadap Learning List: murni ----------
export const inti = (t) => judulKey(String(t ?? '').replace(/^\s*pelajari\s+(tentang\s+)?/i, ''));
const kata = (s) => new Set(inti(s).replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter((w) => w.length >= 4));
/** Tandai kandidat: `sudah-ada` (inti judul sama), `mirip` (Jaccard kata ≥ 0,85), atau `baru`; kembar di dalam materi dibuang. */
export function tandai(cands, ada, { mirip = MANUAL.mirip } = {}) {
  const byKey = new Map(); const idx = new Map(); const size = [];
  ada.forEach((t, i) => { const k = inti(t.judul); if (!byKey.has(k)) byKey.set(k, t); const w = kata(t.judul); size[i] = w.size; for (const x of w) { if (!idx.has(x)) idx.set(x, []); idx.get(x).push(i); } });
  const seen = new Set(); const out = []; let ganda = 0;
  for (const c of cands) {
    const k = inti(c.judul); if (!k) continue; if (seen.has(k)) { ganda++; continue; } seen.add(k);
    const e = byKey.get(k); if (e) { out.push({ ...c, status: 'sudah-ada', topik_id: e.id }); continue; }
    const w = kata(c.judul); const hit = new Map(); for (const x of w) for (const i of idx.get(x) || []) hit.set(i, (hit.get(i) || 0) + 1);
    let best = null, bj = 0; for (const [i, s] of hit) { const j = s / (w.size + size[i] - s); if (j > bj) { bj = j; best = i; } }
    out.push(best !== null && bj >= mirip ? { ...c, status: 'mirip', mirip_dengan: ada[best].judul } : { ...c, status: 'baru' });
  }
  return { topik: out, ganda };
}
const potongKat = (j) => { const s = j.join(' > '); if (!s) return null; if (codePoints(s) <= MANUAL.kategoriMaks) return s; const a = [...s]; return a.slice(0, MANUAL.kategoriMaks - 1).join('') + '…'; };
function susunHasil(db, st) {
  const ada = db.prepare('SELECT id, judul FROM topik').all();
  const { topik, ganda } = tandai(st.topik.slice(0, MANUAL.maksTopik), ada);
  const list = topik.map((t, i) => ({ no: i + 1, judul: t.judul, deskripsi: t.deskripsi || null, bidang: (t.bidang || (t.jalur?.[0] ? [t.jalur[0]] : [])).map((x) => [...String(x)].slice(0, MANUAL.bidangMaks).join('')).slice(0, 3),
    kategori: potongKat(t.jalur || []), status: t.status, ...(t.mirip_dengan ? { mirip_dengan: t.mirip_dengan } : {}), ...(t.topik_id ? { topik_id: t.topik_id } : {}), ...(t.dari_model ? { dari_model: true } : {}) }));
  const n = (s) => list.filter((x) => x.status === s).length;
  return { topik: list, ringkas: { total: list.length, baru: n('baru'), sudah_ada: n('sudah-ada'), mirip: n('mirip'), ganda, dari_model: list.filter((x) => x.dari_model).length, diabaikan: st.diabaikan || 0, belum_terbaca: st.terlewat || 0, terpotong: Math.max(0, st.topik.length - MANUAL.maksTopik) }, ditolak: st.ditolak || {} };
}

// ---------- pekerja latar ----------
/** Sisa ruang memori cgroup layanan (MB), dari /sys/fs/cgroup (v2). null bila tak terbaca (mis. di luar systemd). */
export function ruangMemori(fsMod) {
  try {
    const rel = fsMod.readFileSync('/proc/self/cgroup', 'utf8').split('\n').find((l) => l.startsWith('0::'))?.slice(3).trim(); if (!rel) return null;
    const max = fsMod.readFileSync(`/sys/fs/cgroup${rel}/memory.max`, 'utf8').trim(); if (max === 'max') return null;
    const cur = Number(fsMod.readFileSync(`/sys/fs/cgroup${rel}/memory.current`, 'utf8').trim());
    return Math.round((Number(max) - cur) / 1048576);
  } catch { return null; }
}
/** Perkiraan kebutuhan memori analisis kode (diukur 9 Des: ±30 MB RSS untuk 1,2 MB materi) + cadangan 10 MB. */
export const butuhMemoriMb = (bytes) => Math.ceil(10 + 30 * (bytes / 1048576));
/** Satu langkah analisis untuk satu akun (dipanggil tiap menit). Paling banyak 3 potongan model per langkah, supaya chat tetap didahulukan. */
export async function manualUser(uid, { call: ke = panggil, now = Date.now(), memori = () => ruangMemori(fs) } = {}) {
  const db = userDb(uid); const t0 = Date.now(); const call = terjaga(ke);
  const it = db.prepare("SELECT * FROM manual_ll WHERE status IN ('antre', 'proses', 'menunggu') ORDER BY diubah, id LIMIT 1").get();
  if (!it) return { ran: false };
  let st = null; try { st = it.proses ? JSON.parse(it.proses) : null; } catch { st = null; }
  if (!st) {
    const ruang = memori(); const butuh = butuhMemoriMb(it.ukuran || 0);
    if (ruang !== null && ruang < butuh) return { ran: false, tunda: false, alasan: 'memori', ruang, butuh };   // ditunda ke menit berikutnya; layanan tidak boleh mati karena OOM
    const u = urai(it.teks || ''); st = { topik: u.topik, potong: u.potong, i: 0, ditolak: {}, diabaikan: u.diabaikan };
  }
  if (st.lanjut > now) return { ran: false, alasan: 'menunggu-ulang' };                                      // gateway baru saja gagal: beri jeda, jangan coba tiap menit
  const simpan = (status) => db.prepare('UPDATE manual_ll SET status = ?, proses = ?, diubah = ? WHERE id = ?').run(status, JSON.stringify(st), now, it.id);
  let n = 0;
  while (st.i < st.potong.length && n < MANUAL.potongPerPutaran) {
    const p = st.potong[st.i];
    const x = await call('/manual', { uid, teks: p.teks, jalur: p.jalur });
    if (!x.ok && x.tunda) {                                                                                // salah gateway: potongan ini TETAP di antrean (dulu dilompati, topiknya hilang diam-diam; A8)
      if (x.dicoba) { st.nTunda = (st.nTunda || 0) + 1; st.lanjut = now + Math.min(5 * 60_000 * 2 ** (st.nTunda - 1), 6 * 3600_000); }
      simpan('menunggu'); return { ran: true, tunda: x.semua !== false, status: 'menunggu', proses: `${st.i}/${st.potong.length}`, ms: Date.now() - t0 };
    }
    if (!x.ok) {                                                                                           // salah isi: tiga kali, lalu dilewati dan DISEBUT di hasil
      st.nGagal = (st.nGagal || 0) + 1; if (st.nGagal < MANUAL.potongGagalMaks) { simpan('proses'); return { ran: true, status: 'proses', proses: `${st.i}/${st.potong.length}`, ms: Date.now() - t0 }; }
      st.terlewat = (st.terlewat || 0) + 1; st.ditolak['tak-terbaca'] = (st.ditolak['tak-terbaca'] || 0) + 1; st.nGagal = 0; st.i++; n++; continue;
    }
    st.nGagal = 0; st.nTunda = 0; st.lanjut = 0;
    for (const t of x.body.topik || []) if (st.topik.length < MANUAL.maksTopik * 2) st.topik.push({ judul: t.judul, deskripsi: t.deskripsi || null, jalur: p.jalur, dari_model: true });
    for (const [k, v] of Object.entries(x.body.ditolak || {})) st.ditolak[k] = (st.ditolak[k] || 0) + v;
    st.i++; n++;
  }
  if (st.i < st.potong.length) { simpan('proses'); return { ran: true, status: 'proses', proses: `${st.i}/${st.potong.length}`, ms: Date.now() - t0 }; }
  const hasil = susunHasil(db, st);
  db.prepare("UPDATE manual_ll SET status = 'siap', hasil = ?, proses = NULL, diubah = ? WHERE id = ?").run(JSON.stringify(hasil), now, it.id);
  return { ran: true, status: 'siap', topik: hasil.ringkas.total, ditolak: hasil.ditolak, ms: Date.now() - t0 };
}

// ---------- rute (server.js) ----------
const ID = /^m[0-9a-f]{12}$/;
const ambil = (db, id) => (ID.test(String(id)) ? db.prepare('SELECT * FROM manual_ll WHERE id = ?').get(String(id)) : null);
/** POST /v1/manual {teks} → 201. Maks 1 MB, 5 materi per hari (WIB). */
export function buatManual(uid, body, now = Date.now()) {
  const t = cleanText(body?.teks); if (t === null) return ERR(422, 'validasi_gagal', 'teks wajib berupa teks tanpa karakter kontrol.');
  if (!t.trim()) return ERR(422, 'validasi_gagal', 'Teks kosong.');
  const ukuran = Buffer.byteLength(t); if (ukuran > MANUAL.maksBytes) return ERR(413, 'badan_terlalu_besar', 'Materi maksimal 1 MB.');
  const db = userDb(uid); const hari = wibDay(now);
  if (db.prepare('SELECT dibuat FROM manual_ll').all().filter((x) => wibDay(x.dibuat) === hari).length >= MANUAL.perHari) return ERR(429, 'batas_harian', `Maksimal ${MANUAL.perHari} materi per hari.`, { ulang_setelah_detik: 3600 });
  const id = 'm' + crypto.randomBytes(6).toString('hex');
  db.prepare("INSERT INTO manual_ll(id, dibuat, teks, status, diubah, ukuran) VALUES (?, ?, ?, 'masuk', ?, ?)").run(id, now, t, now, ukuran);
  return { status: 201, body: { id, status: 'masuk', ukuran } };
}
const bentuk = (x, { lengkap = false } = {}) => {
  let pr = null; try { const p = x.proses ? JSON.parse(x.proses) : null; if (p) pr = { selesai: p.i, total: p.potong.length }; } catch { /* rusak */ }
  let h = null; if (lengkap && x.hasil) { try { h = JSON.parse(x.hasil); } catch { /* rusak */ } }
  return { id: x.id, dibuat: iso(x.dibuat), diubah: iso(x.diubah), status: x.status, ukuran: x.ukuran, proses: pr, ...(lengkap ? { hasil: h, alasan: x.alasan || null } : {}) };
};
export const daftarManual = (uid) => ({ status: 200, body: { materi: userDb(uid).prepare('SELECT id, dibuat, diubah, status, ukuran, proses FROM manual_ll ORDER BY dibuat DESC, id DESC LIMIT 50').all().map((x) => bentuk(x)) } });
export function lihatManual(uid, id) { const x = ambil(userDb(uid), id); return x ? { status: 200, body: bentuk(x, { lengkap: true }) } : ERR(404, 'tidak_ditemukan', 'Materi tidak ditemukan.'); }
/** POST /v1/manual/{id}/analisis → 202. Hanya materi `masuk` atau `gagal`; yang sedang dianalisis dijawab sama. */
export function analisisManual(uid, id, now = Date.now()) {
  const db = userDb(uid); const x = ambil(db, id); if (!x) return ERR(404, 'tidak_ditemukan', 'Materi tidak ditemukan.');
  if (['antre', 'proses', 'menunggu'].includes(x.status)) return { status: 202, body: bentuk(x) };
  if (!['masuk', 'gagal'].includes(x.status)) return ERR(409, 'status_tidak_cocok', `Materi berstatus ${x.status}.`);
  db.prepare("UPDATE manual_ll SET status = 'antre', proses = NULL, hasil = NULL, alasan = NULL, diubah = ? WHERE id = ?").run(now, x.id);
  return { status: 202, body: bentuk({ ...x, status: 'antre', proses: null, diubah: now }) };
}
/** POST /v1/manual/{id}/tambahkan {pilih?: [no]} → topik `baru` (atau yang dipilih, termasuk `mirip`) masuk Learning List; `sudah-ada` tidak pernah. */
export function tambahkanManual(uid, id, body = {}, now = Date.now()) {
  const db = userDb(uid); const x = ambil(db, id); if (!x) return ERR(404, 'tidak_ditemukan', 'Materi tidak ditemukan.');
  if (x.status !== 'siap') return ERR(409, 'status_tidak_cocok', `Materi berstatus ${x.status}; hanya yang siap bisa ditambahkan.`);
  let h; try { h = JSON.parse(x.hasil); } catch { return ERR(409, 'status_tidak_cocok', 'Hasil analisis rusak; analisis ulang.'); }
  const pilih = body?.pilih; if (pilih !== undefined && (!Array.isArray(pilih) || pilih.some((n) => !Number.isInteger(n)))) return ERR(422, 'validasi_gagal', 'pilih harus daftar nomor topik.');
  const set = pilih ? new Set(pilih) : null;
  const list = h.topik.filter((t) => t.status !== 'sudah-ada' && (set ? set.has(t.no) : t.status === 'baru'));
  const r = addTopikManual(uid, list, now);
  db.prepare("UPDATE manual_ll SET status = 'ditambahkan', diubah = ? WHERE id = ?").run(now, x.id);
  return { status: 200, body: { ...r, status: 'ditambahkan' } };
}
export function batalManual(uid, id, now = Date.now()) {
  const db = userDb(uid); const x = ambil(db, id); if (!x) return ERR(404, 'tidak_ditemukan', 'Materi tidak ditemukan.');
  if (x.status === 'ditambahkan') return ERR(409, 'status_tidak_cocok', 'Materi sudah ditambahkan.');
  db.prepare("UPDATE manual_ll SET status = 'batal', proses = NULL, diubah = ? WHERE id = ?").run(now, x.id);
  return { status: 200, body: { id: x.id, status: 'batal' } };
}
