// Sapuan Adiksimba: urutan antrean, pengecekan ulang seminggu, catatan panjang, paket yang belum dibaca, dan jatah AI-nya sendiri. AI tiruan; semua isi buatan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sapuan-')); Object.assign(process.env, { USERS_DIR: path.join(base, 'data', 'users'), APP_KERJA: '0', CECILIA_SOCKET: path.join(base, 'tidak-ada.sock') });
const S = '../src/app/'; const sync = await import(S + 'sync.js'); const app = await import(S + 'kerja.js'); const Z = await import(S + 'sapuan.js'); const Y = await import(S + 'bagian.js'); const A = await import(S + 'ai/adiksimba.js'); const tugas = await import(S + 'ai/tugas.js'); const { berkasPaket } = await import(S + 'paket.js');
test.after(() => { sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const T0 = Date.parse('2026-12-21T03:00:00Z'), M = 60_000, H = 3600_000, HARI = 86400_000; let seq = 0;
const raw = (uid, teks, now) => { const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`; sync.kirim(uid, { items: [{ id, jenis: 'hasil_belajar', dibuat: new Date(now).toISOString(), isi: { teks } }] }, { now }); return id; };
/** Bidang dari AI tiruan sudah dijelaskan pemakainya, jadi langsung dipakai sebagai label. */
const jelaskan = (uid, ...nama) => { app.nodeDb(uid); for (const n of nama) assert.equal(sync.kirim(uid, { items: [{ id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, jenis: 'isi_bidang', dibuat: new Date(T0).toISOString(), isi: { nama: n, teks: `Penjelasan ${n}.` } }] }, { now: T0 }).body.hasil[0].status, 'diterima'); };
const pol = (uid, id, teks, now) => app.nodeDb(uid).prepare("INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah) VALUES (?, ?, ?, '[]', ?, ?)").run(id, id, teks, now, now);
const NAMA = ['mitokondria', 'ribosom', 'kloroplas', 'membran sel', 'inti sel', 'vakuola', 'lisosom', 'sitoplasma', 'kromosom', 'badan golgi', 'dinding sel', 'sentriol']; const kalimat = (n) => `Bagian yang bernama ${NAMA[n]} disebut berkali-kali saat praktikum tanpa dijelaskan lebih lanjut.`;
/** AI tiruan: satu pertanyaan "Apa" untuk tiap nama yang disebut bagian itu. */
const buat = (o = {}) => { const urut = []; const call = async (rute, b) => { assert.equal(rute, '/adiksimba'); urut.push(b); if (o.gagal?.(b)) return o.gagal(b); const n = NAMA.filter((x) => b.teks.includes(x)); return { ok: true, body: { hal: n.map((nama) => ({ nama, uji: { apa: 'belum', siapa: 'tidak_cocok' } })), butir: n.map((x) => ({ kata: 'apa', teks: `Apa itu ${x}?`, istilah: x, bukti: x, bidang: ['Biologi'] })), ditolak: {}, versi: 'adiksimba@1', model: 'm' } }; }; return { urut, call }; };
const sapu = (uid, call, now, log) => Z.sapuUser(uid, { call, now, log, luput: (x) => x.semua !== false }); const db = (uid) => Z.sapuDb(uid);

test('urutan: Raw terbaru, Raw lama, Polished; Raw yang masuk belakangan menyalip antrean ulang; yang tidak berubah baru dicek lagi sesudah tujuh hari, paling lama dulu', async () => {
  const u = 'u901'; jelaskan(u, 'biologi'); const lama = raw(u, kalimat(0), T0); const baru = raw(u, kalimat(1), T0 + H); pol(u, 'p1', kalimat(2), T0 + 2 * H); pol(u, 'p2', kalimat(3), T0 + H); const { urut, call } = buat(); const ref = () => db(u).prepare('SELECT ref FROM adiksimba_cek ORDER BY rowid').all().map((x) => x.ref);
  let r = await sapu(u, call, T0 + 3 * H); assert.deepEqual([r.bagian, ref()], [3, [baru, lama, 'p1']]); assert.equal(r.terkirim, 0); r = await sapu(u, call, T0 + 3 * H + 10 * M); assert.deepEqual([r.bagian, r.terkirim], [1, 4]); assert.equal((await sapu(u, call, T0 + 6 * HARI)).bagian, 0, 'belum seminggu');
  const n = urut.length; const segar = raw(u, kalimat(4), T0 + 8 * HARI); r = await sapu(u, call, T0 + 8 * HARI + M); assert.equal(r.bagian, 3); assert.match(urut[n].teks, /inti sel/, 'Raw terbaru di depan antrean ulang'); assert.match(urut[n + 1].teks, /ribosom/); assert.ok(segar);
  db(u).prepare("UPDATE polished_node SET teks = ? WHERE id = 'p1'").run(kalimat(5)); r = await sapu(u, call, T0 + 8 * HARI + 11 * M); assert.match(urut[n + 3].teks, /vakuola/, 'isi yang berubah dianggap baru'); assert.equal(db(u).prepare("SELECT ke FROM adiksimba_cek WHERE ref = 'p1'").get().ke, 1);
});

test('catatan panjang dicek sampai bagian akhirnya; menghapus catatan membuang usulannya yang belum terkirim', async () => {
  const u = 'u902'; jelaskan(u, 'biologi'); const isi = Array.from({ length: 60 }, (_, i) => `Kalimat biasa nomor ${i} menjelaskan suasana ruang praktikum dengan panjang yang cukup.`).join(' '); const id = raw(u, `${kalimat(6)} ${isi} ${kalimat(7)}`, T0); assert.ok(isi.length > 4500); const { urut, call } = buat();
  await sapu(u, call, T0 + H); assert.ok(urut.length >= 2 && urut.every((b) => b.teks.length <= 2900)); assert.match(urut.at(-1).teks, /sitoplasma/); assert.deepEqual(db(u).prepare('SELECT tanya FROM adiksimba_usul ORDER BY no').all().map((x) => x.tanya), ['Apa itu lisosom?', 'Apa itu sitoplasma?']);
  const u2 = 'u903'; jelaskan(u2, 'biologi'); const ids = Array.from({ length: 4 }, (_, i) => raw(u2, kalimat(i), T0 + i)); await sapu(u2, buat().call, T0 + H); assert.equal(db(u2).prepare('SELECT COUNT(*) n FROM adiksimba_usul').get().n, 3); db(u2).prepare('UPDATE raw SET dihapus = 1 WHERE id = ?').run(ids[3]); const k = Z.keadaanSapuan(u2, T0 + H); assert.deepEqual([k.usul, k.baru.bagian, k.segar.bagian], [2, 1, 2]); assert.ok(k.segar.kata > 10 && k.baru.kata > 5); assert.ok(id);
});

test('paket yang belum dibaca menahan pengiriman, bukan pengecekan; hasilnya ikut paket berikutnya; isi paket hanya pertanyaan dan bidang', async () => {
  const u = 'u904'; jelaskan(u, 'biologi'); raw(u, kalimat(0), T0); const { urut, call } = buat(); assert.equal((await sapu(u, call, T0 + H)).terkirim, 1); raw(u, kalimat(1), T0 + 2 * H); raw(u, kalimat(8), T0 + 2 * H); let r = await sapu(u, call, T0 + 3 * H); assert.deepEqual([r.bagian, r.usul, r.terkirim], [2, 2, 0]); assert.equal(urut.length, 3);
  const box = db(u).prepare("SELECT id, isi, paket FROM inbox WHERE paket IS NOT NULL").all(); assert.equal(box.length, 1); assert.equal(fs.readFileSync(berkasPaket(u, JSON.parse(box[0].paket).id).file, 'utf8'), '1. pelajari Apa itu mitokondria? (deskripsi: ; bidang: biologi)\n');
  db(u).prepare('UPDATE inbox SET dibaca = 1').run(); r = await sapu(u, call, T0 + 4 * H); assert.deepEqual([r.bagian, r.terkirim], [0, 2]); assert.equal(db(u).prepare('SELECT COUNT(*) n FROM adiksimba_usul WHERE dikirim IS NULL').get().n, 0);
  raw(u, `${kalimat(0)} Diulang lagi hari ini.`, T0 + 5 * H); r = await sapu(u, call, T0 + 6 * H); assert.deepEqual([r.bagian, r.usul], [1, 0], 'pertanyaan yang sudah pernah dikirim tidak diulang');
});

test('gangguan yang mengenai semua menghentikan giliran; salah isi hanya menahan bagian itu; pengecekan ulang dibatasi per hari', async () => {
  const u = 'u905'; jelaskan(u, 'biologi'); for (let i = 0; i < 3; i++) raw(u, kalimat(i), T0 + i); let r = await sapu(u, buat({ gagal: () => ({ ok: false, tunda: true, kode: 'pemutus', semua: true }) }).call, T0 + H); assert.deepEqual([r.bagian, r.henti.kode], [0, 'pemutus']); r = await sapu(u, buat({ gagal: (b) => (/ribosom/.test(b.teks) ? { ok: false, tunda: false, kode: 'bentuk', semua: false } : null) }).call, T0 + H); assert.deepEqual([r.bagian, r.henti], [2, null]);
  const u2 = 'u906'; jelaskan(u2, 'biologi'); for (let i = 0; i < 40; i++) raw(u2, `${kalimat(i % 12)} Catatan ke ${'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP'[i]}${i}.`, T0 + i); const c = buat(); let now = T0 + H; for (let i = 0; i < 14; i++) { await sapu(u2, c.call, now); now += 10 * M; } assert.equal(c.urut.length, 40); now = T0 + 9 * HARI; for (let i = 0; i < 10; i++) { await sapu(u2, c.call, now); now += 10 * M; } assert.equal(c.urut.length, 40 + Z.SAPUAN.ulangPerHari);
});

test('jatah Adiksimba terpisah dari soal dan penilaian; keenam pertanyaan punya yang dicari, hasil, dan syarat melewati', () => {
  for (const t of ['adiksimba', 'periksa-adiksimba']) assert.equal(tugas.TUGAS[t].jatah, 'perAdiksimba'); for (const t of ['kuis', 'esai', 'nilai']) assert.notEqual(tugas.TUGAS[t].jatah, 'perAdiksimba'); assert.ok(tugas.BATAS.perAdiksimba > 0); assert.deepEqual(A.KATA6, ['apa', 'dimana', 'kapan', 'siapa', 'mengapa', 'bagaimana']);
  for (const k of A.KATA6) for (const x of ['kata', 'cari', 'hasil', 'lewati']) assert.ok(A.ADIKSIMBA[k][x].length > 2, `${k}.${x}`); assert.equal(A.rapikanTanya('dimana letak vakuola'), 'Di mana letak vakuola?'); assert.equal(A.rapikanTanya('Apa yang dimaksud dengan vakuola?'), 'Apa itu vakuola?'); assert.deepEqual(['Apa itu sel?', 'Di mana sel berada?', 'Kenapa sel membelah?', 'Sel', 'Apa dan mengapa sel?'].map(A.jenisTanya), ['apa', 'dimana', 'mengapa', null, null]);
});

test('muat ulang penuh: perangkat yang datanya sudah paling baru pun disuruh mengulang, dan tarikan penuhnya tidak memuat yang sudah dihapus', () => {
  const u = 'u907'; const d = app.nodeDb(u); const T = T0 + H; sync.kirim(u, { items: ['a', 'b'].map((x, i) => ({ id: `11111111-0000-4000-8000-00000000000${i}`, jenis: 'tambah_topik', dibuat: new Date(T).toISOString(), isi: { judul: `Topik ${x}`, bidang: ['Umum'] } })) }, { now: T });
  const habis = (kursor = '') => { const out = []; for (;;) { const r = sync.tarik(u, { kursor }, T); if (r.error) return { http: r.error.http }; out.push(...r.body.peristiwa); kursor = r.body.kursor; if (!r.body.ada_lagi) return { kursor, topik: out.filter((e) => e.jenis === 'topik').length }; } };
  const ujung = habis(); assert.equal(ujung.topik, 2); assert.equal(habis(ujung.kursor).topik, 0); d.prepare('DELETE FROM topik').run(); assert.equal(habis(ujung.kursor).topik, 0, 'menghapus baris saja tidak sampai ke perangkat');
  sync.muatUlangPenuh(u, T); assert.equal(habis(ujung.kursor).http, 410); const baru = habis(); assert.equal(baru.topik, 0); assert.equal(habis(baru.kursor).http, undefined, 'tidak berputar tanpa akhir'); sync.kirim(u, { items: [{ id: '11111111-0000-4000-8000-000000000009', jenis: 'tambah_topik', dibuat: new Date(T).toISOString(), isi: { judul: 'Topik c', bidang: ['Umum'] } }] }, { now: T }); assert.equal(habis(baru.kursor).topik, 1);
});

test('hapus pesan Inbox: hilang di server dan perangkat lain, boleh diulang, dan paket yang dihapus melepas paket berikutnya tanpa menawarkan pertanyaan yang sama', async () => {
  const u = 'u908'; jelaskan(u, 'biologi'); raw(u, kalimat(0), T0); const { call } = buat(); assert.equal((await sapu(u, call, T0 + H)).terkirim, 1); raw(u, kalimat(1), T0 + 2 * H); assert.equal((await sapu(u, call, T0 + 3 * H)).terkirim, 0, 'paket pertama belum dibaca');
  const id = db(u).prepare('SELECT id FROM inbox').get().id; const { kursor } = sync.tarik(u, { batas: 500 }, T0).body; const hapus = (n) => sync.kirim(u, { items: [{ id: `22222222-0000-4000-8000-00000000000${n}`, jenis: 'hapus_inbox', dibuat: new Date(T0).toISOString(), isi: { inbox_id: id } }] }, { now: T0 + 4 * H }).body.hasil[0].status;
  assert.deepEqual([hapus(1), hapus(2)], ['diterima', 'diterima']); assert.equal(db(u).prepare('SELECT COUNT(*) n FROM inbox').get().n, 0); assert.deepEqual(sync.tarik(u, { kursor }, T0).body.peristiwa.filter((e) => e.jenis === 'inbox_hapus').map((e) => e.data), [{ id }]);
  assert.equal((await sapu(u, call, T0 + 5 * H)).terkirim, 1); assert.match(db(u).prepare('SELECT isi FROM inbox').get().isi, /^• Apa itu ribosom\?\n/);
});

test('bidang: tiap butir punya bidang; ejaan disamakan dengan yang sudah dipakai; bidang yang difokuskan mengisi paket lebih dulu, hanya saat Focus Mode menyala', async () => {
  const { bakukan, pengenalFokus } = await import(S + 'bidang.js'); assert.deepEqual(bakukan(['statistik', 'Statistika', ' Teknologi  Pangan '], ['Statistika']), ['Statistika', 'teknologi pangan']); assert.deepEqual([bakukan([], []), bakukan(undefined, ['fisika'])], [['umum'], ['umum']]);
  const u = 'u909'; const d = app.nodeDb(u); jelaskan(u, 'biologi sel', 'Genetik'); const lihat = []; const call = async (rute, b) => { lihat.push(b.bidang?.map((x) => x.nama)); const n = NAMA.filter((x) => b.teks.includes(x)); return { ok: true, body: { hal: [], butir: n.map((nama) => ({ teks: `Apa itu ${nama}?`, istilah: nama, kata: 'apa', bidang: [nama === 'ribosom' ? 'Genetik' : nama === 'vakuola' ? 'genetika' : 'biologi sel'] })), ditolak: {}, versi: 1, model: 'm' } }; };
  const atur = (nyala) => { for (const [k, v] of [['mode_fokus', nyala], ['fokus_bidang', ['Genetik']]]) d.prepare('INSERT INTO pengaturan(k, v, dibuat) VALUES (?, ?, 1) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, JSON.stringify(v)); };
  atur(false); assert.equal(pengenalFokus(d)(['genetik']), false); atur(true); assert.equal(pengenalFokus(d)(['GENETIK']), true); assert.equal(pengenalFokus(d)([]), false);
  raw(u, kalimat(1), T0); raw(u, kalimat(5), T0 + M); raw(u, kalimat(0), T0 + 2 * M); assert.equal((await sapu(u, call, T0 + H)).terkirim, 3); assert.deepEqual(lihat.at(-1), ['Genetik', 'biologi sel'], 'nama yang menunggu dikirim ikut ditunjukkan');
  assert.deepEqual(db(u).prepare('SELECT DISTINCT bidang FROM adiksimba_usul ORDER BY no').all().map((x) => x.bidang), ['["biologi sel"]', '["Genetik"]']); assert.deepEqual(db(u).prepare('SELECT isi FROM inbox').get().isi.split('\n').slice(0, 3), ['• Apa itu vakuola?', '• Apa itu ribosom?', '• Apa itu mitokondria?']);
});

test('nama bidang tanpa deskripsi ditanyakan lebih dulu, paling banyak lima per paket, sekali saja; sesudah dijawab ikut di paket berikutnya', async () => {
  const u = 'u910'; const d = app.nodeDb(u); const BID = ['Biologi', 'Kimia', 'Fisika', 'Ekonomi', 'Hukum', 'Sejarah', 'Seni']; let n = 0; const call = async (rute, b) => { const x = NAMA.filter((y) => b.teks.includes(y)); return { ok: true, body: { hal: [], butir: x.map((nama) => ({ teks: `Apa itu ${nama}?`, istilah: nama, kata: 'apa', bidang: [BID[n++ % 7]] })), ditolak: {}, versi: 1, model: 'm' } }; };
  raw(u, NAMA.slice(0, 7).map((x) => `Ada ${x} yang disebut sekali.`).join(' '), T0); await sapu(u, call, T0 + H); const isi = () => { const p = d.prepare('SELECT paket FROM inbox ORDER BY rowid DESC').all().map((x) => fs.readFileSync(berkasPaket(u, JSON.parse(x.paket).id).file, 'utf8')); return p.join('---'); };
  const baris = isi().split('\n').filter(Boolean); assert.deepEqual(baris.slice(0, 5).map((x) => x.match(/pelajari (.*\?)/)[1]), ['Apa itu Biologi?', 'Apa itu Kimia?', 'Apa itu Fisika?', 'Apa itu Ekonomi?', 'Apa itu Hukum?'].map((x) => (baris[0].includes('biologi') ? x.toLowerCase().replace('apa', 'Apa') : x))); assert.equal(baris.length, 12); assert.ok(baris.every((x) => /bidang: \)$/.test(x)), 'tidak ada nama bidang di paket');
  sync.kirim(u, { items: [{ id: '33333333-0000-4000-8000-000000000001', jenis: 'isi_bidang', dibuat: new Date(T0 + 2 * H).toISOString(), isi: { nama: 'biologi', teks: 'Ilmu tentang makhluk hidup.' } }] }, { now: T0 + 2 * H }); d.prepare('UPDATE inbox SET dibaca = 1').run(); n = 0;
  sync.kirim(u, { items: [5, 6].map((i) => ({ id: `33333333-0000-4000-8000-00000000001${i}`, jenis: 'tambah_topik', dibuat: new Date(T0 + 2 * H).toISOString(), isi: { judul: `Apa itu ${NAMA[i]}?`, bidang: [] } })) }, { now: T0 + 2 * H }); raw(u, kalimat(8), T0 + 3 * H); await sapu(u, call, T0 + 4 * H);
  const semua = isi(); assert.match(semua, /Apa itu kromosom\? \(deskripsi: ; bidang: biologi\)/); assert.equal(semua.split(/Apa itu biologi\?/i).length, 2, 'ditanyakan sekali'); assert.match(semua, /Apa itu sejarah\?/i, 'sisanya menyusul di paket berikutnya');
});

test('pertanyaan yang sudah terjawab di catatan menjadi soal Adiksimba; yang sudah pernah menjadi soal tidak dibuat lagi; semua catatan disapu ulang sekali sesudah versi sapuan naik', async () => {
  const u = 'u911'; const d = app.nodeDb(u); sync.kirim(u, { items: [{ id: '33333333-0000-4000-8000-000000000009', jenis: 'isi_bidang', dibuat: new Date(T0).toISOString(), isi: { nama: 'Biologi', teks: 'Ilmu tentang makhluk hidup.' } }] }, { now: T0 }); const teks = 'Ribosom adalah tempat sel menyusun protein dari asam amino.'; const id = raw(u, teks, T0); const lihat = [];
  const call = async (rute, b) => { lihat.push(b); return { ok: true, body: { hal: [{ nama: 'ribosom', bidang: ['biologi'], uji: { apa: 'terjawab' } }], butir: [], terjawab: [{ kata: 'apa', teks: 'Apa itu ribosom?', istilah: 'ribosom', bidang: ['biologi'], kutipan: teks, poin: ['tempat sel menyusun protein'] }], ditolak: {}, versi: 'adiksimba@2', model: 'm' } }; };
  assert.equal((await sapu(u, call, T0 + H)).soal, 1); const s = d.prepare("SELECT s.*, j.kunci, j.sumber FROM soal s JOIN jejak j ON j.item_id = s.id").all(); assert.equal(s.length, 1); assert.deepEqual([s[0].jenis_assessment, s[0].tipe, s[0].pertanyaan, s[0].bidang, s[0].kunci, s[0].sumber], ['adiksimba', 'essay', 'Apa itu ribosom?', 'biologi', '- tempat sel menyusun protein', JSON.stringify([id])]);
  db(u).prepare('UPDATE adiksimba_cek SET versi = 1').run(); const r = await sapu(u, call, T0 + 2 * H); assert.deepEqual([r.bagian, r.soal], [1, 0]); assert.deepEqual(lihat[1].soal, ['Apa itu ribosom?']); assert.equal((await sapu(u, call, T0 + 3 * H)).bagian, 0);
});

test('jawaban soal baru menjadi bahan sesudah diperiksa dan tidak keliru', () => {
  const u = 'u912'; const d = app.nodeDb(u); const { semuaBagian } = Y; const jawab = (i, hasil) => { const s = sync.addSoalCecilia(u, { jenis: 'adiksimba', pertanyaan: `Apa itu ${NAMA[i]}?`, kunci: '- x', jejak: ['x'], bidang: 'umum' }, T0); const id = `44444444-0000-4000-8000-00000000000${i}`; sync.kirim(u, { items: [{ id, jenis: 'jawaban_assessment', dibuat: new Date(T0).toISOString(), isi: { soal_id: s, teks: kalimat(i) } }] }, { now: T0 }); if (hasil) d.prepare("INSERT INTO nilai(soal_id, nilai, status, dibuat, hasil) VALUES (?, 1, 'ok', 1, ?)").run(s, hasil); return id; };
  const id = [jawab(0, 'tepat'), jawab(1, 'kurang_lengkap'), jawab(2, 'bertentangan'), jawab(3, 'tidak_menjawab'), jawab(4, null)]; assert.deepEqual(semuaBagian(d).map((b) => b.ref).sort(), [id[0], id[1]]); assert.equal(semuaBagian(d).find((b) => b.ref === id[0]).judul, 'Apa itu mitokondria?');
  d.prepare("UPDATE raw SET tanya = (SELECT pertanyaan FROM soal WHERE id = raw.soal_id)").run(); d.prepare('DELETE FROM soal').run(); assert.deepEqual([semuaBagian(d).length, semuaBagian(d).every((b) => /^Apa itu/.test(b.judul))], [5, true], 'soalnya sudah dibersihkan: tulisannya tetap bahan, dengan pertanyaan aslinya');
});
