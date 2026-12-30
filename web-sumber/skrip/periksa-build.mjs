// Memeriksa web/dist terhadap aturan server (sesi VPS, 2 Des 2026) sebelum diserahkan.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

import { fileURLToPath } from 'node:url';

const akar = fileURLToPath(new URL('../dist/', import.meta.url));
const BOLEH = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.txt', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.woff2', '.woff', '.wasm']);
const BATAS = 8 * 1024 * 1024;
const masalah = [];
// Pembaca PDF (pdf.js) satu-satunya kode luar yang memakai worker. Isinya harus persis yang disalin dari paket resminya.
const PDFJS = {
  'jbig2_nowasm_fallback.js': '70150223396487e1ccfef7eac61fc780074ad7fcc9e843b702a8a3bc23107494',
  'openjpeg_nowasm_fallback.js': '2855f1590e7fd7abbbf204cd13a5c09d30c92fe2c9313fb72b64aa763fe8b4f3',
  'pdf.min.mjs': '522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42',
  'pdf.worker.min.mjs': 'b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31',
};

function jelajah(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) jelajah(p);
    else periksa(p);
  }
}

function periksa(p) {
  const rel = relative(akar, p).replaceAll('\\', '/');
  const ext = extname(p).toLowerCase();
  const ukuran = statSync(p).size;
  if (!BOLEH.has(ext)) masalah.push(`${rel}: ekstensi ${ext} tidak diizinkan`);
  if (ukuran > BATAS) masalah.push(`${rel}: ${ukuran} byte melebihi 8 MB`);
  if (rel.startsWith('pdfjs/') && rel !== 'pdfjs/LISENSI.txt') {
    if (PDFJS[rel.slice(6)] !== createHash('sha256').update(readFileSync(p)).digest('hex')) masalah.push(`${rel}: bukan salinan pdf.js yang dikenal`);
    return;
  }
  if (ext === '.mjs') masalah.push(`${rel}: .mjs hanya untuk pembaca PDF`);
  if (ext === '.html') {
    const h = readFileSync(p, 'utf8');
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(h)) masalah.push(`${rel}: skrip inline`);
    if (/<style[\s>]/i.test(h)) masalah.push(`${rel}: <style> inline`);
    if (/\sstyle\s*=/i.test(h)) masalah.push(`${rel}: atribut style inline`);
    if (/\son[a-z]+\s*=/i.test(h)) masalah.push(`${rel}: atribut penangan peristiwa inline`);
    if (/https?:\/\//i.test(h)) masalah.push(`${rel}: URL luar (CDN?)`);
    for (const m of h.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (!m[1].startsWith('/v1/web/')) masalah.push(`${rel}: rujukan di luar /v1/web/: ${m[1]}`);
    }
  }
  if (ext === '.js' || ext === '.css') {
    const s = readFileSync(p, 'utf8');
    if (/serviceWorker\.register|new\s+Worker\(|new\s+SharedWorker\(/.test(s)) masalah.push(`${rel}: service worker atau worker`);
    if (/@import\s+url\(\s*['"]?https?:/i.test(s)) masalah.push(`${rel}: @import dari luar`);
    if (/https?:\/\/(?:cdn|fonts|unpkg|cdnjs)/i.test(s)) masalah.push(`${rel}: rujukan CDN`);
  }
}

jelajah(akar);
if (masalah.length > 0) {
  console.error('MASALAH:\n' + masalah.map((m) => ' - ' + m).join('\n'));
  process.exit(1);
}
console.log('dist lolos pemeriksaan (ekstensi, ukuran, CSP, tanpa CDN, worker hanya pdf.js).');
