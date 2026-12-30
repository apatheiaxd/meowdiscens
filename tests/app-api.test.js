// Butir 91 J: kerangka tipis API aplikasi (kontrak v0.2). Semua di direktori sementara; TIDAK ada pesan WhatsApp sungguhan
// (kotak keluar dibaca langsung dari berkas; pengirim di-stub). Nomor di sini fiktif.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';

const base = await mkdtemp(path.join(os.tmpdir(), 'appapi-'));
const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db') });
const rules = await import('../src/app/rules.js');
const acc = await import('../src/app/accounts.js');
const sync = await import('../src/app/sync.js');
const ob = await import('../src/app/outbox.js');
const { createServer } = await import('../src/app/server.js');

const N1 = '620000000001', N2 = '620000000002', ASING = '620000000009';
acc.upsertAccount({ nomor: N1, uid: 'u901' }); acc.upsertAccount({ nomor: '0' + N2.slice(2), uid: 'u902' });   // awalan 0 dinormalkan
let clock = Date.parse('2026-11-22T03:00:00Z');
const server = createServer({ now: () => clock });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL0 = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.closeAllConnections(); server.close(); sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });

const call = async (m, pth, { body, token, raw } = {}) => {
  const r = await fetch(URL0 + pth, { method: m, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const txt = await r.text(); return { s: r.status, b: txt ? JSON.parse(txt) : null };
};
const uuid = () => crypto.randomUUID();
const outbox = () => (fs.existsSync(p('keluar')) ? fs.readdirSync(p('keluar')).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(p('keluar', n), 'utf8'))) : []);
const clearOutbox = () => fs.rmSync(p('keluar'), { recursive: true, force: true });
async function login(nomor, device = uuid()) {
  clock += 61 * 60_000; clearOutbox();                                     // lewati batas per nomor (3 kiriman per jam)
  const a = await call('POST', '/v1/auth/otp/minta', { body: { nomor, device_id: device, nama_perangkat: 'HP uji' } }); assert.equal(a.s, 202);
  const kode = outbox().find((o) => o.kind === 'otp')?.kode; assert.ok(kode, 'kode OTP masuk kotak keluar');
  const b = await call('POST', '/v1/auth/otp/periksa', { body: { nomor, device_id: device, kode } }); assert.equal(b.s, 200);
  return { token: b.b.token_perangkat, akun: b.b.akun_id, device };
}
const item = (jenis, isi, extra = {}) => ({ id: uuid(), jenis, dibuat: new Date(clock).toISOString(), isi, ...extra });
async function pullAll(token, kursor = '') {
  const ev = []; let k = kursor;
  for (let i = 0; i < 50; i++) { const r = await call('GET', `/v1/sinkron/tarik?kursor=${encodeURIComponent(k)}&batas=3`, { token }); assert.equal(r.s, 200); ev.push(...r.b.peristiwa); k = r.b.kursor; if (!r.b.ada_lagi) break; }
  return { ev, kursor: k };
}

test('aturan bersama: hitung kata, teks, nomor, waktu', () => {
  assert.equal(rules.countWords('  satu dua, tiga !! 🙂 4 '), 4);
  assert.equal(rules.countWords('— … !!'), 0);
  assert.equal(rules.cleanText('a\r\nb'), 'a\nb'); assert.equal(rules.cleanText('a\u0007'), null); assert.equal(rules.cleanText('a\tb'), 'a\tb');
  assert.equal(rules.codePoints('😀ab'), 3);
  assert.equal(rules.normNomor('+62 812-3456-789'), '628123456789'); assert.equal(rules.normNomor('0812 3456 789'), '628123456789'); assert.equal(rules.normNomor('abc'), null);
  const now = Date.parse('2026-11-22T00:00:00Z');
  assert.equal(rules.clampTime('2026-11-22T00:04:00Z', now), Date.parse('2026-11-22T00:04:00Z'));
  assert.equal(rules.clampTime('2026-11-23T00:00:00Z', now), now);
  assert.equal(rules.wibDay(Date.parse('2026-11-21T17:30:00Z')), '2026-11-22');   // 00.30 WIB
});

test('health tanpa token; alamat asing 404; tanpa token 401', async () => {
  const h = await call('GET', '/v1/health'); assert.equal(h.s, 200); assert.deepEqual(Object.keys(h.b).sort(), ['ai', 'api', 'ok', 'waktu']); assert.match(h.b.ai, /^[a-z_]+$/, '#123: satu kata keadaan AI, tanpa rincian');
  assert.equal((await call('GET', '/v1/tidak-ada')).s, 404);
  const t = await call('GET', '/v1/sinkron/tarik'); assert.equal(t.s, 401); assert.equal(t.b.kode, 'token_tidak_valid');
});

