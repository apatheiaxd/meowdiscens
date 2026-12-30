// Audit 23 Des (O5, O7–O12, O16, O17, O21–O23, O25): jalur gagal server Meowdiscens. Folder sementara, nomor fiktif, tanpa pesan sungguhan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net'; import crypto from 'node:crypto';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aman-')); const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('data', 'users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_STATE_DIR: p('data', 'state'), APP_RILIS_DIR: p('rilis'), APP_KERJA: '0' });
const O = '../src/app/'; const acc = await import(O + 'accounts.js'); const sync = await import(O + 'sync.js'); const auth = await import(O + 'auth.js'); const rilis = await import(O + 'rilis.js'); const ob = await import(O + 'outbox.js'); const paket = await import(O + 'paket.js'); const { saklarFile } = await import(O + 'saklar.js'); const { createServer } = await import(O + 'server.js');
const N1 = '620000000021', N2 = '620000000022', ASING = '620000000029'; acc.upsertAccount({ nomor: N1, uid: 'u921' }); acc.upsertAccount({ nomor: N2, uid: 'u922' });
let clock = Date.parse('2026-12-23T03:00:00Z'); const logs = [];
const server = createServer({ now: () => clock, log: (ev, f) => logs.push({ ev, ...f }) }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const PORT = server.address().port; const H = `http://127.0.0.1:${PORT}`;
test.after(() => { server.closeAllConnections(); server.close(); sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const call = async (m, j, { body, token, headers = {} } = {}) => { const r = await fetch(H + j, { method: m, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let b = null; try { b = JSON.parse(t); } catch { b = t; } return { s: r.status, b, h: r.headers }; };
const uuid = () => crypto.randomUUID(); const kotak = () => (fs.existsSync(p('keluar')) ? fs.readdirSync(p('keluar')).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(p('keluar', n), 'utf8'))) : []);
async function login(nomor) { clock += 61 * 60_000; fs.rmSync(p('keluar'), { recursive: true, force: true }); const device = uuid(); await call('POST', '/v1/auth/otp/minta', { body: { nomor, device_id: device, nama_perangkat: 'uji' } }); const b = await call('POST', '/v1/auth/otp/periksa', { body: { nomor, device_id: device, kode: kotak().find((o) => o.kind === 'otp').kode } }); return b.b.token_perangkat; }
const item = (jenis, isi, id = uuid()) => ({ id, jenis, dibuat: new Date(clock).toISOString(), isi }); const kirim = (token, ...items) => call('POST', '/v1/sinkron/kirim', { token, body: { items } });
const saklar = (o) => { fs.mkdirSync(path.dirname(saklarFile()), { recursive: true }); fs.writeFileSync(saklarFile(), JSON.stringify(o)); };
const habis = async (token, kap, kursor = '', batas = 100, tengah = null) => { const ev = []; const potret = []; let k = kursor; for (let i = 0; i < 80; i++) { const r = await call('GET', `/v1/sinkron/tarik?batas=${batas}&kursor=${encodeURIComponent(k)}`, { token, headers: kap ? { 'x-app-kap': kap } : {} }); assert.equal(r.s, 200); ev.push(...r.b.peristiwa); if (r.b.potret) potret.push(r.b.potret); k = r.b.kursor; if (tengah) await tengah(i); if (!r.b.ada_lagi) break; } return { ev, k, potret }; };

test('O5: catatan kedua untuk topik yang sudah selesai disimpan, hitungan selesai tetap satu', async () => {
  const A = await login(N1), B = await login(N1); const t = item('tambah_topik', { judul: 'Topik dua perangkat', bidang: ['x'] }); await kirim(A, t); await kirim(A, item('selesai_topik', { topik_id: t.id, teks: 'catatan pertama' }));
  const r = await kirim(B, item('selesai_topik', { topik_id: t.id, teks: 'catatan kedua yang berbeda' })); assert.deepEqual([r.b.hasil[0].status, r.b.hasil[0].kode, r.b.hasil[0].catatan_disimpan], ['duplikat', 'sudah_selesai', true]);
  const db = sync.userDb('u921'); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM raw WHERE topik_id = ?').get(t.id).n, 2); assert.equal(db.prepare("SELECT n FROM penghitung WHERE bidang = ''").get().n, 1);
  await kirim(B, item('selesai_topik', { topik_id: t.id, teks: 'catatan kedua yang berbeda' })); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM raw WHERE topik_id = ?').get(t.id).n, 2, 'teks yang sama tidak digandakan');
});

test('O11: butir yang sudah tersimpan tetapi ingatannya dipangkas = duplikat; satu butir rusak tidak menyumbat yang lain', async () => {
  const A = await login(N1); const it = item('hasil_belajar', { teks: 'halo dunia' }); await kirim(A, it); sync.pruneUser('u921', clock + 91 * 86400_000);
  const r = await kirim(A, it, item('hasil_belajar', { teks: 'sesudahnya' })); assert.equal(r.s, 200); assert.deepEqual(r.b.hasil.map((h) => [h.status, h.kode]), [['duplikat', 'sudah_tersimpan'], ['diterima', 'ok']]);
  const db = sync.userDb('u921'); const T = item('tambah_topik', { judul: 'Baris rusak', bidang: [] }); await kirim(A, T); db.prepare("UPDATE topik SET bidang = 'bukan json' WHERE id = ?").run(T.id);
  const satu = item('hasil_belajar', { teks: 'sebelum yang rusak' }), rusak = item('selesai_topik', { topik_id: T.id, teks: 'catatan' }), dua = item('hasil_belajar', { teks: 'sesudah yang rusak' });
  const a = await kirim(A, satu, rusak, dua); assert.equal(a.s, 200); assert.deepEqual(a.b.hasil.map((h) => h.id), [satu.id], 'hasil sebelum butir rusak dikembalikan, sisanya tetap di antrean'); assert.ok(logs.some((l) => l.ev === 'app.kirim_gagal' && l.jenis === 'selesai_topik'));
  let akhir; for (let i = 0; i < 4; i++) akhir = await kirim(A, rusak, dua); assert.deepEqual(akhir.b.hasil.map((h) => [h.status, h.kode]), [['ditolak', 'galat_server'], ['diterima', 'ok']], 'sesudah 5 kali gagal: ditolak supaya antrean jalan lagi');
  db.prepare('DELETE FROM topik WHERE id = ?').run(T.id);
});

test('O12, O13: potret per halaman tidak melompati apa pun walau data berubah di tengah, dan menandai awal serta akhirnya', async () => {
  const X = await login(N2); const db = sync.userDb('u922'); const ids = []; for (let i = 0; i < 250; i++) ids.push(sync.addSoal('u922', { jenis_assessment: 'adiksimba', pertanyaan: 'S' + i, tipe: 'essay' }, clock));
  const r = await habis(X, null, '', 60, async (i) => { if (i === 1) await kirim(X, ...ids.slice(0, 20).map((s) => item('jawaban_assessment', { soal_id: s, teks: 'j' }))); });
  const lihat = new Map(); for (const e of r.ev) if (e.jenis === 'soal') lihat.set(e.data.id, e.data.status); const aktif = db.prepare("SELECT id FROM soal WHERE status = 'antre'").all().map((s) => s.id);
  assert.equal(aktif.length, 230); assert.deepEqual(aktif.filter((i) => lihat.get(i) !== 'antre'), []); assert.deepEqual([r.potret[0], r.potret.at(-1).akhir, r.potret.filter((x) => x.awal).length], [{ awal: true, akhir: false }, true, 1]);
  const lama = Buffer.from(JSON.stringify({ m: 's', s: 99999, o: 100 })).toString('base64url'); assert.equal((await call('GET', '/v1/sinkron/tarik?kursor=' + lama, { token: X })).s, 410, 'kursor potret bentuk lama: mulai ulang, bukan galat tetap');
  assert.equal((await call('GET', '/v1/sinkron/tarik?kursor=ngawur', { token: X })).s, 400);
});

test('O16: paket yang belum dibuka tidak terdesak keluar dari Inbox', () => {
  paket.kirimPaket('u922', { judul: 'Learning List: 1 topik', isi: 'x', data: '1. pelajari A\n' }, clock); for (let i = 0; i < 80; i++) sync.addInbox('u922', { judul: 'Hasil', isi: 'x' }, clock + 1000 + i);
  const db = sync.userDb('u922'); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inbox WHERE paket IS NOT NULL').get().n, 1); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inbox').get().n, 51);
});

test('O7: berkas akun terpotong tidak mengeluarkan siapa pun, dan tidak bisa ditimpa', async () => {
  const A = await login(N1); const asli = fs.readFileSync(p('akun.json'), 'utf8'); fs.writeFileSync(p('akun.json'), asli.slice(0, 40));
  assert.equal((await call('GET', '/v1/sinkron/tarik', { token: A })).s, 200); assert.equal(acc.daftarRusak(), true); assert.throws(() => acc.upsertAccount({ nomor: '620000000023', uid: 'u923' }), /rusak/); assert.equal(acc.tambahAkun({ nomor: '620000000023', uid: 'u923' }).kode, 'daftar_rusak');
  assert.equal(fs.readFileSync(p('akun.json'), 'utf8'), asli.slice(0, 40)); fs.writeFileSync(p('akun.json'), asli); assert.equal(acc.daftarRusak(), false); assert.equal(acc.listAccounts().length, 2);
});

test('O8: token diperiksa sebelum badan permintaan dibaca', async () => {
  const s = net.connect(PORT, '127.0.0.1'); let j = ''; s.on('data', (x) => (j += x)); s.on('error', () => {}); s.write('POST /v1/manual HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1200000\r\n\r\n{"teks":"'); await new Promise((r) => setTimeout(r, 300));
  assert.match(j, /^HTTP\/1\.1 401/, '401 datang tanpa menunggu 1,2 MB'); s.destroy(); assert.equal((await call('POST', '/v1/auth/otp/minta', { body: { nomor: N1, device_id: uuid(), nama_perangkat: 'x'.repeat(5000) } })).s, 413, 'badan rute masuk paling besar 4 KB');
});

test('O21: persen rusak dijawab 4xx, bukan 500', async () => {
  const A = await login(N1); assert.equal((await call('GET', '/v1/unduh/%')).s, 400); assert.equal((await call('GET', '/v1/paket/%E0%A4%A', { token: A })).s, 404); assert.equal((await call('DELETE', '/v1/auth/perangkat/%', { token: A })).s, 404);
});

test('O9, O10, O28: aturan masuk ketat mati bawaan; saat nyala nomor asing tidak bisa dibedakan, laju per IP dibatasi, token lama hangus', async () => {
  const salah = async (nomor) => { const device = uuid(); await call('POST', '/v1/auth/otp/minta', { body: { nomor, device_id: device } }); const o = kotak().filter((x) => x.nomor === nomor).at(-1); const k = o?.kode === '000000' ? '111111' : '000000'; const out = []; for (let i = 0; i < 6; i++) { const r = await call('POST', '/v1/auth/otp/periksa', { body: { nomor, device_id: device, kode: k } }); out.push([r.s, r.b.kode, r.b.rinci?.sisa_percobaan ?? null]); } return out; };
  clock += 2 * 3600_000; fs.rmSync(p('keluar'), { recursive: true, force: true }); assert.notDeepEqual((await salah(N2))[0], (await salah(ASING))[0], 'bawaan: perilaku lama'); const T = await login(N1);
  saklar({ masuk_ketat: true }); clock += 2 * 3600_000; assert.deepEqual(await salah(N2), await salah(ASING), 'enam jawaban berturut-turut sama untuk nomor terdaftar dan asing');
  let kena = 0; for (let i = 0; i < 40; i++) if ((await call('POST', '/v1/auth/otp/minta', { body: { nomor: ASING, device_id: uuid() } })).s === 429) kena++; assert.ok(kena >= 20, 'laju per IP'); clock += 11 * 60_000; assert.equal((await call('POST', '/v1/auth/otp/minta', { body: { nomor: ASING, device_id: uuid() } })).s, 202, 'pulih sesudah jendelanya lewat');
  clock += 181 * 86400_000; const r = await call('GET', '/v1/sinkron/tarik', { token: T }); assert.deepEqual([r.s, r.b.kode], [401, 'token_tidak_valid']); saklar({}); assert.equal(auth.RULES.maxTries, 5);
});

test('#46, O17: unduhan bisa dilanjutkan, berkas yang berganti diulang, pengunduh diam diputus', async () => {
  fs.mkdirSync(p('rilis'), { recursive: true }); const isi = crypto.randomBytes(300_000); const sha = (b) => crypto.createHash('sha256').update(b).digest('hex'); fs.writeFileSync(p('rilis', 'meowdiscens-9.9.9.apk'), isi); fs.writeFileSync(p('rilis', 'versi.json'), JSON.stringify({ rilis: [{ versi: '9.9.9', versi_kode: 99, berkas: 'meowdiscens-9.9.9.apk', sha256: sha(isi) }] }));
  const U = H + '/v1/unduh/9.9.9'; const ambil = async (h = {}, method = 'GET') => { const r = await fetch(U, { headers: h, method }); return { s: r.status, b: Buffer.from(await r.arrayBuffer()), h: r.headers }; };
  const penuh = await ambil(); assert.equal(penuh.s, 200); assert.equal(penuh.h.get('accept-ranges'), 'bytes'); const etag = penuh.h.get('etag'); assert.equal(etag, `"${sha(isi)}"`);
  const a = await ambil({ range: 'bytes=0-99999' }), b = await ambil({ range: 'bytes=100000-', 'if-range': etag }); assert.deepEqual([a.s, b.s, b.h.get('content-range')], [206, 206, 'bytes 100000-299999/300000']); assert.equal(sha(Buffer.concat([a.b, b.b])), sha(isi), 'potongan menyambung utuh');
  assert.equal((await ambil({ range: 'bytes=-100' })).b.length, 100); assert.equal((await ambil({ range: 'bytes=300000-' })).s, 416); assert.equal((await ambil({ range: 'bytes=5-1' })).s, 200); assert.equal((await ambil({ range: 'bytes=100000-', 'if-range': '"berkas-lain"' })).s, 200, 'berkas berganti: mulai dari awal'); const hd = await ambil({}, 'HEAD'); assert.deepEqual([hd.s, hd.h.get('content-length'), hd.b.length], [200, '300000', 0]);
  fs.writeFileSync(p('besar.apk'), Buffer.alloc(24 * 1024 * 1024)); const lim = rilis.createLimiter({ serentak: 1 }); const { createServer: http } = await import('node:http'); const s2 = http((q, r) => { if (rilis.layaniUnduh(q, r, { file: p('besar.apk'), size: 24 * 1024 * 1024, versi: '1.0.0', sidik: 'x' }, lim, { diamMs: 300 }) === 503) { r.writeHead(503); r.end(); } }); await new Promise((r) => s2.listen(0, '127.0.0.1', r));
  const diam = net.connect(s2.address().port, '127.0.0.1'); diam.pause(); diam.on('error', () => {}); diam.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n'); await new Promise((r) => setTimeout(r, 150)); const alamat = `http://127.0.0.1:${s2.address().port}/`; assert.equal((await fetch(alamat)).status, 503, 'jatah terpakai'); await new Promise((r) => setTimeout(r, 1200)); const lagi = await fetch(alamat); assert.equal(lagi.status, 200, 'yang diam diputus, jatahnya kembali'); await lagi.body.cancel(); diam.destroy(); s2.closeAllConnections(); s2.close();
});

test('O22: pembatas laju tidak makin berat saat diserang', () => { const L = rilis.createLimiter({ perMenit: 60 }); const t = process.hrtime.bigint(); let ya = 0; for (let i = 0; i < 200_000; i++) if (L.boleh('1.1.1.1', 1000)) ya++; assert.equal(ya, 60); assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 1500); });

