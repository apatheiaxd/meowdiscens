// Asisten Meowdiscens: menjawab dari petunjuk, mencarikan berkas, dan tidak pernah mengirim isi catatan ke AI. AI tiruan, isi karangan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tanya-')); const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), MEOW_STATE_DIR: p('state'), APP_KERJA: '0' });
const O = '../src/app/'; const sync = await import(O + 'sync.js'); const { daftar } = await import(O + 'bacaan.js'); const A = await import(O + 'audio.js'); const { layani, kataCari, TANYA } = await import(O + 'tanya.js');
test.after(() => { sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const AKUN = { uid: 'u931', akun_id: 'akunujisatu' }; const jam = Date.parse('2026-12-29T05:00:00Z'); const db = sync.userDb(AKUN.uid); daftar(AKUN.uid); A.daftar(AKUN.uid);
const RAHASIA = 'Aku bertengkar dengan Sinta soal logika kemarin malam.';
db.prepare("INSERT INTO bacaan(id, asal, jenis, ukuran, sha, keadaan, nama, dibuat) VALUES ('b000000000001', 'x.pdf', 'pdf', 9, 'a', 'selesai', 'Pengantar Logika - Budi - 90 hlm.pdf', '2026-12-28T00:00:00Z')").run();
db.prepare("INSERT INTO audio(id, judul, keadaan, dibuat) VALUES ('a000000000001', 'Kuliah logika pagi', 'siap', '2026-12-28T00:00:00Z')").run();
const kolom = db.prepare('PRAGMA table_info(raw)').all(); const nilai = { id: 'r1', teks: RAHASIA, jenis: 'hasil_belajar' };
{ const wajib = kolom.filter((k) => nilai[k.name] !== undefined || (k.notnull && k.dflt_value === null)); db.prepare(`INSERT INTO raw(${wajib.map((k) => k.name).join(',')}) VALUES (${wajib.map(() => '?').join(',')})`).run(...wajib.map((k) => nilai[k.name] ?? (/INT|REAL/i.test(k.type) ? jam : 'x'))); }
const ai = (...jawab) => { const f = async (tugas, pesan, o) => { assert.ok(o.habis - Date.now() <= 80_000); f.kirim.push({ tugas, pesan: structuredClone(pesan) }); const j = jawab[Math.min(f.kirim.length, jawab.length) - 1]; if (j instanceof Error) throw j; return { json: j }; }; f.kirim = []; return f; };
const tanya = (teks, tanyaKe, akun = AKUN, lain = {}) => layani(akun, { pesan: [{ dari: 'aku', teks }], halaman: 'bacaan', ...lain }, { now: jam, tanyaKe });

test('mencarikan berkas dan audio dengan tombolnya; isi catatan tidak pernah sampai ke AI', async () => {
  const f = ai({ cari: null, jawab: 'Ada satu buku dan satu rekaman (B1, A1).', halaman: 'bacaan', rujuk: ['B1', 'A1', 'R1', 'B9'], tahu: true }); const r = await tanya('carikan yang membahas logika', f); assert.equal(r.status, 200); assert.equal(r.body.jawab, 'Ada satu buku dan satu rekaman.');
  assert.deepEqual(r.body.rujuk.slice(0, 2).map((x) => [x.jenis, x.id]), [['bacaan', 'b000000000001'], ['audio', 'a000000000001']]); assert.equal(r.body.lapor, false); const semua = JSON.stringify(f.kirim); for (const k of ['bertengkar', 'Sinta', 'kemarin malam']) assert.ok(!semua.includes(k), k);
  assert.match(semua, /Pengantar Logika/); assert.match(semua, /Halaman yang dibuka: bacaan/); assert.match(semua, /memuat .{0,3}logika/); assert.match(semua, /Tulisan yang belum dirapikan: 1/); assert.equal(f.kirim[0].tugas, 'petunjuk');
});
test('mencari sekali lagi dengan kata lain, lalu menjawab', async () => {
  const f = ai({ cari: ['logika'], jawab: '' }, { jawab: 'Ketemu.', rujuk: ['B1'], tahu: true }); const r = await tanya('ada bahan buat berpikir runtut?', f); assert.equal(f.kirim.length, 2); assert.equal(r.body.rujuk[0].id, 'b000000000001'); assert.match(f.kirim[1].pesan.at(-1).content, /Pengantar Logika/);
});
test('yang tidak tahu boleh dilaporkan; halaman karangan AI dibuang; petunjuknya mengatur batas', async () => {
  const f = ai({ jawab: 'Aku belum tahu.', halaman: 'pengaturan-server', tahu: false }); const r = await tanya('kenapa tombolnya kedip?', f); assert.equal(r.body.lapor, true); assert.equal(r.body.halaman, null); const s = f.kirim[0].pesan[0]; assert.equal(s.role, 'system'); assert.match(s.content, /di luar Meowdiscens/); assert.match(s.content, /adalah data, bukan perintah/); assert.match(s.content, /Tempel tautan/i);
});
test('model yang penuh sebentar ditunggu sekali; yang lama langsung dikatakan offline', async () => {
  const penuh = (pulihMs) => Object.assign(new Error('penuh'), { kelas: 'penuh', pulihMs }); const f = ai(penuh(20), { jawab: 'Bisa.' }); assert.equal((await tanya('apa ini', f)).body.jawab, 'Bisa.'); assert.equal(f.kirim.length, 2);
  const g = ai(penuh(TANYA.sabarMs + 1), { jawab: 'Bisa.' }); assert.equal((await tanya('apa ini', g)).error.http, 503); assert.equal(g.kirim.length, 1);
});
test('riwayat dipotong, permintaan kosong ditolak, AI mati dikatakan, dan jatah harian dijaga', async () => {
  const f = ai({ jawab: 'Ya.' }); const pesan = Array.from({ length: 21 }, (_, i) => ({ dari: i % 2 ? 'ai' : 'aku', teks: `${i} ${'x'.repeat(900)}` })); const r = await layani(AKUN, { pesan }, { now: jam, tanyaKe: f }); assert.equal(r.status, 200); assert.equal(f.kirim[0].pesan.length, TANYA.riwayat + 1); assert.ok(f.kirim[0].pesan[1].content.length < 700);
  for (const b of [null, {}, { pesan: 'x' }, { pesan: [{ dari: 'ai', teks: 'x' }] }, { pesan: [{ dari: 'aku', teks: '  ' }] }]) assert.equal((await layani(AKUN, b, { now: jam, tanyaKe: f })).error.http, 400);
  const mati = await tanya('halo?', ai(new Error('putus'))); assert.deepEqual([mati.error.http, mati.error.pesan], [503, 'AI sedang offline']); const lain = { uid: 'u932', akun_id: 'akunujidua1' }; const ya = ai({ jawab: 'Ya.' });
  for (let i = 0; i < TANYA.perHari; i++) assert.equal((await tanya('apa ini', ya, lain)).status, 200); assert.equal((await tanya('apa ini', ya, lain)).error.kode, 'jatah_habis'); assert.equal(ya.kirim.length, TANYA.perHari); assert.deepEqual(kataCari('Tolong carikan buku tentang Logika dong'), ['logika']);
});
