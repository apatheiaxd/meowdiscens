// #47 (23 Des): latihan berulang. Soal yang dijawab dijadwalkan lagi menjelang kira-kira lupa; yang salah kembali besok. Kode saja, tanpa AI.
// Rumus FSRS-6 dan bobot bawaannya dari Open Spaced Repetition (ts-fsrs, MIT License, Copyright (c) 2026 Open Spaced Repetition), ditulis ulang
// sekecil yang dipakai: tanpa pengoptimal bobot, tanpa langkah belajar dalam hari, tanpa nilai "mudah".
// Soal ulangan DITERBITKAN SEBAGAI SOAL BARU (id baru, kolom `asal`), jadi aplikasi HP lama memakainya tanpa perubahan kontrak.
import { awalHariWib, wibDay } from './rules.js';

export const ULANG = Object.freeze({ perHari: 20, salahMaks: 4, ingat: 0.9, maksHari: 365 });
/** Nilai jawaban: salah (kembali besok), ragu (esai 60–79), benar. Kecepatan menjawab tidak dipakai (ide 57: "kecepatan hanya data"). */
export const NILAI = Object.freeze({ salah: 1, ragu: 2, benar: 3 });
export const nilaiEsai = (n) => (n >= 80 ? NILAI.benar : n >= 60 ? NILAI.ragu : NILAI.salah);

const W = Object.freeze([0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]);
const S_MIN = 0.001, S_MAKS = 36500; const jepit = (x, a, b) => Math.min(b, Math.max(a, x));
const LURUH = -W[20], FAKTOR = Math.exp(Math.log(0.9) / LURUH) - 1;
/** Peluang masih ingat sesudah t hari dengan daya tahan s. */
export const ingat = (t, s) => (1 + (FAKTOR * t) / s) ** LURUH;
const sulitAwal = (g) => W[4] - Math.exp((g - 1) * W[5]) + 1;
/** Keadaan ingatan sesudah satu jawaban. st null = jawaban pertama. t = hari sejak jawaban sebelumnya. */
export function maju(st, t, g) {
  if (!st) return { s: jepit(W[g - 1], S_MIN, S_MAKS), d: jepit(sulitAwal(g), 1, 10) };
  const { s, d } = st; const r = ingat(t, s); let baru;
  if (t === 0) { const k = s ** -W[19] * Math.exp(W[17] * (g - 3 + W[18])); baru = s * (g >= 2 ? Math.max(k, 1) : k); }
  else if (g === 1) baru = Math.min(W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]), s / Math.exp(W[17] * W[18]));
  else baru = s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1) * (g === 2 ? W[15] : 1));
  const geser = d + (-W[6] * (g - 3) * (10 - d)) / 9;
  return { s: jepit(baru, S_MIN, S_MAKS), d: jepit(W[7] * sulitAwal(4) + (1 - W[7]) * geser, 1, 10) };
}
/** Jarak hari sampai peluang ingat turun ke `p`. */
export const jarak = (s, p = ULANG.ingat) => jepit(Math.round((s / FAKTOR) * (p ** (1 / LURUH) - 1)), 1, ULANG.maksHari);