test('O23, #97: umpan balik dicoba lagi bila gagal disimpan; kode masuk hanya ke nomor yang boleh', async () => {
  fs.rmSync(p('keluar'), { recursive: true, force: true }); ob.enqueue('umpan_balik', { uid: 'u921', teks: 'tombol kecil' }, clock); let n = 0; const o = { now: clock, send: async () => { n++; }, feedback: async () => { throw new Error('disk penuh'); } };
  await ob.drainOutbox(o); assert.equal(kotak().length, 1, 'masih ada'); await ob.drainOutbox({ ...o, feedback: async (x) => { n += x.teks.length; } }); assert.equal(kotak().length, 0); assert.equal(n, 12);
  ob.enqueue('umpan_balik', { uid: 'u921', teks: 'x' }, clock - 8 * 86400_000); await ob.drainOutbox(o); assert.equal(kotak().length, 0, 'sesudah 7 hari dibuang'); const catat = [];
  for (const nomor of [N1, ASING]) ob.enqueue('otp', { nomor, kode: '123456', exp: clock + 60_000 }, clock); const kirimKe = []; const r = await ob.drainOutbox({ now: clock, send: async (j) => kirimKe.push(j), feedback: async () => {}, boleh: async (x) => x === N1, log: (ev, f) => catat.push({ ev, ...f }) });
  assert.deepEqual([r.otp, r.buang, kirimKe], [1, 1, [N1 + '@s.whatsapp.net']]); assert.ok(catat.some((l) => l.why === 'belum-pernah-chat')); assert.ok(!JSON.stringify(catat).includes(ASING), 'log tanpa nomor');
});

