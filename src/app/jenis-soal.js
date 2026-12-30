// Jenis soal Assessment sebagai data: dua bawaan, sisanya ditambah pengurus dari konsol tanpa menulis kode. Jenis baru memakai jalur pembuat yang sudah ada menurut cara
// menjawabnya (memilih = pilihan ganda, menulis = uraian berpoin), jadi pemeriksaan dan penilaiannya sama dengan jenis bawaan.
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from '../bersama/fsx.js';
import { stateDir } from './ai/catat.js';

export const CARA = Object.freeze(['memilih', 'menulis']);
export const BATAS_JENIS = Object.freeze({ maks: 20, nama: 40, petunjuk: 600, contoh: 300 });
export const BAWAAN = Object.freeze([
  Object.freeze({ id: 'adiksimba', nama: 'Adiksimba', cara: 'menulis', bawaan: true, petunjuk: 'Satu pertanyaan dengan satu kata tanya (apa, di mana, kapan, siapa, mengapa, bagaimana) yang jawabannya sudah ada di catatan.', contoh: 'Apa itu osmosis?' }),
  Object.freeze({ id: 'kuis', nama: 'Kuis', cara: 'memilih', bawaan: true, petunjuk: 'menanyakan isi catatan: arti istilah, ciri, sebab, akibat, urutan, angka, atau perbedaannya', contoh: '' }),
]);
export const jenisFile = () => path.join(stateDir(), 'jenis-soal.json');
let ingat = { file: null, cap: null, isi: [] };
/** Jenis tambahan, termasuk yang sudah dihapus (`aktif` false): namanya masih dipakai soal yang pernah dijawab. */
function tambahan() {
  const f = jenisFile(); let cap = null; try { const s = fs.statSync(f); cap = `${s.mtimeMs}:${s.size}`; } catch { /* belum ada */ }
  if (ingat.file !== f || ingat.cap !== cap) { let a = []; try { a = JSON.parse(fs.readFileSync(f, 'utf8')).jenis; } catch { /* belum ada atau rusak: hanya bawaan */ } ingat = { file: f, cap, isi: (Array.isArray(a) ? a : []).filter((x) => /^j_[a-z0-9_]{1,36}$/.test(x?.id) && CARA.includes(x.cara) && x.nama && x.petunjuk) }; }
  return ingat.isi;
}
/** Jenis yang dipakai sekarang, bawaan dulu. */
export const daftarJenis = () => [...BAWAAN, ...tambahan().filter((x) => x.aktif !== false)];
export const cariJenis = (id) => BAWAAN.find((x) => x.id === id) || tambahan().find((x) => x.id === id) || null;
/** Nama untuk layar; null untuk bawaan, yang namanya sudah dikenal aplikasi. */
export const namaTambahan = (id) => (String(id).startsWith('j_') ? cariJenis(id)?.nama ?? null : null);

const bersih = (s) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001F\u007F{}<>]+/g, ' ').replace(/\s+/g, ' ').trim();
const simpan = (jenis) => { fs.mkdirSync(path.dirname(jenisFile()), { recursive: true, mode: 0o700 }); atomicWrite(jenisFile(), `${JSON.stringify({ jenis }, null, 1)}\n`); ingat = { file: null, cap: null, isi: [] }; };
/** @returns {{ok:true, jenis:object} | {ok:false, pesan:string}} */
export function tambahJenis({ nama, cara, petunjuk, contoh = '' }, now = Date.now()) {
  const n = bersih(nama), p = bersih(petunjuk), c = bersih(contoh); const salah = (pesan) => ({ ok: false, pesan });
  if ([...n].length < 3 || [...n].length > BATAS_JENIS.nama || !/\p{L}/u.test(n)) return salah(`Nama jenis soal 3 sampai ${BATAS_JENIS.nama} karakter.`); if (!CARA.includes(cara)) return salah('Pilih cara menjawab: memilih atau menulis.');
  if ([...p].length < 15 || [...p].length > BATAS_JENIS.petunjuk) return salah(`Petunjuk untuk pembuat soal 15 sampai ${BATAS_JENIS.petunjuk} karakter.`); if ([...c].length > BATAS_JENIS.contoh) return salah(`Contoh paling panjang ${BATAS_JENIS.contoh} karakter.`);
  const semua = tambahan(); if (daftarJenis().some((x) => x.nama.toLowerCase() === n.toLowerCase())) return salah('Jenis soal dengan nama ini sudah ada.'); if (semua.filter((x) => x.aktif !== false).length >= BATAS_JENIS.maks) return salah(`Jenis tambahan paling banyak ${BATAS_JENIS.maks}.`);
  const dasar = `j_${n.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'baru'}`; let id = dasar; for (let i = 2; semua.some((x) => x.id === id); i++) id = `${dasar}_${i}`;
  const jenis = { id, nama: n, cara, petunjuk: p, contoh: c, aktif: true, dibuat: new Date(now).toISOString() }; simpan([...semua, jenis]); return { ok: true, jenis };
}
/** Berhenti dibuat; soalnya yang belum dijawab disisihkan pemanggil. Bawaan tidak bisa dihapus. @returns {boolean} */
export function hapusJenis(id) { const semua = tambahan(); if (!semua.some((x) => x.id === id && x.aktif !== false)) return false; simpan(semua.map((x) => (x.id === id ? { ...x, aktif: false } : x))); return true; }
