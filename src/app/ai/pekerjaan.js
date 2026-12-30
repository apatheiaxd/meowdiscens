// Catatan percobaan per pekerjaan (#123, tabel `ai_kerja` di basis data akun; pola pg-boss: batas ulang, jeda, tempat pekerjaan gagal). Inti perbaikannya:
// SALAH GATEWAY dan SALAH BAHAN dihitung terpisah. Dulu gateway mati ±90 menit membuat catatan berhenti dirapikan selamanya (A2), dan satu kegagalan
// membuat jawaban esai tidak pernah dinilai (A3). Kini gangguan gateway hanya memberi jeda; hanya kegagalan isi atau bentuk yang dihitung.
export const ATURAN = Object.freeze({ maks: 3, jedaMs: 30 * 60_000, menyerahMs: 7 * 86400_000, tundaMs: 5 * 60_000, tundaMaksMs: 6 * 3600_000 });

const baris = (db, kunci) => db.prepare('SELECT * FROM ai_kerja WHERE kunci = ?').get(kunci);
const tulis = (db, { kunci, tugas, gagal, tunda, lanjut, status, alasan, versi }, now) => db.prepare(`INSERT INTO ai_kerja(kunci, tugas, gagal, tunda, lanjut, status, alasan, versi, diubah) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(kunci) DO UPDATE SET gagal = excluded.gagal, tunda = excluded.tunda, lanjut = excluded.lanjut, status = excluded.status, alasan = excluded.alasan, versi = excluded.versi, diubah = excluded.diubah`).run(kunci, tugas, gagal, tunda, lanjut, status, alasan, versi, now);
export const lihat = (db, kunci) => baris(db, kunci) || null;
/** Boleh dikerjakan sekarang? Yang menyerah dibuka lagi begitu versi prompt berganti, atau sesudah masa tenangnya lewat. */
export function boleh(db, kunci, now, versi = null) {
  const b = baris(db, kunci); if (!b) return true;
  if (versi && b.status === 'menyerah' && b.versi && b.versi !== versi) { selesai(db, kunci); return true; }
  return b.lanjut <= now;
}
/** Gangguan gateway: jeda naik (5 menit berlipat, paling lama 6 jam); tidak pernah menyerah. */
export function tunda(db, { kunci, tugas, alasan = null, pulihMs = 0 }, now) {
  const b = baris(db, kunci); const n = (b?.tunda || 0) + 1; const jeda = Math.max(Math.min(ATURAN.tundaMs * 2 ** (n - 1), ATURAN.tundaMaksMs), Math.min(pulihMs, ATURAN.tundaMaksMs));
  tulis(db, { kunci, tugas, gagal: b?.gagal || 0, tunda: n, lanjut: now + jeda, status: b?.status === 'menyerah' ? 'menyerah' : 'menunggu', alasan, versi: b?.versi ?? null }, now);
}
/** Salah isi atau bentuk: dihitung; sesudah `maks` kali menyerah untuk satu masa tenang. @returns {{n:number, menyerah:boolean}} */
export function gagal(db, { kunci, tugas, alasan = null, versi = null, jedaMs = ATURAN.jedaMs, menyerahMs = ATURAN.menyerahMs }, now) {
  const n = (baris(db, kunci)?.gagal || 0) + 1; const menyerah = n >= ATURAN.maks;
  tulis(db, { kunci, tugas, gagal: n, tunda: 0, lanjut: now + (menyerah ? menyerahMs : jedaMs), status: menyerah ? 'menyerah' : 'menunggu', alasan: String(alasan ?? '').slice(0, 60) || null, versi }, now);
  return { n, menyerah };
}
export const selesai = (db, kunci) => { db.prepare('DELETE FROM ai_kerja WHERE kunci = ?').run(kunci); };