test('OTP: 202 seragam, hanya nomor terdaftar dikirim, batas per perangkat, salah/kedaluwarsa, uid tak bocor', async () => {
  clearOutbox();
  const d1 = uuid(), d2 = uuid();
  const a = await call('POST', '/v1/auth/otp/minta', { body: { nomor: ASING, device_id: d1 } });
  assert.equal(a.s, 202); assert.deepEqual(a.b, { berlaku_detik: 600, ulang_setelah_detik: 600 });
  assert.equal(outbox().length, 0, 'nomor tak terdaftar: tak ada pesan');
  const again = await call('POST', '/v1/auth/otp/minta', { body: { nomor: N1, device_id: d1 } });   // ganti nomor di jendela 10 menit
  assert.equal(again.s, 429); assert.equal(again.b.kode, 'terlalu_sering'); assert.ok(again.b.rinci.ulang_setelah_detik > 0);
  assert.equal((await call('POST', '/v1/auth/otp/minta', { body: { nomor: N1, device_id: 'bukan-uuid' } })).s, 422);
  const ok = await call('POST', '/v1/auth/otp/minta', { body: { nomor: N1, device_id: d2 } }); assert.equal(ok.s, 202);
  const o = outbox(); assert.equal(o.length, 1); assert.equal(o[0].nomor, N1); assert.match(o[0].kode, /^\d{6}$/);
  const wrong = o[0].kode === '000000' ? '111111' : '000000';
  const w = await call('POST', '/v1/auth/otp/periksa', { body: { nomor: N1, device_id: d2, kode: wrong } });
  assert.equal(w.s, 400); assert.equal(w.b.kode, 'kode_salah'); assert.equal(w.b.rinci.sisa_percobaan, 4);
  const other = await call('POST', '/v1/auth/otp/periksa', { body: { nomor: N1, device_id: uuid(), kode: o[0].kode } });   // kode terikat perangkat
  assert.equal(other.s, 410);
  const good = await call('POST', '/v1/auth/otp/periksa', { body: { nomor: N1, device_id: d2, kode: o[0].kode } });
  assert.equal(good.s, 200); assert.ok(good.b.token_perangkat.length >= 40); assert.match(good.b.akun_id, /^[0-9a-f]{24}$/);
  assert.equal(good.b.zona_waktu, 'Asia/Jakarta'); assert.ok(!JSON.stringify(good.b).includes('u901'), 'uid tak pernah ke klien');
  assert.equal((await call('POST', '/v1/auth/otp/periksa', { body: { nomor: N1, device_id: d2, kode: o[0].kode } })).s, 410, 'sekali pakai');
});

test('OTP: 5 percobaan lalu hangus; batas per nomor diam-diam', async () => {
  clock += 11 * 60_000; clearOutbox();
  const d = uuid(); await call('POST', '/v1/auth/otp/minta', { body: { nomor: N2, device_id: d } });
  const kode = outbox()[0].kode; const wrong = kode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await call('POST', '/v1/auth/otp/periksa', { body: { nomor: N2, device_id: d, kode: wrong } });
  assert.equal((await call('POST', '/v1/auth/otp/periksa', { body: { nomor: N2, device_id: d, kode } })).s, 410);
  clearOutbox();
  for (let i = 0; i < 4; i++) assert.equal((await call('POST', '/v1/auth/otp/minta', { body: { nomor: N2, device_id: uuid() } })).s, 202);
  assert.equal(outbox().length, 2, 'per nomor maks 3 kiriman per jam (1 sudah terpakai): sisanya diam-diam');
});

