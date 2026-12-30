// Bertanya ke Cecilia: "nomor ini pernah chat denganmu?" dan "siapa namanya?". Lewat pintu sempitnya di folder kotak keluar bersama; tanpa pintu itu, atau terlalu lama, jawabannya null
// dan halaman masuk berperilaku seperti biasa. Yang pernah chat tetapi belum terdaftar di sini diberi tahu oleh Cecilia lewat WhatsApp, bukan oleh halaman masuk.
import http from 'node:http';
import path from 'node:path';
import { outboxDir } from './outbox.js';

export const KABARI = 'Kabari developer untuk menggunakan layanan ini.';
/** Satu permintaan ke pintu itu. @returns {Promise<object|null>} null = tidak menjawab */
const tanya = (jalur, isi, { soket = path.join(outboxDir(), 'orang.sock'), tunggu = 2500 } = {}) => new Promise((ok) => {
  const b = JSON.stringify({ layanan: 'meowdiscens', ...isi });
  const r = http.request({ socketPath: soket, path: jalur, method: 'POST', timeout: tunggu, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b) } }, (res) => {
    let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { if (t.length < 64_000) t += c; }); res.on('error', () => ok(null)); res.on('end', () => { try { const j = JSON.parse(t); ok(res.statusCode === 200 && j && typeof j === 'object' ? j : null); } catch { ok(null); } });
  });
  r.on('timeout', () => r.destroy()); r.on('error', () => ok(null)); r.end(b);
});
/** @returns {Promise<boolean|null>} */
export const pernahChat = async (nomor, terdaftar, o) => { const j = await tanya('/nomor', { nomor, terdaftar }, o); return typeof j?.pernah === 'boolean' ? j.pernah : null; };
/**
 * Menyamakan nama dengan Cecilia: nama yang diketahui di sini dikabarkan saat berubah, dan nomor yang di sini belum bernama ditanyakan lagi tiap lima menit.
 * @param {{ daftar:()=>{nomor:string, nama:string|null}[], terima:(nomor:string, nama:string)=>void, now?:()=>number }} a
 * @returns {()=>Promise<number>} dipanggil berkala; jumlah nama yang diterima
 */
export function buatSamaNama({ daftar, terima, now = Date.now, ...o }) {
  let lalu = '', at = 0, jalan = false;
  return async () => {
    const l = daftar().slice(0, 200), kini = JSON.stringify(l); if (jalan || !l.length || (kini === lalu && (l.every((x) => x.nama) || now() - at < 5 * 60_000))) return 0; jalan = true;
    try { const j = await tanya('/nama', { daftar: l }, { tunggu: 10_000, ...o }); if (!Array.isArray(j?.nama)) return 0; lalu = kini; at = now(); let n = 0; for (const x of j.nama) if (l.some((y) => y.nomor === x?.nomor && !y.nama) && typeof x.nama === 'string') { terima(x.nomor, x.nama); n++; } return n; }
    finally { jalan = false; }
  };
}
