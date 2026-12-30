// Jenis soal dan penilaian untuk konsol. Yang keluar hanya angka gabungan semua akun aktif: tanpa isi soal, tanpa jawaban, tanpa siapa orangnya.
import fs from 'node:fs';
import { listAccounts } from './accounts.js';
import { HASIL_JAWAB, hitungJawaban, hitungJenis, tahanJenis, userDb, userDbFile } from './sync.js';
import { cariJenis, daftarJenis, hapusJenis, tambahJenis } from './jenis-soal.js';

const akun = () => listAccounts().map((a) => a.uid).filter((uid) => fs.existsSync(userDbFile(uid)));
export function ringkas() {
  const jenis = daftarJenis().map((x) => ({ id: x.id, nama: x.nama, cara: x.cara, petunjuk: x.petunjuk, contoh: x.contoh, bawaan: !!x.bawaan, antre: 0, dijawab: 0 })); const hasil = {};
  for (const uid of akun()) { const db = userDb(uid); const h = hitungJenis(db); for (const x of jenis) { x.antre += h[x.id]?.antre || 0; x.dijawab += h[x.id]?.dijawab || 0; } for (const [k, n] of Object.entries(hitungJawaban(db))) hasil[k] = (hasil[k] || 0) + n; }
  return { jenis, hasil, nama_hasil: HASIL_JAWAB };
}
const tolak = (kode, pesan) => ({ ok: false, kode, pesan });
export function tindakanSoal(op, b, now = Date.now()) {
  if (op === 'tambah') { const r = tambahJenis(b, now); return r.ok ? { ok: true, nama: r.jenis.nama } : tolak('isian', r.pesan); }
  if (op !== 'hapus') return null;
  const x = cariJenis(String(b.id || '')); if (!x || x.aktif === false) return tolak('tidak_ditemukan', 'Jenis soal itu sudah tidak ada.'); if (x.bawaan) return tolak('bawaan', 'Jenis bawaan tidak bisa dihapus.');
  hapusJenis(x.id); let disisihkan = 0; for (const uid of akun()) disisihkan += tahanJenis(uid, x.id, now); return { ok: true, nama: x.nama, disisihkan };
}
