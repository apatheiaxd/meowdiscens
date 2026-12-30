// Butir 107: versi dan unduh APK (publik), skrip rilis, batas per IP, 426 tidak menghalangi jalur pembaruan. Folder sementara.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';

const base = await mkdtemp(path.join(os.tmpdir(), 'rilis-'));
const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_RILIS_DIR: p('rilis') });
const rilis = await import('../src/app/rilis.js');
const { createServer } = await import('../src/app/server.js');
const sync = await import('../src/app/sync.js');

const server = createServer({ minVersion: '0.2.0', limiter: rilis.createLimiter({ perMenit: 5, serentak: 3 }) });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL0 = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.closeAllConnections(); server.close(); sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });

const apk = (n) => { const f = p(`app${n}.apk`); fs.writeFileSync(f, Buffer.concat([Buffer.from('504b0304', 'hex'), crypto.randomBytes(200_000 + n)])); return f; };
const daftar = (...a) => JSON.parse(execFileSync('node', ['scripts/meow-rilis.mjs', ...a, '--dir', p('rilis')], { encoding: 'utf8' }));

test('belum ada rilis: versi null; unduh 404', async () => {
  const r = await fetch(URL0 + '/v1/versi'); assert.equal(r.status, 200); assert.equal((await r.json()).versi, null);
  assert.equal((await fetch(URL0 + '/v1/unduh/0.1.0')).status, 404);
});

test('rilis, versi terbaru, unduh utuh dengan sha256 sama; dua rilis disimpan; app lama tidak kena 426', async () => {
  const a = apk(1), b = apk(2), c = apk(3);
  daftar(a, '0.1.0', '1'); daftar(b, '0.1.1', '2', '--catatan', 'perbaikan');
  const out = daftar(c, '0.2.0', '3', '--wajib');
  assert.deepEqual([out.disimpan, out.dibuang], [['0.2.0', '0.1.1'], ['0.1.0']]);
  assert.equal(fs.existsSync(p('rilis', 'meowdiscens-0.1.0.apk')), false);
  const v = await (await fetch(URL0 + '/v1/versi', { headers: { 'x-app-versi': '0.1.0' } })).json();
  assert.deepEqual([v.versi, v.versi_kode, v.wajib, v.apk_url], ['0.2.0', 3, true, '/v1/unduh/0.2.0']);
  const r = await fetch(URL0 + v.apk_url, { headers: { 'x-app-versi': '0.1.0' } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(Number(r.headers.get('content-length')), buf.length);
  assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), v.sha256);
  assert.equal((await fetch(URL0 + '/v1/sinkron/tarik', { headers: { 'x-app-versi': '0.1.0' } })).status, 426);   // rute lain tetap 426
  assert.throws(() => daftar(a, '0.1.5', '2'));                                                              // versi_kode mundur ditolak
  assert.equal((await fetch(URL0 + '/v1/unduh/..%2Fversi.json')).status, 404);
});

test('batas per IP: lebih dari batas per menit = 429', async () => {
  const lim = rilis.createLimiter({ perMenit: 2 });
  assert.deepEqual([lim.boleh('a', 0), lim.boleh('a', 1), lim.boleh('a', 2), lim.boleh('b', 2), lim.boleh('a', 61_000)], [true, true, false, true, true]);
  const s = rilis.createLimiter({ serentak: 1 }); assert.equal(s.mulai(), true); assert.equal(s.mulai(), false); s.selesai(); assert.equal(s.mulai(), true);
  assert.equal(rilis.clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } }), '2.2.2.2');
  assert.equal(rilis.clientIp({ socket: { remoteAddress: '9.9.9.9' }, headers: { 'x-forwarded-for': '1.1.1.1' } }), '9.9.9.9');
});