test('kirim: idempoten, duplikat = hasil asli, validasi, topik digabung, selesai tepat sekali, dua perangkat', async () => {
  clock += 2 * 3600_000;
  const A = await login(N1); clock += 11 * 60_000; const B = await login(N1);
  await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: ['Fisika', 'Mekanika'].map((nama) => item('isi_bidang', { nama, teks: `Penjelasan ${nama}.` })) } });   // bidang baru ada bila dijelaskan
  const t1 = item('tambah_topik', { judul: 'Hukum  Newton', bidang: ['Fisika'] });
  const r1 = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [t1, t1] } });
  assert.equal(r1.s, 200); assert.equal(r1.b.hasil[0].status, 'diterima'); assert.equal(r1.b.hasil[1].status, 'duplikat');
  const tid = r1.b.hasil[0].topik_id; assert.equal(tid, t1.id, 'topik baru: topik_id = id item');
  const g = await call('POST', '/v1/sinkron/kirim', { token: B.token, body: { items: [item('tambah_topik', { judul: 'hukum newton', bidang: ['Mekanika'] })] } });
  assert.equal(g.b.hasil[0].kode, 'digabung'); assert.equal(g.b.hasil[0].topik_id, tid);
  const short = item('selesai_topik', { topik_id: tid, teks: '   ' });   // putaran 16: tanpa minimal kata; yang ditolak hanya teks kosong
  const tenWords = 'Gaya sama dengan massa kali percepatan pada benda yang bergerak lurus';
  const done = [item('selesai_topik', { topik_id: tid, teks: tenWords })];
  const r2 = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [short, ...done, item('entah', {}), { id: 'x', jenis: 'hasil_belajar' }] } });
  assert.deepEqual(r2.b.hasil.map((h) => h.kode), ['validasi_gagal', 'ok', 'jenis_tidak_dikenal', 'validasi_gagal']);
  const again = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: done } });
  assert.equal(again.b.hasil[0].status, 'duplikat'); assert.equal(again.b.hasil[0].asli_status, 'diterima');
  const other = await call('POST', '/v1/sinkron/kirim', { token: B.token, body: { items: [item('selesai_topik', { topik_id: tid, teks: tenWords })] } });
  assert.equal(other.b.hasil[0].status, 'duplikat'); assert.equal(other.b.hasil[0].kode, 'sudah_selesai');
  const { ev } = await pullAll(B.token);
  const cnt = ev.filter((e) => e.jenis === 'penghitung').pop().data;
  assert.deepEqual(cnt, { completed_topics_total: 1, completed_topics_by_field: { Fisika: 1, Mekanika: 1 } });
  const top = ev.filter((e) => e.jenis === 'topik' && e.data.id === tid).pop().data;
  assert.equal(top.status, 'selesai'); assert.ok(top.kunci_acak >= 0 && top.kunci_acak < 1);
  const hb = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [item('hasil_belajar', { teks: 'catatan bebas dari video', topik_id: null })] } });
  assert.equal(hb.b.hasil[0].status, 'diterima');
  assert.equal((await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [] } })).s, 422);
  assert.equal((await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: Array.from({ length: 51 }, () => item('hasil_belajar', { teks: 'x' })) } })).s, 422);
  assert.equal((await call('POST', '/v1/sinkron/kirim', { token: A.token, raw: JSON.stringify({ items: [item('hasil_belajar', { teks: 'a'.repeat(300000) })] }) })).s, 413);
  assert.equal((await call('POST', '/v1/sinkron/kirim', { token: A.token, raw: '{bukan json' })).s, 400);
});

test('tarik: keadaan penuh bertahap lalu peristiwa; kunci_acak tetap; kursor rusak 400; kursor dipangkas 410', async () => {
  clock += 11 * 60_000; const A = await login(N2);
  await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: ['A', 'B', 'C', 'D'].map((j) => item('tambah_topik', { judul: 'Topik ' + j, bidang: [] })) } });
  const first = await pullAll(A.token);
  const k1 = first.ev.filter((e) => e.jenis === 'topik').map((e) => [e.data.id, e.data.kunci_acak]);
  assert.equal(k1.length, 4);
  const second = await pullAll(A.token);
  assert.deepEqual(second.ev.filter((e) => e.jenis === 'topik').map((e) => [e.data.id, e.data.kunci_acak]), k1, 'kunci_acak sama di perangkat lain');
  const inc = await call('GET', `/v1/sinkron/tarik?kursor=${encodeURIComponent(first.kursor)}`, { token: A.token });
  assert.equal(inc.s, 200); assert.equal(inc.b.peristiwa.length, 0); assert.equal(inc.b.ada_lagi, false);
  await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [item('tambah_topik', { judul: 'Topik E' })] } });
  const inc2 = await call('GET', `/v1/sinkron/tarik?kursor=${encodeURIComponent(first.kursor)}`, { token: A.token });
  assert.equal(inc2.b.peristiwa.length, 1); assert.equal(inc2.b.peristiwa[0].jenis, 'topik'); assert.match(inc2.b.peristiwa[0].id, /^p\d+$/);
  assert.equal((await call('GET', '/v1/sinkron/tarik?kursor=rusak!!', { token: A.token })).s, 400);
  assert.equal((await call('GET', '/v1/sinkron/tarik?batas=0', { token: A.token })).s, 422);
  sync.pruneUser('u902', clock + 91 * 86400_000);
  const old = await call('GET', `/v1/sinkron/tarik?kursor=${encodeURIComponent(first.kursor)}`, { token: A.token });
  assert.equal(old.s, 410); assert.equal(old.b.kode, 'kursor_kedaluwarsa');
  assert.equal((await call('GET', '/v1/sinkron/tarik', { token: A.token })).s, 200, 'tarik penuh tetap bisa');
});