test('O25: Raw terhapus > 30 hari baru dibuang bila saklarnya nyala, beserta nilainya', () => {
  const db = sync.userDb('u922'); sync.kirim('u922', { items: [item('hasil_belajar', { teks: 'akan dihapus' })] }, { now: clock }); const id = db.prepare("SELECT id FROM raw WHERE teks = 'akan dihapus'").get().id; sync.kirim('u922', { items: [item('hapus_raw', { raw_id: id })] }, { now: clock });
  assert.deepEqual(sync.buangTerhapus('u922', clock + 29 * 86400_000), { raw: 0, versi: 0 }); assert.equal(sync.buangTerhapus('u922', clock + 31 * 86400_000).raw, 1); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM raw WHERE id = ?').get(id).n, 0);
});

test('log tidak pernah memuat pesan galat mentah: pesan JSON.parse, RegExp, atau pencarian bisa menyalin potongan catatan orang', () => {
  const akar = path.resolve(import.meta.dirname, '..', 'src', 'app'); const salah = [];
  for (const f of fs.readdirSync(akar, { recursive: true }).map(String).filter((x) => x.endsWith('.js')))
    fs.readFileSync(path.join(akar, f), 'utf8').split('\n').forEach((b, i) => { if (/\b(?:e|err|error|galat|x)\??\.message\b|String\((?:e|err|error)\)/.test(b.replace(/\/\/.*$/, ''))) salah.push(`${f}:${i + 1}`); });
  assert.deepEqual(salah, [], 'pakai ringkasGalat(e) dari ai/catat.js');
});
