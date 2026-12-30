// Reset per bagian di Meowdiscens: tiap tombol hanya mengosongkan bagiannya, bisa dibatalkan tujuh hari, dan tidak terisi lagi oleh AI yang sedang berjalan. Akun, isi, dan berkasnya karangan.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'reset-')); const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('data', 'users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_STATE_DIR: p('data', 'state'), APP_LOG_DIR: p('log'), APP_KERJA: '0', CECILIA_SOCKET: p('tidak-ada.sock') });
const S = '../src/app/'; const acc = await import(S + 'accounts.js'); const auth = await import(S + 'auth.js'); const sync = await import(S + 'sync.js'); const app = await import(S + 'kerja.js'); const R = await import(S + 'reset.js'); const { createServer } = await import(S + 'server.js');
const { sapuDb } = await import(S + 'sapuan.js'); const { soalDb } = await import(S + 'soal.js'); const { siapkanUlang } = await import(S + 'ulang.js'); const { kirimPaket } = await import(S + 'paket.js'); const { cari } = await import(S + 'cari.js'); const { semuaBagian } = await import(S + 'bagian.js'); const B = await import(S + 'bacaan.js'); const { grafDir } = await import(S + 'graf-ringkas.js');
const HARI = 86400_000, H = 3600_000; const T0 = Date.parse('2026-12-28T03:00:00Z'); let jam = T0; const server = createServer({ now: () => jam }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const URL0 = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.closeAllConnections(); server.close(); sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const iso = (t) => new Date(t).toISOString(); const uuid = () => crypto.randomUUID();
const panggil = async (m, u, token, body) => { const r = await fetch(URL0 + u, { method: m, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json() }; };
let no = 10;
/** Akun baru beserta token perangkatnya. */
function akun() {
  const nomor = `6200000000${++no}`, uid = `u9${no}`; acc.upsertAccount({ nomor, uid }); jam += 2 * H; fs.rmSync(p('keluar'), { recursive: true, force: true }); const device_id = uuid(); assert.equal(auth.requestOtp({ nomor, device_id, nama_perangkat: 'uji' }, jam).status, 202);
  const kode = fs.readdirSync(p('keluar')).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(p('keluar', n)))).find((o) => o.kind === 'otp').kode; const token = auth.verifyOtp({ nomor, device_id, kode }, jam).body.token_perangkat; jam = T0; return { uid, akun_id: acc.byNomor(nomor).akun_id, nomor, token };
}
const kirim = (uid, jenis, isi, now = T0) => { const id = uuid(); const h = sync.kirim(uid, { items: [{ id, jenis, dibuat: iso(now), isi }] }, { now }).body.hasil[0]; assert.equal(h.status, 'diterima', `${jenis}: ${h.pesan || ''}`); return id; };
const CAT = ['Fotosintesis mengubah cahaya matahari menjadi gula di dalam kloroplas tumbuhan.', 'Respirasi sel memecah gula menjadi energi yang dipakai seluruh kegiatan sel.', 'Osmosis memindahkan air lewat selaput dari larutan encer ke larutan pekat.'];
/** Satu akun dengan isi di setiap fitur. */
function isi(a) {
  const { uid } = a; const db = app.nodeDb(uid); sapuDb(uid); soalDb(uid); siapkanUlang(db); B.daftar(uid);
  kirim(uid, 'isi_bidang', { nama: 'Biologi', teks: 'Ilmu tentang makhluk hidup.' }); const topik = kirim(uid, 'tambah_topik', { judul: 'Apa itu kloroplas?', bidang: ['Biologi'] }); kirim(uid, 'tambah_topik', { judul: 'Bagaimana osmosis terjadi?', bidang: ['Biologi'] }); kirim(uid, 'ubah_pengaturan', { mode_fokus: true, fokus_bidang: ['Biologi'], jumlah_tampil: 7 });
  const raw = CAT.map((t, i) => kirim(uid, 'hasil_belajar', { teks: t, ...(i === 0 ? { topik_id: topik } : {}) }, T0 + i * 1000));
  const essay = ['Apa itu respirasi?', 'Mengapa osmosis terjadi?', 'Siapa yang belum menjawab?'].map((q) => sync.addSoalCecilia(uid, { jenis: 'adiksimba', pertanyaan: q, kunci: 'kunci', jejak: [raw[1]], bidang: 'biologi' }, T0)); const kuis = sync.addSoalCecilia(uid, { jenis: 'recall', pertanyaan: 'Hasil fotosintesis?', tipe: 'kuis', bidang: 'biologi', pilihan: { A: 'a', B: 'b', C: 'c', D: 'd' }, kunci: 'A', jejak: [raw[0]] }, T0);
  const benar = kirim(uid, 'jawaban_assessment', { soal_id: essay[0], teks: 'Respirasi adalah pemecahan gula menjadi energi di dalam sel makhluk hidup.' }), salah = kirim(uid, 'jawaban_assessment', { soal_id: essay[1], teks: 'Osmosis terjadi karena cahaya matahari menarik gula keluar dari tanah liat.' });
  const nilai = db.prepare("INSERT INTO nilai(soal_id, nilai, catatan, status, dibuat, hasil) VALUES (?, ?, 'catatan', 'ok', ?, ?)"); nilai.run(essay[0], 100, T0, 'tepat'); nilai.run(essay[1], 0, T0, 'bertentangan');
  kirim(uid, 'sesi_kuis', { mulai: iso(T0), selesai: iso(T0 + 10_000), pengaturan: { baca_dtk: 0, jawab_dtk: 30, jeda_dtk: 0, mode: 'acak', jumlah: null }, jawaban: [{ soal_id: kuis, tampil: iso(T0), pilihan_muncul: iso(T0), jawab_pada: iso(T0 + 2000), pilihan: 'A', status: 'dijawab' }] }, T0 + 60_000);
  const pol = db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?)'); pol.run(`${uid}-p1`, 'Fotosintesis', CAT[0], JSON.stringify([raw[0]]), T0, T0); pol.run(`${uid}-p2`, 'Respirasi', CAT[1], JSON.stringify([raw[1]]), T0, T0);
  kirimPaket(uid, { judul: 'Learning List: 1 pertanyaan baru', isi: '• Apa itu stomata?', data: '1. pelajari Apa itu stomata? (deskripsi: ; bidang: )\n' }, T0); sync.addInbox(uid, { judul: 'Kabar', isi: 'Pesan biasa.' }, T0); db.prepare("INSERT INTO adiksimba_usul(tanya, istilah, kata, ruang, ref, bagian, dibuat) VALUES ('Apa itu ribosom?', 'ribosom', 'apa', 'raw', ?, 0, ?)").run(raw[2], T0);
  const x = db.prepare("INSERT INTO adiksimba_cek(ref, bagian, ruang, sidik, kata, dicek, versi) VALUES (?, 0, ?, 's', 10, ?, 2)"); x.run(raw[2], 'raw', T0); x.run(`${uid}-p1`, 'polished', T0); db.prepare("INSERT INTO manual_ll(id, dibuat, teks, status, diubah, ukuran) VALUES (?, ?, 'materi karangan', 'siap', ?, 15)").run(uuid(), T0, T0);
  const f = path.join(B.bacaanDir(), a.akun_id); fs.mkdirSync(f, { recursive: true }); const id = `b${uid.slice(1)}`; fs.writeFileSync(path.join(f, `${id}.asli`), '%PDF-1.7 karangan'); db.prepare("INSERT INTO bacaan(id, asal, jenis, ukuran, sha, keadaan, dibuat) VALUES (?, 'karangan.pdf', 'pdf', 17, ?, 'siap', ?)").run(id, uid, iso(T0));
  assert.ok(cari(uid, { q: 'kloroplas' })); return { ...a, db, raw, essay, kuis, benar, salah, topik, berkas: path.join(f, `${id}.asli`) };
}
const SIDIK = { raw: 'SELECT id, jenis, hari, dibuat, teks, topik_id, soal_id FROM raw ORDER BY id', polished: 'SELECT id, judul, teks, sumber FROM polished_node ORDER BY id', topik: 'SELECT id, judul, status, bidang FROM topik ORDER BY id', soal: 'SELECT id, pertanyaan, status, bidang, jawaban_id FROM soal ORDER BY id', nilai: 'SELECT soal_id, nilai, hasil FROM nilai ORDER BY soal_id', kuis: 'SELECT * FROM kuis_sesi ORDER BY id', bidang: 'SELECT kunci, teks FROM bidang_isi ORDER BY kunci', inbox: 'SELECT id, judul FROM inbox ORDER BY id', pengaturan: 'SELECT k, v FROM pengaturan ORDER BY k', manual: 'SELECT id, teks FROM manual_ll ORDER BY id', bacaan: 'SELECT id FROM bacaan ORDER BY id' };
const foto = (db) => Object.fromEntries(Object.entries(SIDIK).map(([k, q]) => [k, JSON.stringify(db.prepare(q).all())])); const beda = (a, b) => Object.keys(SIDIK).filter((k) => a[k] !== b[k]); const n = (db, t, w = '1') => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${w}`).get().n;
const tetangga = isi(akun()); const awalTetangga = foto(tetangga.db);
/** Reset lewat pintunya, lalu bandingkan sidik tiap bagian dengan sebelumnya. */
async function reset(a, bagian, o = {}) { const awal = foto(a.db); const r = await panggil('POST', '/v1/reset', a.token, { bagian, ...o }); return { r, awal, berubah: beda(awal, foto(a.db)) }; }

test('melihat dulu: jumlah yang hilang, yang dibuat lagi, dan kata yang harus diketik; menghitung tidak mengubah apa pun', async () => {
  const a = isi(akun()); const awal = foto(a.db); const g = await panggil('GET', '/v1/reset', a.token); assert.equal(g.s, 200); assert.deepEqual(g.j.bagian.map((x) => [x.id, x.kata]), [['penilaian', null], ['bidang', null], ['learning', null], ['raw', 'hapus raw'], ['polished', null], ['akun', 'reset akun']]);
  const h = (id) => Object.fromEntries(g.j.bagian.find((x) => x.id === id).hilang.map((x) => [x.nama, x.n])); assert.deepEqual(h('penilaian'), { 'Soal yang sudah dijawab': 3, 'Hasil dan kritik': 2, 'Sesi kuis': 1, 'Jadwal ulangan': n(a.db, 'ulang') }); assert.deepEqual(h('raw'), { Tulisan: 6, Kata: a.db.prepare('SELECT SUM(kata) AS n FROM raw').get().n, 'Di antaranya jawaban Assessment': 3 });
  assert.equal(h('learning')['Pertanyaan menunggu'], n(a.db, 'topik', "status = 'antre'")); assert.equal(h('polished')['Catatan rapi'], 2); assert.deepEqual(g.j.berkas.map((x) => [x.id, x.n, x.byte]), [['bacaan', 1, 17], ['audio', 0, 0]]); for (const x of g.j.bagian) assert.ok(x.lagi.length > 20 && !x.kosong, x.id);
  for (const b of g.j.bagian) { const k = await panggil('POST', '/v1/reset', a.token, { bagian: b.id, kering: true }); assert.deepEqual([k.s, k.j.hilang], [200, b.hilang]); } assert.deepEqual(beda(awal, foto(a.db)), []); assert.equal((await panggil('POST', '/v1/reset', a.token, { bagian: 'semua' })).s, 422); assert.equal((await panggil('GET', '/v1/reset', null)).s, 401); assert.equal(fs.existsSync(path.join(R.batalDir(), a.uid)), false);
  for (const [bagian, kata] of [['raw', ''], ['raw', 'reset akun'], ['akun', 'hapus raw']]) assert.deepEqual([(await reset(a, bagian, { kata })).r.j.galat?.kode ?? 'kata_salah', (await reset(a, bagian, { kata })).berubah], ['kata_salah', []]);
});

test('penilaian: soal terjawab, hasil, dan kuis hilang; soal yang belum dijawab dan semua jawaban di Raw tetap; jawaban yang salah tidak pernah menjadi bahan', async () => {
  const a = isi(akun()); const { r, awal, berubah } = await reset(a, 'penilaian'); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual(berubah, ['raw', 'soal', 'nilai', 'kuis']); assert.deepEqual(a.db.prepare('SELECT pertanyaan FROM soal').all().map((x) => x.pertanyaan), ['Siapa yang belum menjawab?']); assert.deepEqual([n(a.db, 'nilai'), n(a.db, 'kuis_sesi'), n(a.db, 'kuis_jawab'), n(a.db, 'ulang')], [0, 0, 0, 0]);
  assert.deepEqual([n(a.db, 'raw', "jenis = 'jawaban_assessment'"), n(a.db, 'raw', "jenis = 'jawaban_kuis'"), n(a.db, 'raw', "jenis = 'hasil_belajar'")], [2, 0, 3]); assert.equal(sync.bacaRaw(a.uid, {}).body.entri.find((x) => x.id === a.salah).sumber.pertanyaan, 'Mengapa osmosis terjadi?', 'pertanyaannya tetap terbaca'); const bahan = semuaBagian(a.db).map((x) => x.ref); assert.ok(bahan.includes(a.benar)); assert.ok(!bahan.includes(a.salah), 'jawaban yang bertentangan bukan bahan');
  const b = await panggil('POST', '/v1/reset/batal', a.token, { id: r.j.id }); assert.deepEqual([b.s, b.j.dilewati], [200, 0], JSON.stringify(b.j)); assert.deepEqual(beda(awal, foto(a.db)), []); assert.equal(n(a.db, 'raw', 'bahan IS NOT NULL'), 0);
});

test('bidang: deskripsi, label, dan fokus hilang; topik, soal, dan catatannya tetap; namanya menjadi calon yang ditanyakan lagi', async () => {
  const a = isi(akun()); const { r, awal, berubah } = await reset(a, 'bidang'); assert.equal(r.s, 200); assert.deepEqual(berubah, ['topik', 'soal', 'bidang', 'pengaturan']); assert.equal(n(a.db, 'topik'), 2); assert.equal(n(a.db, 'topik', "bidang <> '[]'"), 0); assert.equal(n(a.db, 'soal', "bidang <> 'umum'"), 0); assert.equal(n(a.db, 'topik', "bidang_calon LIKE '%Biologi%'"), 2);
  const ps = Object.fromEntries(a.db.prepare('SELECT k, v FROM pengaturan').all().map((x) => [x.k, x.v])); assert.equal(ps.fokus_bidang, undefined); assert.equal(ps.jumlah_tampil, '7', 'pengaturan lain tetap'); const { calonBidang } = await import(S + 'bidang.js'); assert.deepEqual(calonBidang(a.db).map((x) => x.toLowerCase()), ['biologi']);
  assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: r.j.id })).s, 200); assert.deepEqual(beda(awal, foto(a.db)), []);
});

test('Learning List: pertanyaan, usulan, paket yang belum dibaca, dan catatan sapuan hilang; Raw tetap menyebut pertanyaannya', async () => {
  const a = isi(akun()); const f = path.join(process.env.USERS_DIR, a.uid, 'app', 'paket'); assert.equal(fs.readdirSync(f).length, 1); const { r, awal, berubah } = await reset(a, 'learning'); assert.equal(r.s, 200); assert.deepEqual(berubah, ['topik', 'inbox']); assert.deepEqual([n(a.db, 'topik'), n(a.db, 'adiksimba_usul'), n(a.db, 'adiksimba_cek'), n(a.db, 'inbox'), fs.readdirSync(f).length], [0, 0, 0, 1, 0]);
  assert.equal(sync.bacaRaw(a.uid, {}).body.entri.find((x) => x.id === a.raw[0]).sumber.judul, 'Apa itu kloroplas?'); assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: r.j.id })).s, 200); assert.deepEqual(beda(awal, foto(a.db)), []); assert.deepEqual([n(a.db, 'adiksimba_usul'), n(a.db, 'adiksimba_cek'), fs.readdirSync(f).length], [1, 2, 1]);
});

test('Raw: semua tulisan hilang; Polished tetap dan tidak disusun ulang atau dibuang karena bahannya tidak ada', async () => {
  const a = isi(akun()); const { r, awal, berubah } = await reset(a, 'raw', { kata: ' Hapus RAW ' }); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual(berubah, ['raw']); assert.equal(n(a.db, 'raw'), 0); const dipanggil = [];
  const call = async (rute) => { dipanggil.push(rute); return rute === '/adiksimba' ? { ok: true, body: { hal: [], butir: [], terjawab: [], ditolak: {} } } : { ok: true, body: { butir: [], catatan: [], ditolak: {} } }; }; for (let i = 1; i < 4; i++) await app.putaranUser(a.uid, { call, now: T0 + i * H }); assert.ok(!dipanggil.includes('/susun')); assert.equal(n(a.db, 'polished_node'), 2);
  const baru = kirim(a.uid, 'hasil_belajar', { teks: 'Tulisan yang dibuat sesudah reset.' }, T0 + 5 * H); assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: r.j.id })).s, 200); assert.equal(n(a.db, 'raw'), 7); assert.equal(n(a.db, 'raw', `id = '${baru}'`), 1); a.db.prepare('DELETE FROM raw WHERE id = ?').run(baru); assert.deepEqual(beda(awal, foto(a.db)).filter((k) => k !== 'soal'), []);
});

test('Polished: catatan rapi hilang lalu disusun lagi dari Raw; dibatalkan = yang lama kembali tanpa kembarannya', async () => {
  const a = isi(akun()); const { r, awal, berubah } = await reset(a, 'polished'); assert.equal(r.s, 200); assert.deepEqual(berubah, ['polished']); assert.equal(n(a.db, 'polished_node'), 0); assert.ok(app.belumDirapikan(a.db) >= 3, 'semua Raw menunggu disusun');
  a.db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?)').run('baru-ai', 'Fotosintesis', 'Susunan baru.', JSON.stringify([a.raw[0]]), T0 + H, T0 + H); a.db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah, diubah_manual) VALUES (?, ?, ?, ?, ?, ?, ?)').run('baru-orang', 'Fotosintesis', 'Disunting.', JSON.stringify([a.raw[0]]), T0 + H, T0 + H, T0 + H);
  assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: r.j.id })).s, 200); assert.deepEqual(a.db.prepare('SELECT id FROM polished_node ORDER BY id').all().map((x) => x.id), ['baru-orang', `${a.uid}-p1`, `${a.uid}-p2`]); a.db.prepare("DELETE FROM polished_node WHERE id = 'baru-orang'").run(); assert.deepEqual(beda(awal, foto(a.db)), []);
});

test('akun: semua kosong, orangnya tetap terdaftar dan tetap masuk; Bacaan hanya ikut bila dicentang; salinan lama tidak tertinggal', async () => {
  const a = isi(akun()); const app1 = path.join(process.env.USERS_DIR, a.uid, 'app'); fs.writeFileSync(path.join(app1, 'app.sebelum-ulang-susun-1.db'), 'salinan lama'); const { r, awal } = await reset(a, 'akun', { kata: 'reset akun' }); assert.equal(r.s, 200, JSON.stringify(r.j));
  for (const t of ['raw', 'polished_node', 'topik', 'soal', 'nilai', 'kuis_sesi', 'bidang_isi', 'inbox', 'pengaturan', 'manual_ll', 'jejak', 'adiksimba_cek', 'hasil', 'penghitung']) assert.equal(n(a.db, t), 0, t); assert.equal(n(a.db, 'bacaan'), 1); assert.ok(fs.existsSync(a.berkas)); assert.ok(!fs.readdirSync(app1).some((x) => x.startsWith('app.sebelum')));
  assert.equal((await panggil('GET', '/v1/reset', a.token)).s, 200, 'token perangkat masih berlaku'); assert.equal(acc.byNomor(a.nomor).akun_id, a.akun_id); const sisa = fs.readdirSync(app1).filter((x) => x.endsWith('.db')).map((x) => fs.readFileSync(path.join(app1, x))); assert.ok(!sisa.some((b) => b.includes('kloroplas')), 'teks lama tidak tersisa di berkasnya');
  assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: r.j.id })).s, 200); assert.deepEqual(beda(awal, foto(a.db)), []); assert.ok(fs.existsSync(path.join(app1, 'app.sebelum-ulang-susun-1.db')));
  const d = await reset(a, 'akun', { kata: 'reset akun', bacaan: true }); assert.equal(d.r.s, 200); assert.deepEqual([n(a.db, 'bacaan'), fs.existsSync(a.berkas)], [0, false]); assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: d.r.j.id })).s, 200); assert.equal(fs.readFileSync(a.berkas, 'utf8'), '%PDF-1.7 karangan'); assert.deepEqual(beda(d.awal, foto(a.db)), []);
});

test('batal: hari keenam kembali, hari kedelapan ditolak dan salinannya hilang; milik orang lain tidak bisa disentuh', async () => {
  const a = isi(akun()), b = isi(akun()); const x = (await reset(a, 'polished')).r.j; assert.equal((await panggil('POST', '/v1/reset/batal', b.token, { id: x.id })).s, 410); for (const id of ['../..', 'r', '', x.id + '/..']) assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id })).s, 410);
  jam = T0 + 6 * HARI; assert.equal(R.sapuBatal(jam), 0); assert.deepEqual((await panggil('GET', '/v1/reset', a.token)).j.batal.map((y) => [y.id, y.bagian]), [[x.id, 'polished']]); assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: x.id })).s, 200); assert.equal(n(a.db, 'polished_node'), 2); assert.equal((await panggil('GET', '/v1/reset', a.token)).j.batal.length, 0);
  jam = T0; const y = (await reset(a, 'polished')).r.j; jam = T0 + 8 * HARI; assert.equal((await panggil('GET', '/v1/reset', a.token)).j.batal.length, 0); assert.equal((await panggil('POST', '/v1/reset/batal', a.token, { id: y.id })).s, 410); assert.ok(fs.existsSync(path.join(R.batalDir(), a.uid, y.id))); assert.equal(R.sapuBatal(jam), 1); assert.equal(fs.existsSync(path.join(R.batalDir(), a.uid)), false); jam = T0;
  const kosong = await panggil('POST', '/v1/reset', a.token, { bagian: 'polished' }); assert.equal(kosong.s, 409);
});

test('AI yang sedang bekerja saat reset: hasilnya dibuang, dan putaran berikutnya berjalan biasa', async () => {
  const a = isi(akun()); a.db.prepare('DELETE FROM polished_node').run(); a.db.prepare("DELETE FROM soal WHERE status = 'dijawab'").run(); let lepas; const tunggu = new Promise((ok) => { lepas = ok; }); let mulai; const sampai = new Promise((ok) => { mulai = ok; }); const log = [];
  const call = async (rute, b) => { mulai(rute); await tunggu; return { ok: true, body: { catatan: [{ judul: 'Dari AI', teks: CAT[0], sumber: (b.baru || []).map((x) => x.id) }], butir: [], hal: [], ditolak: {} } }; }; const jalan = app.putaran([a.uid], { call, now: T0 + H, log: (ev, f) => log.push([ev, f]) }); assert.equal(await sampai, '/susun');
  assert.equal((await reset(a, 'akun', { kata: 'reset akun' })).r.s, 200); lepas(); await jalan; assert.deepEqual([n(a.db, 'polished_node'), n(a.db, 'topik'), n(a.db, 'soal'), n(a.db, 'ai_kerja')], [0, 0, 0, 0]); assert.ok(log.some(([ev]) => ev === 'meow.dihentikan')); assert.ok(!log.some(([ev]) => ev === 'meow.gagal'));
  kirim(a.uid, 'hasil_belajar', { teks: CAT[1] }, T0 + 2 * H); log.length = 0; await app.putaran([a.uid], { call: async () => ({ ok: true, body: { catatan: [], butir: [], hal: [], terjawab: [], ditolak: {} } }), now: T0 + 4 * H, log: (ev, f) => log.push([ev, f]) }); assert.ok(!log.some(([ev]) => ev === 'meow.dihentikan' || ev === 'meow.gagal'), JSON.stringify(log));
});

test('perangkat: yang sudah terbaru pun disuruh memuat ulang, kiriman lama yang diulang tidak menghidupkan data, dan pencarian tidak menemukan yang dihapus', async () => {
  const a = isi(akun()); let k = ''; for (;;) { const r = sync.tarik(a.uid, { kursor: k, batas: 500 }, T0).body; k = r.kursor; if (!r.ada_lagi) break; } assert.equal(sync.tarik(a.uid, { kursor: k }, T0).status, 200); const item = { id: uuid(), jenis: 'hasil_belajar', dibuat: iso(T0), isi: { teks: 'Kiriman yang diulang sesudah reset.' } }; sync.kirim(a.uid, { items: [item] }, { now: T0 });
  await reset(a, 'raw', { kata: 'hapus raw' }); assert.equal(sync.tarik(a.uid, { kursor: k }, T0).error?.http, 410); sync.kirim(a.uid, { items: [item] }, { now: T0 + H }); assert.equal(n(a.db, 'raw'), 0); const c = cari(a.uid, { q: 'diulang' }); assert.ok(!JSON.stringify(c).includes('Kiriman yang diulang'));
});

test('pagar terakhir: akun lain tidak berubah selama semua reset di atas, dan akun yang dihapus pengurus tidak menyisakan salinan', async () => {
  assert.deepEqual(beda(awalTetangga, foto(tetangga.db)), []); assert.ok(fs.existsSync(tetangga.berkas)); const a = isi(akun()); await reset(a, 'raw', { kata: 'hapus raw' }); assert.ok(fs.existsSync(path.join(R.batalDir(), a.uid))); const { hapusAkun } = await import(S + 'hapus-akun.js'); const h = await hapusAkun(a.nomor, { now: T0, call: async () => ({ ok: true }) }); assert.equal(h.ok, true, JSON.stringify(h)); assert.equal(fs.existsSync(path.join(R.batalDir(), a.uid)), false);
  assert.equal(fs.statSync(R.batalDir()).mode & 0o777, 0o700); assert.ok(fs.existsSync(grafDir()));
});
