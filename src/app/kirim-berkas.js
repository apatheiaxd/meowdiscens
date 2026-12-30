// Mengirim satu berkas dari disk, utuh atau sebagian. Dipakai Bacaan dan Audio.
import fs from 'node:fs';

/** Pembaca dan pemutar hanya meminta bagian yang sedang dipakai. @returns {number|null} status yang sudah dikirim; null = berkasnya tidak ada */
export function kirimSebagian(req, res, berkas, kepala = {}) {
  let st; try { st = fs.statSync(berkas); } catch { return null; }
  const h = { 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...kepala };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''); let a = 0, z = st.size - 1, status = 200;
  if (m) { a = Number(m[1]); z = m[2] ? Math.min(Number(m[2]), z) : z; if (a > z) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${st.size}` }); res.end(); return 416; } status = 206; h['Content-Range'] = `bytes ${a}-${z}/${st.size}`; }
  res.writeHead(status, { ...h, 'Content-Length': z - a + 1 });
  const s = fs.createReadStream(berkas, { start: a, end: z }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res); return status;
}
export function bacaMentah(req, maks) {
  return new Promise((ok) => {
    if (Number(req.headers['content-length'] || 0) > maks) { req.resume(); return ok(null); }
    const b = []; let n = 0; req.on('data', (c) => { n += c.length; if (n <= maks) b.push(c); }); req.on('end', () => ok(n > maks ? null : Buffer.concat(b))); req.on('error', () => ok(null));
  });
}