test('assessment (putaran 16): seluruh bank soal dikirim ke perangkat, jawaban mencoret, jawaban kedua ditolak soal_sudah_dijawab', async () => {
  clock += 11 * 60_000; const A = await login(N1); clock += 11 * 60_000; const B = await login(N1);
  const ids = []; for (let i = 0; i < 22; i++) ids.push(sync.addSoal('u901', { jenis_assessment: 'adiksimba', pertanyaan: 'Soal uji ' + i }, clock));
  sync.addSoal('u901', { jenis_assessment: 'recall', pertanyaan: 'Soal jenis lama' }, clock);
  const full = await pullAll(A.token);
  const soal = full.ev.filter((e) => e.jenis === 'soal');
  assert.equal(soal.filter((e) => e.data.jenis_assessment === 'adiksimba').length, 22, 'bank utuh, bukan jendela 20'); assert.equal(soal.length, 22, 'jenis yang tidak berlaku lagi tidak dikirim');
  const jawab = item('jawaban_assessment', { soal_id: ids[0], teks: 'jawabanku' });
  assert.equal((await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [jawab] } })).b.hasil[0].status, 'diterima');
  const dup = await call('POST', '/v1/sinkron/kirim', { token: B.token, body: { items: [item('jawaban_assessment', { soal_id: ids[0], teks: 'jawaban lain' })] } });
  assert.equal(dup.b.hasil[0].status, 'ditolak'); assert.equal(dup.b.hasil[0].kode, 'soal_sudah_dijawab'); assert.equal(dup.b.hasil[0].asli.jawaban_id, jawab.id);
  const inc = await call('GET', `/v1/sinkron/tarik?kursor=${encodeURIComponent(full.kursor)}`, { token: A.token });
  const ss = inc.b.peristiwa.filter((e) => e.jenis === 'soal');
  assert.deepEqual(ss.map((e) => [e.data.id, e.data.status]), [[ids[0], 'dijawab']], 'hanya pencoretan; tidak ada isi ulang jendela');
});

test('pengaturan: terakhir-menang per bidang menurut dibuat; batas nilai', async () => {
  clock += 11 * 60_000; const A = await login(N1);
  const t = (ms) => new Date(clock + ms).toISOString();
  const k = (isi, ms) => ({ id: crypto.randomUUID(), jenis: 'ubah_pengaturan', dibuat: t(ms), isi });
  const r = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [k({ jumlah_tampil: 8, mode_fokus: true, fokus_bidang: ['Fisika'], izin_rangkuman: false }, 0), k({ jumlah_tampil: 3 }, -60_000), k({ jumlah_tampil: 0 }, 0), k({ fokus_bidang: Array(21).fill('x') }, 0)] } });
  assert.deepEqual(r.b.hasil.map((h) => h.kode), ['ok', 'usang', 'validasi_gagal', 'validasi_gagal']);
  const { ev } = await pullAll(A.token);
  const { bidang_isi, ...isian } = ev.find((e) => e.jenis === 'pengaturan').data; assert.ok(bidang_isi.length); assert.deepEqual(isian, { jumlah_tampil: 8, mode_fokus: true, fokus_bidang: ['Fisika'], izin_rangkuman: false, izin_developer: false });
});