// ---------- penyimpanan (basis data akun) ----------
const SKEMA = `CREATE TABLE IF NOT EXISTS ulang(asal TEXT PRIMARY KEY, s REAL NOT NULL, d REAL NOT NULL, terakhir INTEGER NOT NULL, jatuh INTEGER NOT NULL,
  kali INTEGER NOT NULL DEFAULT 1, salah INTEGER NOT NULL DEFAULT 0, beruntun INTEGER NOT NULL DEFAULT 0, aktif TEXT, berhenti TEXT);
CREATE INDEX IF NOT EXISTS ulang_jatuh ON ulang(jatuh);`;
/** Dipanggil saat basis data akun dibuka (sync.js), bukan di dalam transaksi. */
export function siapkanUlang(db) {
  db.exec(SKEMA);
  if (!db.prepare('PRAGMA table_info(soal)').all().some((c) => c.name === 'asal')) db.exec('ALTER TABLE soal ADD COLUMN asal TEXT');
}
const metaJ = (db, k) => { try { return JSON.parse(db.prepare('SELECT v FROM meta WHERE k = ?').get(k)?.v ?? 'null'); } catch { return null; } };
const tulisMeta = (db, k, v) => db.prepare('INSERT INTO meta(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, JSON.stringify(v));

/**
 * Catat satu jawaban (dipanggil di dalam transaksi yang mencatat jawabannya). soal: {id, asal?}.
 * @returns {{jatuh:number, hari:number, berhenti:string|null}}
 */
export function catatUlang(db, soal, nilai, now) {
  const asal = soal.asal || soal.id; const u = db.prepare('SELECT * FROM ulang WHERE asal = ?').get(asal);
  const hariLalu = u ? Math.max(0, Math.round((awalHariWib(now) - awalHariWib(u.terakhir)) / 86400_000)) : 0;
  const st = maju(u ? { s: u.s, d: u.d } : null, hariLalu, nilai); const hari = jarak(st.s);
  const salah = nilai === NILAI.salah; const beruntun = salah ? (u?.beruntun || 0) + 1 : 0;
  const berhenti = u?.berhenti || (beruntun >= ULANG.salahMaks ? 'sulit' : null); const jatuh = awalHariWib(now, hari);
  db.prepare(`INSERT INTO ulang(asal, s, d, terakhir, jatuh, kali, salah, beruntun, aktif, berhenti) VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL, ?)
    ON CONFLICT(asal) DO UPDATE SET s = excluded.s, d = excluded.d, terakhir = excluded.terakhir, jatuh = excluded.jatuh, kali = kali + 1, salah = salah + excluded.salah,
    beruntun = excluded.beruntun, aktif = NULL, berhenti = excluded.berhenti`).run(asal, st.s, st.d, now, jatuh, salah ? 1 : 0, beruntun, berhenti);
  return { jatuh, hari, berhenti: berhenti && berhenti !== u?.berhenti ? berhenti : null };
}
/** Hentikan pengulangan sebuah soal (dilaporkan, atau catatan asalnya hilang). `null` = lanjutkan lagi. */
export const hentikanUlang = (db, soal, sebab) => db.prepare('UPDATE ulang SET berhenti = ?, aktif = CASE WHEN ? IS NULL THEN aktif ELSE NULL END WHERE asal = ?').run(sebab, sebab, soal.asal || soal.id).changes > 0;

/** Masih ada catatan sumber yang hidup? id sumber = id Raw atau id catatan Polished. */
function sumberHidup(db, teks) {
  let ids = []; try { ids = JSON.parse(teks || '[]').map(String); } catch { /* rusak */ } if (!ids.length) return true;
  const raw = db.prepare('SELECT 1 FROM raw WHERE id = ? AND dihapus IS NULL'), pol = db.prepare('SELECT 1 FROM polished_node WHERE id = ?');
  return ids.some((i) => raw.get(i) || pol.get(i));
}
/**
 * Terbitkan soal yang sudah jatuh tempo, paling lama jatuh tempo dulu. Paling banyak `perHari` per hari, dan tidak pernah lebih dari itu yang
 * menunggu dijawab, jadi absen sebulan tidak menumpuk. `buat(soal, jejak)` = pembuat soal baru (sync.addSoal), mengembalikan id. @returns {number}
 */
export function terbitkanUlang(db, buat, now = Date.now()) {
  const hari = wibDay(now); const m = metaJ(db, 'ulang_hari'); const sudah = m?.hari === hari ? m.n : 0;
  const menunggu = db.prepare('SELECT COUNT(*) AS n FROM ulang WHERE aktif IS NOT NULL AND berhenti IS NULL').get().n;
  const sisa = Math.min(ULANG.perHari - sudah, ULANG.perHari - menunggu); if (sisa <= 0) return 0;
  let n = 0;
  for (const u of db.prepare('SELECT asal FROM ulang WHERE berhenti IS NULL AND aktif IS NULL AND jatuh <= ? ORDER BY jatuh, asal').all(now)) {
    if (n >= sisa) break;
    const s = db.prepare("SELECT s.*, j.kunci AS j_kunci, j.sumber AS j_sumber FROM soal s LEFT JOIN jejak j ON j.item_id = s.id AND j.jenis = 'soal' WHERE s.id = ?").get(u.asal);
    if (!s || s.status === 'ditahan') { db.prepare("UPDATE ulang SET berhenti = 'dilaporkan' WHERE asal = ?").run(u.asal); continue; }
    if (!sumberHidup(db, s.j_sumber)) { db.prepare("UPDATE ulang SET berhenti = 'sumber-hilang' WHERE asal = ?").run(u.asal); continue; }
    const id = buat(s); if (!id) continue;
    db.prepare('UPDATE ulang SET aktif = ? WHERE asal = ?').run(id, u.asal); n++;
  }
  if (n) tulisMeta(db, 'ulang_hari', { hari, n: sudah + n });
  return n;
}
