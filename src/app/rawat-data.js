// #48: perbaikan data satu akun, terpisah dari pemeriksanya (periksa-data.js). Satu masalah per perintah, atas permintaan pemilik; salinan utuh dibuat
// lebih dulu (VACUUM INTO). Tidak ada satu pun yang menghapus catatan: yang keliru disisihkan atau dikerjakan ulang.
import fs from 'node:fs';
import path from 'node:path';
import { userDb, sisihkanSoal, gantiPertanyaan, gabungTopik } from './sync.js';
import { bersihkanSoal, menyebutCatatan } from './ai/pagar.js';
import { ulangSusunBuntu } from './kerja.js';
import { pastikanIndeks } from './cari.js';
import { inti } from './manual.js';
import { periksa } from './periksa-data.js';
import * as pekerjaan from './ai/pekerjaan.js';

export const PERBAIKAN = Object.freeze({
  'raw-macet': { akan: 'dikerjakan ulang oleh AI', jalan: (uid) => ulangSusunBuntu(userDb(uid)) },
  'nilai-macet': { akan: 'dinilai ulang oleh AI', jalan: (uid, ids) => { const db = userDb(uid); for (const id of ids) { db.prepare("DELETE FROM nilai WHERE soal_id = ? AND status = 'gagal'").run(id); pekerjaan.selesai(db, 'nilai:' + id); } return ids.length; } },
  'polished-terpotong': { akan: 'disusun ulang dari catatan mentahnya; versi sekarang tetap tampil sampai gantinya jadi', jalan: (uid, ids, now) => { const db = userDb(uid); let n = 0; for (const id of ids) n += db.prepare('UPDATE polished_node SET perlu_susun = ? WHERE id = ? AND diubah_manual IS NULL').run(now, id).changes; return n; } },
  'kuis-rusak': { akan: 'disisihkan dari bank soal', jalan: (uid, ids, now) => sisihkanSoal(uid, ids, now) },
  'soal-tanpa-sumber': { akan: 'disisihkan dari bank soal', jalan: (uid, ids, now) => sisihkanSoal(uid, ids, now) },
  'soal-kembar': { akan: 'disisihkan dari bank soal; yang paling dulu dibuat tetap dipakai', jalan: (uid, ids, now) => sisihkanSoal(uid, ids, now) },
  'soal-menyebut-catatan': { akan: 'dirapikan kalimatnya; yang tetap tidak jelas tanpa catatannya disisihkan', jalan: (uid, ids, now) => {
    const db = userDb(uid); let n = 0;
    for (const id of ids) { const p = db.prepare('SELECT pertanyaan FROM soal WHERE id = ?').get(id)?.pertanyaan; const t = bersihkanSoal(p); if (t && t !== p && !menyebutCatatan(t)) n += gantiPertanyaan(uid, id, t, now); }
    return n + sisihkanSoal(uid, periksa(uid, { now, contoh: Infinity }).temuan.find((x) => x.kode === 'soal-menyebut-catatan')?.id || [], now);
  } },
  'topik-kembar': { akan: 'digabung ke topik yang lebih dulu ada', jalan: (uid, ids, now) => gabungTopik(uid, inti, now) },
  'indeks-cari': { akan: 'dibangun ulang', jalan: (uid) => { const db = userDb(uid); db.prepare("DELETE FROM meta WHERE k = 'cari_v1'").run(); pastikanIndeks(db); return 1; } },
});
export const SALINAN_SIMPAN = 3;
/**
 * @param {{ya?:boolean, salinanDir?:string, now?:number}} o  tanpa `ya` hanya memperlihatkan apa yang akan berubah
 * @returns {{ok:boolean, kode?:string, pesan?:string, jumlah?:number, akan?:string, dikerjakan?:number, salinan?:string}}
 */
export function perbaiki(uid, kode, { ya = false, salinanDir = null, now = Date.now() } = {}) {
  const p = Object.hasOwn(PERBAIKAN, kode) ? PERBAIKAN[kode] : null; if (!p) return { ok: false, kode: 'tidak_ada_perbaikan', pesan: 'Temuan ini tidak punya perbaikan tanpa menghapus.' };
  const r = periksa(uid, { now, contoh: Infinity }); const t = r?.temuan.find((x) => x.kode === kode && x.jumlah); if (!t) return { ok: true, jumlah: 0, akan: p.akan };
  if (!ya) return { ok: true, jumlah: t.jumlah, akan: p.akan };
  const db = userDb(uid); const dir = path.resolve(salinanDir); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const salinan = path.join(dir, `${uid}-${new Date(now).toISOString().replace(/[:.]/g, '-')}-${kode}.db`);
  db.exec(`VACUUM INTO '${salinan.replace(/'/g, "''")}'`); fs.chmodSync(salinan, 0o600);
  const dikerjakan = p.jalan(uid, t.id, now);
  const lama = fs.readdirSync(dir).filter((f) => f.startsWith(uid + '-') && f.endsWith('.db')).sort().reverse().slice(SALINAN_SIMPAN); for (const f of lama) fs.rmSync(path.join(dir, f), { force: true });
  return { ok: true, jumlah: t.jumlah, akan: p.akan, dikerjakan, salinan: path.basename(salinan) };
}