test('perangkat: daftar, cabut (401 perangkat_dicabut), keluar; pemberitahuan perangkat baru di inbox', async () => {
  clock += 11 * 60_000; const A = await login(N2); clock += 11 * 60_000; const B = await login(N2);
  const list = await call('GET', '/v1/auth/perangkat', { token: A.token });
  assert.equal(list.s, 200); const mine = list.b.perangkat.find((x) => x.ini); assert.ok(mine);
  const other = list.b.perangkat.filter((x) => !x.ini).pop();                 // urut dibuat: yang terakhir = B
  const { ev } = await pullAll(A.token);
  const inb = ev.filter((e) => e.jenis === 'inbox').map((e) => e.data);
  assert.ok(inb.some((i) => i.judul === 'Perangkat baru masuk' && i.dibaca === false));
  const read = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [item('baca_inbox', { inbox_id: inb[0].id })] } });
  assert.equal(read.b.hasil[0].status, 'diterima');
  // baca_inbox_semua: idempoten, memancarkan peristiwa inbox untuk yang tersisa
  const semua = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [item('baca_inbox_semua', {})] } });
  assert.equal(semua.b.hasil[0].status, 'diterima'); assert.equal(typeof semua.b.hasil[0].jumlah, 'number');
  const lagi = await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [item('baca_inbox_semua', {})] } });
  assert.equal(lagi.b.hasil[0].jumlah, 0);
  const sisa = (await pullAll(A.token)).ev.filter((e) => e.jenis === 'inbox').map((e) => e.data);
  assert.ok(sisa.length && sisa.every((i) => i.dibaca === true || sisa.some((j) => j.id === i.id && j.dibaca === true)));
  assert.equal((await call('DELETE', '/v1/auth/perangkat/' + other.id, { token: A.token })).s, 204);
  const gone = await call('GET', '/v1/sinkron/tarik', { token: B.token });
  assert.equal(gone.s, 401); assert.equal(gone.b.kode, 'perangkat_dicabut');
  assert.equal((await call('DELETE', '/v1/auth/perangkat/tidakada', { token: A.token })).s, 404);
  assert.equal((await call('POST', '/v1/auth/keluar', { token: A.token })).s, 204);
  const after = await call('GET', '/v1/sinkron/tarik', { token: A.token }); assert.equal(after.s, 401); assert.equal(after.b.kode, 'perangkat_dicabut');
});

test('umpan balik masuk kotak keluar; drainOutbox: OTP dikirim lewat stub, kedaluwarsa dan saat diam dibuang', async () => {
  clock += 11 * 60_000; clearOutbox(); const A = await login(N1); clearOutbox();
  await call('POST', '/v1/sinkron/kirim', { token: A.token, body: { items: [item('umpan_balik', { teks: 'tombolnya kecil', versi_app: '0.1.0' })] } });
  const fb = outbox(); assert.equal(fb.length, 1); assert.equal(fb[0].kind, 'umpan_balik'); assert.equal(fb[0].uid, 'u901');
  ob.enqueue('otp', { nomor: N1, kode: '123456', exp: clock + 60_000 }, clock);
  ob.enqueue('otp', { nomor: N1, kode: '654321', exp: clock - 1 }, clock);
  const sent = [], fbs = [];
  const r = await ob.drainOutbox({ now: clock, send: async (jid, text) => sent.push([jid, text]), feedback: async (x) => fbs.push(x) });
  assert.deepEqual(r, { otp: 1, umpan: 1, buang: 1, tahan: 0 });
  assert.equal(sent[0][0], N1 + '@s.whatsapp.net'); assert.match(sent[0][1], /123456/); assert.equal(fbs[0].uid, 'u901');
  ob.enqueue('otp', { nomor: N1, kode: '111111', exp: clock + 60_000 }, clock);
  const quiet = await ob.drainOutbox({ now: clock, silent: () => true, send: async () => { throw new Error('tak boleh'); }, feedback: async () => {} });
  assert.equal(quiet.buang, 1); assert.equal(outbox().length, 0);
});

test('akun: uid satu nomor; layanan menolak alamat publik tanpa izin', () => {
  assert.throws(() => acc.upsertAccount({ nomor: '620000000003', uid: 'u901' }), /uid sudah terdaftar/);
  assert.throws(() => acc.upsertAccount({ nomor: 'x', uid: 'u903' }), /Nomor/);
  assert.equal(acc.byNomor('+62 000-000-0001').uid, 'u901');
  assert.ok(fs.existsSync(p('users', 'u901', 'app', 'app.db')), 'data aplikasi di folder pengguna/app');
  assert.equal(fs.statSync(p('akun.json')).mode & 0o777, 0o600);
});

