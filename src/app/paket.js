// Paket berkas per akun: paket Learning List dikirim lewat Inbox; di aplikasi ada tombol konfirmasi
// yang menambahkan SELURUH isi paket ke Learning List. Berkas: data/users/<uid>/app/paket/<id>.txt. Format baku, satu butir per baris:
//   N. pelajari <judul> (deskripsi: <deskripsi>; bidang: <b1>, <b2>)
// Server tidak mengubah isi berkas (karakter kontrol dibuang HP saat membaca). Hanya akun pemilik yang dapat mengambil (404 bila bukan).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { userDbFile, addInbox } from './sync.js';

export const PAKET = Object.freeze({ maksBytes: 8 * 1024 * 1024, jenis: ['learning_list'] });
const ID = /^k[0-9a-f]{16}$/;
const dir = (uid) => path.join(path.dirname(userDbFile(uid)), 'paket');

/** Jumlah butir: baris bernomor ("N. ..."); bila tak ada satu pun, baris tak kosong. */
export function hitungButir(teks) {
  const lines = String(teks).split(/\r?\n/); const nomor = lines.filter((l) => /^\s*\d+\.\s/.test(l)).length;
  return nomor || lines.filter((l) => l.trim()).length;
}

/** Satu butir dalam format baku. Tanda ; ( ) dan baris baru dibersihkan agar tidak merusak penguraian di HP. */
const bersih = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/;/g, ',').replace(/\(/g, '[').replace(/\)/g, ']').replace(/\s+/g, ' ').trim();
export function barisPaket(n, { judul, deskripsi = '', bidang = [] }) {
  const j = bersih(judul).replace(/^pelajari\s+/i, '');
  return `${n}. pelajari ${j} (deskripsi: ${bersih(deskripsi)}; bidang: ${[...new Set((bidang || []).map(bersih).filter(Boolean))].join(', ')})`;
}

/** Simpan paket (teks atau Buffer) lalu kembalikan {id, jenis, jumlah}. null bila terlalu besar atau kosong. */
export function simpanPaket(uid, data, { jenis = 'learning_list' } = {}) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
  if (!PAKET.jenis.includes(jenis) || !buf.length || buf.length > PAKET.maksBytes) return null;
  const id = 'k' + crypto.randomBytes(8).toString('hex'); const d = dir(uid);
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  const f = path.join(d, id + '.txt'); fs.writeFileSync(f + '.tmp', buf, { mode: 0o600 }); fs.renameSync(f + '.tmp', f);
  return { id, jenis, jumlah: hitungButir(buf.toString('utf8')) };
}

/** Berkas paket milik akun itu, atau null (id salah bentuk, tidak ada, atau milik akun lain). */
export function berkasPaket(uid, id) {
  if (!ID.test(String(id))) return null;
  const f = path.join(dir(uid), id + '.txt');
  try { const st = fs.statSync(f); return st.isFile() ? { file: f, size: st.size } : null; } catch { return null; }
}

/** Simpan paket dan kirim item Inbox yang membawa `paket`. `hasil` (#102): satu entri per baris paket buatan AI, urut sama dengan barisnya. @returns {{paket:object, inbox:string}|null} */
export function kirimPaket(uid, { judul, isi, data, jenis = 'learning_list', hasil = [] }, now = Date.now()) {
  const paket = simpanPaket(uid, data, { jenis }); if (!paket) return null;
  return { paket, inbox: addInbox(uid, { judul, isi, paket, hasil }, now) };
}
