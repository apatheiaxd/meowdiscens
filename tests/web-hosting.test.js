// Eksekusi biasa 2 Des (RANCANGAN 165 C.1): hosting berkas statis web Meowdiscens di /v1/web/*. Semua di folder sementara.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'webhost-'));
const p = (...x) => path.join(base, ...x);
const WEBD = p('web'); fs.mkdirSync(path.join(WEBD, 'aset'), { recursive: true });
Object.assign(process.env, { USERS_DIR: p('users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_WEB_DIR: WEBD });
fs.writeFileSync(path.join(WEBD, 'index.html'), '<!doctype html><title>Meowdiscens Web</title><div id="app"></div>');
fs.writeFileSync(path.join(WEBD, 'aset', 'main.3fa9c1d2e4.js'), 'console.log(1)');
fs.writeFileSync(path.join(WEBD, 'aset', 'gaya.css'), 'body{margin:0}');
fs.writeFileSync(path.join(WEBD, 'aset', 'gaya.css.gz'), zlib.gzipSync('body{margin:0}'));
fs.writeFileSync(path.join(WEBD, 'rahasia.env'), 'KUNCI=ada'); fs.writeFileSync(path.join(WEBD, '.tersembunyi.js'), 'x');
fs.writeFileSync(p('di-luar.js'), 'bocor'); fs.symlinkSync(p('di-luar.js'), path.join(WEBD, 'aset', 'tautan.js'));
const W = await import('../src/app/web.js');
const sync = await import('../src/app/sync.js');
const { createServer } = await import('../src/app/server.js');

const server = createServer({});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const U = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.closeAllConnections(); server.close(); sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const get = (pth, h = {}, m = 'GET') => fetch(U + pth, { method: m, headers: h });

test('web: index dan rute klien dilayani tanpa login, dengan CSP ketat dan tanpa cache untuk halaman', async () => {
  for (const pth of ['/v1/web', '/v1/web/', '/v1/web/index.html', '/v1/web/belajar/topik-1']) {
    const r = await get(pth); assert.equal(r.status, 200, pth); assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(await r.text(), /Meowdiscens Web/);
    assert.equal(r.headers.get('cache-control'), 'no-cache'); assert.equal(r.headers.get('content-security-policy'), W.CSP);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  }
  assert.ok(!W.CSP.includes('unsafe-inline') && !W.CSP.includes('http'), 'tanpa skrip inline dan tanpa host luar');
});

test('web: berkas berhash di-cache lama, berkas lain divalidasi ulang (ETag 304)', async () => {
  const a = await get('/v1/web/aset/main.3fa9c1d2e4.js'); assert.equal(a.status, 200); assert.match(a.headers.get('cache-control'), /immutable/); assert.match(a.headers.get('content-type'), /javascript/);
  const c = await get('/v1/web/aset/gaya.css'); assert.equal(c.headers.get('cache-control'), 'no-cache'); const etag = c.headers.get('etag'); assert.ok(etag);
  assert.equal((await get('/v1/web/aset/gaya.css', { 'if-none-match': etag })).status, 304);
});

test('web: berkas .gz dipakai bila klien menerimanya; HEAD tanpa isi', async () => {
  const r = await fetch(U + '/v1/web/aset/gaya.css', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(r.headers.get('content-encoding'), 'gzip'); assert.equal(await r.text(), 'body{margin:0}'); assert.equal(r.headers.get('vary'), 'Accept-Encoding');
  const h = await get('/v1/web/aset/gaya.css', {}, 'HEAD'); assert.equal(h.status, 200); assert.equal(await h.text(), '');
});

test('web: traversal, berkas tersembunyi, ekstensi di luar daftar, symlink keluar folder, metode lain ditolak', async () => {
  for (const pth of ['/v1/web/../users', '/v1/web/%2e%2e/akun.json', '/v1/web/aset/%2e%2e/%2e%2e/di-luar.js', '/v1/web/.tersembunyi.js', '/v1/web/rahasia.env', '/v1/web/aset/tautan.js', '/v1/web/aset/%00.js', '/v1/web/aset%5Cmain.js']) {
    const r = await get(pth); const t = await r.text(); assert.ok(!/bocor|KUNCI/.test(t), pth); assert.ok(r.status !== 200 || /Meowdiscens Web/.test(t), `${pth} → ${r.status}`);
  }
  assert.equal((await get('/v1/web/aset/tidak-ada.js')).status, 404, 'berkas beratribut tanpa file: 404, bukan index');
  assert.notEqual((await get('/v1/web/', {}, 'POST')).status, 200);
  assert.equal((await get('/v1/health')).status, 200, 'API lain tidak terganggu');
  assert.equal((await get('/v1/sinkron/tarik')).status, 401, 'API data tetap butuh token');
});

test('web: tanpa folder web, rute 404 dan tidak melempar; resolveWeb menolak path ganjil', () => {
  assert.equal(W.resolveWeb('/v1/web/', p('tidak-ada')), null);
  assert.equal(W.resolveWeb('/v1/web/%E0%A4%A', WEBD), null, 'persen rusak');
  assert.equal(W.hashedName('main.3fa9c1d2e4.js'), true); assert.equal(W.hashedName('gaya.css'), false);
  for (const n of ['main.Nbhh9B6o.js', 'style.x6fMtP4L.css', 'vendor-Cj_8aK2x.js', 'a/b/chunk.9f8e7d6c5b4a.mjs']) assert.equal(W.hashedName(n), true, n);   // hash Vite berhuruf campuran
  for (const n of ['style-guidelines.css', 'index.html', 'ikon.svg', 'main.js', 'robots-txt-contoh.txt', 'font-awesome.woff2']) assert.equal(W.hashedName(n), false, n);
});