test('paket Learning List (HP 0.1.6): deskripsi topik, inbox.paket, GET /v1/paket/{id} milik akun saja, 404, potret 250 topik per halaman', async () => {
  const { token } = await login(N1); const o2 = await login(N2);
  const paket = await import('../src/app/paket.js');
  // tambah_topik dengan deskripsi; judul sama digabung dan deskripsi diisi dari yang baru bila lama belum punya
  const a = item('tambah_topik', { judul: 'Variabel dummy', bidang: ['Statistika'], deskripsi: '  Representasi ada tidaknya suatu hal.  ' });
  const r1 = await call('POST', '/v1/sinkron/kirim', { token, body: { items: [a, item('tambah_topik', { judul: 'Entropi', deskripsi: 'x'.repeat(2001) }), item('tambah_topik', { judul: 'Bias', deskripsi: 'a\u0000b' }), item('tambah_topik', { judul: 'Tanpa deskripsi' })] } });
  assert.deepEqual(r1.b.hasil.map((h) => h.status), ['diterima', 'ditolak', 'ditolak', 'diterima']);
  const r2 = await call('POST', '/v1/sinkron/kirim', { token, body: { items: [item('tambah_topik', { judul: 'tanpa  deskripsi', deskripsi: 'Diisi kemudian.' }), item('tambah_topik', { judul: 'Variabel dummy', deskripsi: 'Tidak menimpa.' })] } });
  assert.deepEqual(r2.b.hasil.map((h) => h.kode), ['digabung', 'digabung']);
  const uid = acc.byNomor(N1)?.uid || 'u901';
  const db = sync.userDb(uid);
  assert.equal(db.prepare("SELECT deskripsi FROM topik WHERE kunci = 'variabel dummy'").get().deskripsi, 'Representasi ada tidaknya suatu hal.');
  assert.equal(db.prepare("SELECT deskripsi FROM topik WHERE kunci = 'tanpa deskripsi'").get().deskripsi, 'Diisi kemudian.');
  // paket: berkas disimpan, item inbox membawa `paket`, rute mengembalikan teks apa adanya
  const isi = `1. pelajari A (deskripsi: x; bidang: b)\n2. pelajari B\u0000 (deskripsi: ; bidang: )\n`;
  const k = paket.kirimPaket(uid, { judul: 'Learning List: 2 topik', isi: 'uji', data: isi }, clock);
  assert.deepEqual([k.paket.jenis, k.paket.jumlah, /^k[0-9a-f]{16}$/.test(k.paket.id)], ['learning_list', 2, true]);
  const { ev } = await pullAll(token);
  assert.deepEqual(ev.find((e) => e.jenis === 'inbox' && e.data.paket)?.data.paket, k.paket);
  assert.equal(ev.find((e) => e.jenis === 'topik' && e.data.judul === 'Variabel dummy').data.deskripsi, 'Representasi ada tidaknya suatu hal.');
  assert.equal(ev.find((e) => e.jenis === 'topik' && e.data.judul === 'Tanpa deskripsi').data.deskripsi, 'Diisi kemudian.');
  const get = (id, t) => fetch(`${URL0}/v1/paket/${id}`, { headers: t ? { authorization: 'Bearer ' + t } : {} });
  const ok = await get(k.paket.id, token);
  assert.equal(ok.status, 200); assert.match(ok.headers.get('content-type'), /^text\/plain; charset=utf-8/);
  assert.equal(await ok.text(), isi);
  assert.equal((await get(k.paket.id, o2.token)).status, 404);          // bukan milik akun itu
  assert.equal((await get('k0000000000000000', token)).status, 404);    // tidak ada
  assert.equal((await get('..%2F..%2Fapp.db', token)).status, 404);     // bentuk id salah
  assert.equal((await get(k.paket.id)).status, 401);
  assert.equal(paket.simpanPaket(uid, Buffer.alloc(paket.PAKET.maksBytes + 1)), null);
  // potret 250 topik halaman per 100: tak ada yang hilang atau ganda
  const bulk = Array.from({ length: 250 }, (_, i) => item('tambah_topik', { judul: `Topik massal ${i}` }));
  for (let i = 0; i < bulk.length; i += 50) assert.equal((await call('POST', '/v1/sinkron/kirim', { token, body: { items: bulk.slice(i, i + 50) } })).s, 200);
  const seen = []; let kur = '';
  for (let i = 0; i < 20; i++) { const r = await call('GET', `/v1/sinkron/tarik?kursor=${encodeURIComponent(kur)}&batas=100`, { token }); seen.push(...r.b.peristiwa); kur = r.b.kursor; if (!r.b.ada_lagi) break; }
  const snap = seen.filter((e) => e.id.startsWith('k-topik-'));
  assert.equal(snap.length, new Set(snap.map((e) => e.id)).size); assert.ok(snap.length >= 252);
  assert.equal(seen.filter((e) => e.id === 'k-pengaturan').length, 1);
});
