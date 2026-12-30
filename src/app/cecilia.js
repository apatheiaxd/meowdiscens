// Klien pintu Cecilia (socket Unix, RANCANGAN 120). Bila Cecilia tidak ada/sibuk/lambat: { tunda: true } (pekerjaan ditunda, 117.3).
import http from 'node:http';

import { JALUR } from '../bersama/config.js';
export const socketPath = () => JALUR.ceciliaSock();   // putaran 18 (177.P2): jalur tunggal di src/config.js

/** @returns {Promise<{ok:true, body:object}|{ok:false, tunda:boolean, kode:string}>} */
export function callCecilia(pathname, body, { timeoutMs = 240_000, socket = socketPath() } = {}) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body);
    const req = http.request({ socketPath: socket, path: pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let b = null; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* bukan JSON */ }
        if (res.statusCode === 200 && b) return resolve({ ok: true, body: b });
        resolve({ ok: false, tunda: res.statusCode === 503, kode: b?.kode || `http-${res.statusCode}` });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, tunda: true, kode: e.code || 'sambungan' }));
    req.end(data);
  });
}
