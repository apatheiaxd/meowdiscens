// #47: menerbitkan soal yang jatuh tempo sebagai soal baru. Dipisah dari sync.js karena memakai pengacak pilihan di bank.js.
import { userDb, addSoal, HURUF } from './sync.js';
import { acakPilihan } from './bank.js';
import { terbitkanUlang } from './ulang.js';

/** @returns {number} soal yang terbit untuk akun ini */
export function terbitkanUlangan(uid, now = Date.now()) {
  const db = userDb(uid);
  return terbitkanUlang(db, (s) => {
    let sumber = []; try { sumber = JSON.parse(s.j_sumber || '[]').map(String); } catch { /* rusak */ }
    let pilihan = null, kunci = s.j_kunci ?? null;
    if (s.tipe === 'kuis') {
      let p = null; try { p = JSON.parse(s.pilihan); } catch { /* rusak */ } if (!p || !p[s.j_kunci]) return null;
      ({ pilihan, kunci } = acakPilihan(p[s.j_kunci], HURUF.filter((h) => h !== s.j_kunci).map((h) => p[h])));   // urutan pilihan diacak ulang supaya hurufnya tidak dihafal
    }
    const id = addSoal(uid, { jenis_assessment: s.jenis_assessment, pertanyaan: s.pertanyaan, tipe: s.tipe, bidang: s.bidang, pilihan, bidang_sumber: s.bidang_sumber, jejak: sumber, kunci, asal: s.asal || s.id }, now);
    db.prepare('INSERT OR IGNORE INTO ai_asal(id, tugas, versi, model, bukti, dibuat) SELECT ?, tugas, versi, model, bukti, dibuat FROM ai_asal WHERE id = ?').run(id, s.asal || s.id);   // laporan atas soal ulangan tetap terlacak ke prompt pembuatnya
    return id;
  }, now);
}
