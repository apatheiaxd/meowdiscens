// Putaran 19 (RANCANGAN 179): rute HTTP baru lewat server sungguhan (127.0.0.1, port acak). OTP dibaca dari kotak keluar berkas; nomor fiktif.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'p19api-'));
const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_KERJA: '0', APP_STATE_DIR: p('state') });
const acc = await import('../src/app/accounts.js');
const sync = await import('../src/app/sync.js');
const { createServer } = await import('../src/app/server.js');
acc.upsertAccount({ nomor: '620000000011', uid: 'u911' });
let clock = Date.parse('2026-12-10T03:00:00Z'); const logs = [];
const server = createServer({ now: () => clock, log: (ev, f) => logs.push(JSON.stringify({ ev, ...f })) });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL0 = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.closeAllConnections(); server.close(); sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const call = async (m, pth, { body, token, headers = {}, raw } = {}) => {
  const r = await fetch(URL0 + pth, { method: m, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const t = await r.text(); return { s: r.status, b: t ? JSON.parse(t) : null };
};
async function login() {
  const dev = crypto.randomUUID();
  assert.equal((await call('POST', '/v1/auth/otp/minta', { body: { nomor: '620000000011', device_id: dev, nama_perangkat: 'HP uji' } })).s, 202);
  const kode = fs.readdirSync(p('keluar')).map((n) => JSON.parse(fs.readFileSync(p('keluar', n), 'utf8'))).find((o) => o.kind === 'otp').kode;
  return (await call('POST', '/v1/auth/otp/periksa', { body: { nomor: '620000000011', device_id: dev, kode } })).b.token_perangkat;
}

test('rute putaran 19: x-app-kap, bank, kuis, cari (batas 60/menit), manual (badan sampai 1 MB), log tanpa uid', async () => {
  const token = await login();
  sync.addSoal('u911', { jenis_assessment: 'recall', pertanyaan: 'Apa itu A?', tipe: 'kuis', pilihan: { A: 'a', B: 'b', C: 'c', D: 'd' }, kunci: 'B', jejak: ['r1'] });
  sync.addSoal('u911', { jenis_assessment: 'adiksimba', pertanyaan: 'Jelaskan B.', jejak: ['r1'], kunci: 'kunci essay' });
  const soal = async (h) => (await call('GET', '/v1/sinkron/tarik?batas=500', { token, headers: h })).b.peristiwa.filter((e) => e.jenis === 'soal').map((e) => e.data);
  assert.deepEqual((await soal({})).map((s) => s.tipe), ['essay'], 'tanpa header: hanya essay');
  const k = await soal({ 'x-app-kap': 'kuis' }); assert.equal(k.find((s) => s.tipe === 'kuis').kunci, 'B'); assert.ok(!('kunci' in k.find((s) => s.tipe === 'essay')));
  const bk = await call('GET', '/v1/bank', { token }); assert.equal(bk.s, 200); assert.equal(bk.b.aktif.kuis, 1);
  // sesi kuis lewat HTTP: log kuis.sesi hanya angka
  const sid = sync.userDb('u911').prepare("SELECT id FROM soal WHERE tipe = 'kuis'").get().id; const t = clock;
  const iso = (ms) => new Date(ms).toISOString();
  const ks = await call('POST', '/v1/sinkron/kirim', { token, body: { items: [{ id: crypto.randomUUID(), jenis: 'sesi_kuis', dibuat: iso(t), isi: { mulai: iso(t), selesai: iso(t + 20000), pengaturan: { baca_dtk: 2, jawab_dtk: 13, jeda_dtk: 5, mode: 'acak', jumlah: 1 },
    jawaban: [{ soal_id: sid, tampil: iso(t), pilihan_muncul: iso(t + 2000), jawab_pada: iso(t + 6000), pilihan: 'B', status: 'dijawab' }] } }] } });
  assert.equal(ks.s, 200); assert.equal(ks.b.hasil[0].ringkas.benar, 1);
  assert.ok(logs.some((l) => l.includes('"ev":"kuis.sesi"') && l.includes('"benar":1') && !l.includes(sid)), 'kuis.sesi tercatat sebagai angka');
  const kr = await call('GET', '/v1/kuis/ringkas', { token }); assert.equal(kr.s, 200); assert.equal(kr.b.tersedia, 0, 'satu-satunya soal kuis sudah dijawab lewat sesi');
  assert.equal((await call('GET', '/v1/kuis/sesi', { token })).b.sesi.length, 1, 'satu sesi sudah tersimpan');
  assert.equal((await call('GET', '/v1/cari?q=', { token })).s, 422);
  let last = 0; for (let i = 0; i < 61; i++) last = (await call('GET', '/v1/cari?q=apa&ruang=topik', { token })).s;
  assert.equal(last, 429, 'pencarian dibatasi 60 per menit per akun');
  const besar = '- Topik ' + 'x'.repeat(600 * 1024);
  const m = await call('POST', '/v1/manual', { token, body: { teks: besar } }); assert.equal(m.s, 201, 'badan > 256 KB diterima untuk Input Manual');
  assert.equal((await call('POST', '/v1/sinkron/kirim', { token, raw: JSON.stringify({ items: [{ x: 'y'.repeat(300 * 1024) }] }) })).s, 413, 'rute lain tetap 256 KB');
  assert.equal((await call('POST', `/v1/manual/${m.b.id}/analisis`, { token, body: {} })).s, 202);
  assert.equal((await call('GET', `/v1/manual/${m.b.id}`, { token })).b.status, 'antre');
  assert.equal((await call('GET', '/v1/manual', { token })).b.materi.length, 1);
  assert.equal((await call('GET', '/v1/manual/m000000000000', { token })).s, 404);
  assert.equal((await call('POST', `/v1/manual/${m.b.id}/batal`, { token, body: {} })).b.status, 'batal');
  assert.equal((await call('GET', '/v1/bank')).s, 401, 'tanpa token ditolak');
  const L = logs.join('\n'); assert.ok(!L.includes('u911') && !L.includes(m.b.id), 'log tanpa uid dan id materi'); assert.match(L, /\/v1\/manual\/:id/);
});
