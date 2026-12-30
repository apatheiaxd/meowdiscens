// Raw, Polished, dan bahan soal: sesi kuis, hapus Raw yang merambat, laporan, serta riwayat jawaban per soal. Tanpa model; direktori sementara.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'asesmen-')); process.env.USERS_DIR = path.join(base, 'data', 'users'); process.env.APP_KERJA = '0';
const S = '../src/app/'; const sync = await import(S + 'sync.js'); const { semuaBagian } = await import(S + 'bagian.js'); const app = await import(S + 'kerja.js'); const visual = await import(S + 'visual.js');
test.after(() => { sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const T0 = Date.parse('2026-12-23T03:00:00Z'), M = 60_000; const iso = (t) => new Date(t).toISOString();
const kirim = (uid, jenis, isi, now = T0, o = {}) => { const id = crypto.randomUUID(); return { id, ...sync.kirim(uid, { items: [{ id, jenis, dibuat: iso(now), isi }] }, { now, ...o }).body.hasil[0] }; };
const soal = (uid, i, jejak, bidang = 'umum') => sync.addSoalCecilia(uid, { jenis: 'recall', pertanyaan: `Pertanyaan ${i}?`, tipe: 'kuis', bidang, pilihan: { A: 'a', B: 'b', C: 'c', D: 'd' }, kunci: 'A', jejak }, T0);
const sesi = (ids, pilih, t = T0) => ({ mulai: iso(t), selesai: iso(t + ids.length * 10_000), pengaturan: { baca_dtk: 0, jawab_dtk: 30, jeda_dtk: 0, mode: 'acak', jumlah: null }, jawaban: ids.map((soal_id, i) => ({ soal_id, tampil: iso(t + i * 10_000), pilihan_muncul: iso(t + i * 10_000), jawab_pada: iso(t + i * 10_000 + 2000), pilihan: pilih(i), status: 'dijawab' })) });
const kosong = async (p) => ({ ok: true, body: p === '/nilai' ? { status: 'ok', hasil: 'tepat', nilai: 100 } : { butir: [], catatan: [], ditolak: {} } });
const CATATAN = 'Mitokondria menghasilkan energi kimia untuk seluruh kegiatan sel hewan maupun tumbuhan hijau.';

test('sesi 30 soal menambah SATU Raw (ringkas, maks 20 soal keliru) dan 30 baris rincian; semua soal tercoret; bentuk lama tetap terisi', () => {
  const uid = 'u901'; const db = sync.userDb(uid); const ids = Array.from({ length: 30 }, (_, i) => soal(uid, i, ['x'])); const h = kirim(uid, 'sesi_kuis', sesi(ids, (i) => (i < 5 ? 'A' : 'B')), T0 + 10 * M);
  assert.equal(h.status, 'diterima'); assert.equal(h.ringkas.benar, 5); const raw = db.prepare('SELECT * FROM raw').all(); assert.equal(raw.length, 1); assert.equal(raw[0].jenis, 'jawaban_kuis'); assert.equal(raw[0].sesi_id, h.id);
  assert.match(raw[0].teks, /^Sesi kuis: 5 dari 30 benar\./); assert.match(raw[0].teks, /\n20\. /); assert.doesNotMatch(raw[0].teks, /\n21\. /); assert.match(raw[0].teks, /dan 5 soal lain/); assert.equal(db.prepare('SELECT COUNT(*) n FROM kuis_jawab').get().n, 30);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM soal WHERE status = 'dijawab' AND jawaban_id = ?").get(raw[0].id).n, 30); const e = sync.bacaRaw(uid, {}).body.entri[0]; assert.deepEqual([e.sumber.jenis, typeof e.sumber.soal_id, e.sumber.pertanyaan], ['kuis', 'string', 'Sesi kuis: 5 benar, 25 salah']);
  const dobel = [soal(uid, 'x', ['x'])]; kirim(uid, 'sesi_kuis', sesi([dobel[0], dobel[0]], () => 'A'), T0 + 20 * M); assert.equal(db.prepare('SELECT COUNT(*) n FROM raw').get().n, 2, 'soal yang sama dua kali dalam satu sesi tetap satu entri');
});

test('bahan soal adalah semua tulisan: hasil belajar, Polished, dan jawaban yang sudah diperiksa; jawaban diperiksa lebih dulu, baru dirapikan', async () => {
  const uid = 'u902'; const db = app.nodeDb(uid); const s = sync.addSoalCecilia(uid, { jenis: 'adiksimba', pertanyaan: 'Apa itu X?', kunci: 'y', jejak: ['x'], bidang: 'umum' }, T0); kirim(uid, 'jawaban_assessment', { soal_id: s, teks: CATATAN });
  assert.equal(semuaBagian(db).length, 0, 'belum diperiksa'); const lihat = []; const call = async (p, b) => { lihat.push([p, b]); return kosong(p); };
  await app.putaranUser(uid, { call, now: T0 + 60 * M }); assert.deepEqual(lihat.map(([p]) => p).slice(0, 2), ['/nilai', '/susun']); assert.equal(lihat[1][1].baru[0].teks, CATATAN, 'jawaban ikut disusun ke Polished'); assert.ok(lihat.some(([p, b]) => p === '/adiksimba' && b.teks === CATATAN && b.judul === 'Apa itu X?')); assert.ok(lihat.some(([p, b]) => p === '/butir' && b.kutipan[0].teks === CATATAN));
  kirim(uid, 'hasil_belajar', { teks: CATATAN + ' Sel tumbuhan juga memilikinya.' }); assert.equal(semuaBagian(db).length, 2);
});

test('#80: catatan berisi beberapa kata saja tidak pernah dipilih menjadi bahan soal; sisa yang ada hanya itu = tanpa panggilan', async () => {
  const uid = 'u903'; const db = app.nodeDb(uid); for (const t of ['12 dan 7', '3 dan 45', 'hijau', 'iya betul']) kirim(uid, 'hasil_belajar', { teks: t }); assert.equal(semuaBagian(db).length, 0); let n = 0;
  await app.putaranUser(uid, { call: async (p, b) => { if (b.tujuan === 'soal') n++; return kosong(p); }, now: T0 + 60 * M }); assert.equal(n, 0); kirim(uid, 'hasil_belajar', { teks: CATATAN }); assert.deepEqual(semuaBagian(db).map((k) => k.teks), [CATATAN]);
});

test('hapus Raw merambat: isi yang dihapus tidak menjadi bahan lewat jalur mana pun; catatan campuran disusun ulang dari sisanya; soalnya ditahan', async () => {
  const uid = 'u904'; const db = app.nodeDb(uid); const a = kirim(uid, 'hasil_belajar', { teks: 'Magnet memiliki kutub utara dan kutub selatan yang saling tarik menarik.' }).id, b = kirim(uid, 'hasil_belajar', { teks: CATATAN }).id, c = kirim(uid, 'hasil_belajar', { teks: 'Kompas memakai jarum magnet untuk menunjukkan arah mata angin.' }).id;
  const n = (id, teks, sumber, m = null) => db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah, diubah_manual) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, 'J', teks, JSON.stringify(sumber), T0, T0, m); n('pA', 'Magnet memiliki kutub utara dan kutub selatan yang saling tarik menarik.', [a]); n('pAB', `Magnet memiliki kutub utara dan selatan. ${CATATAN}`, [a, b]); n('pM', 'Catatanku sendiri tentang magnet dan kompas dengan jarum penunjuk arah.', [a, c], T0);
  const s1 = soal(uid, 1, ['pA']), s2 = soal(uid, 2, ['pAB']), s3 = soal(uid, 3, [a]); const h = kirim(uid, 'hapus_raw', { raw_id: a }, T0 + M); assert.equal(h.polished_terdampak, 3);
  const bahan = () => semuaBagian(db).map((k) => k.teks).join('\n'); assert.match(bahan(), /Mitokondria/); assert.doesNotMatch(bahan(), /kutub/); assert.doesNotMatch(bahan(), /Catatanku sendiri/, 'catatan pemilik yang memuatnya juga bukan bahan'); const st = (id) => db.prepare('SELECT status FROM soal WHERE id = ?').get(id).status; assert.deepEqual([st(s1), st(s2), st(s3)], ['ditahan', 'antre', 'ditahan']);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM polished_node WHERE id = 'pA'").get().n, 0); assert.ok(db.prepare("SELECT teks FROM polished_versi WHERE node_id = 'pA'").get(), 'tersimpan sebagai versi, tidak hilang'); assert.ok(visual.graf(uid, 'polished').body.simpul.some((x) => x.id === 'pAB'), 'tetap tampil sampai gantinya jadi');
  const kirimSusun = []; await app.susunUser(uid, { now: T0 + 20 * M, call: async (p, x) => { kirimSusun.push(...x.baru.map((y) => y.id)); return { ok: true, body: { catatan: x.baru.map((y) => ({ id: null, judul: 'Mitokondria', teks: y.teks, sumber: [y.id] })), ditolak: {} } }; } });
  assert.deepEqual(kirimSusun, [b], 'hanya sumber yang masih hidup dan belum tertutup catatan lain'); const sisa = db.prepare('SELECT id, teks FROM polished_node').all(); assert.ok(!sisa.some((x) => x.id === 'pAB')); assert.ok(sisa.some((x) => x.id === 'pM')); assert.equal(sisa.filter((x) => /kutub/.test(x.teks)).length, 0);
});

test('hasil uji di catatan Polished berupa hitungan; teks catatan, nilai, dan jumlah Raw tidak berubah saat dibaca', () => {
  const uid = 'u905'; const db = app.nodeDb(uid); const r = kirim(uid, 'hasil_belajar', { teks: CATATAN }).id; db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?)').run('pU', 'Mitokondria', CATATAN, JSON.stringify([r]), T0, T0);
  const ids = [soal(uid, 1, ['pU']), soal(uid, 2, ['pU']), soal(uid, 3, [r]), soal(uid, 4, [r, 'pU']), soal(uid, 5, ['lain'])]; kirim(uid, 'sesi_kuis', sesi(ids, (i) => (i === 1 ? 'B' : 'A')), T0 + 5 * M); const n = db.prepare('SELECT COUNT(*) n FROM raw').get().n;
  const x = visual.graf(uid, 'polished').body.simpul.find((s) => s.id === 'pU'); assert.deepEqual([x.uji.benar, x.uji.salah], [3, 1]); assert.equal(x.isi, CATATAN); assert.equal(db.prepare('SELECT COUNT(*) n FROM raw').get().n, n);
});

test('laporan soal: tersimpan bersama asalnya, sekali per soal, yang keluar ke konsol hanya alasannya; umpan balik umum tetap diteruskan', () => {
  const uid = 'u906'; const db = sync.userDb(uid); const s = soal(uid, 1, ['x']); sync.catatAsal(db, s, { tugas: 'kuis', versi: 'kuis@1', model: 'model-a' }, T0); const keluar = []; const o = { feedback: (x) => keluar.push(x) };
  kirim(uid, 'umpan_balik', { teks: 'Jawabannya ada dua', soal_id: s }, T0, o); kirim(uid, 'umpan_balik', { teks: 'Soal ini bermasalah.', soal_id: s }, T0 + M, o); const l = db.prepare('SELECT * FROM laporan').all(); assert.equal(l.length, 1); assert.deepEqual([l[0].jenis, l[0].hasil_id, l[0].alasan, l[0].prompt_versi, l[0].model, l[0].masalah], ['soal', s, 'Jawabannya ada dua', 'kuis@1', 'model-a', null]); assert.match(l[0].potret, /Pertanyaan 1/);
  assert.deepEqual(keluar.map((x) => x.teks), ['Hasil AI dilaporkan: soal. "Jawabannya ada dua"', 'Hasil AI dilaporkan: soal.']); assert.doesNotMatch(JSON.stringify(keluar), /Pertanyaan 1/); kirim(uid, 'umpan_balik', { teks: 'Aplikasinya bagus' }, T0, o); assert.equal(keluar.length, 3); const s2 = soal(uid, 2, ['x']); kirim(uid, 'umpan_balik', { teks: 'Soal ini bermasalah.', soal_id: s2 }, T0, o); assert.equal(db.prepare('SELECT alasan FROM laporan WHERE hasil_id = ?').get(s2).alasan, null, 'kalimat bawaan tombol bukan alasan');
});

test('hasil AI: satu entri per hasil, diperbarui bukan ditambah; pasangan Raw yang dipisah tidak pernah disusun bersama; catatan terlapor disusun ulang', async () => {
  const uid = 'u907'; const db = app.nodeDb(uid); const a = kirim(uid, 'hasil_belajar', { teks: CATATAN }).id, b = kirim(uid, 'hasil_belajar', { teks: 'Ribosom menyusun protein dari asam amino menurut pesan genetik.' }).id; db.prepare('INSERT INTO raw_pisah(a, b, dibuat) VALUES (?, ?, ?)').run(a, b, T0); const kelompok = [];
  const call = async (p, x) => { kelompok.push(x.baru.map((y) => y.id)); return { ok: true, body: { catatan: x.baru.map((y) => ({ id: null, judul: y.teks.split(' ')[0], teks: y.teks, sumber: [y.id] })), ditolak: {}, versi: 'susun@1', model: 'model-a' } }; };
  await app.susunUser(uid, { call, now: T0 + 10 * M }); await app.susunUser(uid, { call, now: T0 + 11 * M }); assert.deepEqual(kelompok, [[a], [b]]); assert.equal(db.prepare("SELECT COUNT(*) n FROM hasil WHERE jenis = 'polished'").get().n, 2); assert.equal(db.prepare('SELECT prompt_versi FROM hasil').get().prompt_versi, 'susun@1');
  const id = db.prepare('SELECT id FROM polished_node WHERE sumber LIKE ?').get(`%${a}%`).id; db.prepare('UPDATE polished_node SET ditahan = ? WHERE id = ?').run(T0, id); await app.susunUser(uid, { call, now: T0 + 12 * M }); assert.deepEqual(kelompok.at(-1), [a]); assert.equal(db.prepare('SELECT COUNT(*) n FROM polished_node WHERE id = ?').get(id).n, 0); assert.equal(db.prepare('SELECT COUNT(*) n FROM polished_node').get().n, 2);
  sync.catatHasil(db, { jenis: 'polished', ref: 'pX', judul: 'a', isi: 'a' }, T0); sync.catatHasil(db, { jenis: 'polished', ref: 'pX', judul: 'b', isi: 'b' }, T0 + M); assert.deepEqual(db.prepare("SELECT judul FROM hasil WHERE ref = 'pX'").all().map((x) => x.judul), ['b']);
});

test('riwayat jawaban: tiap soal bisa dibuka lagi dengan jawaban, hasil, poin, dan kritiknya; tersaring menurut hasil; kuis hanya benar atau salah; Hasil Belajar tidak dinilai', () => {
  const uid = 'u908'; const db = sync.userDb(uid); const HASIL = Object.keys(sync.HASIL_JAWAB); assert.deepEqual(HASIL, ['tepat', 'kurang_lengkap', 'bertentangan', 'tidak_menjawab', 'bukan_jawaban']); kirim(uid, 'isi_bidang', { nama: 'Biologi', teks: 'Ilmu tentang makhluk hidup.' });
  const tulis = HASIL.map((h, i) => { const s = sync.addSoalCecilia(uid, { jenis: 'adiksimba', pertanyaan: `Apa itu bagian ${'abcde'[i]}?`, kunci: '- kuncinya', jejak: ['x'], bidang: ['biologi'] }, T0); kirim(uid, 'jawaban_assessment', { soal_id: s, teks: `Jawaban ${i}.` }, T0 + i * M); db.prepare("INSERT INTO nilai(soal_id, nilai, catatan, status, dibuat, hasil, kritik, rinci) VALUES (?, ?, 'c', 'ok', 1, ?, ?, ?)").run(s, 10 * i, h, JSON.stringify({ kurang: 'Belum menyebut a.', sebab: null, cara: 'Tambahkan a.' }), JSON.stringify([{ poin: 'kuncinya', putusan: 'tidak', kutipan: null }])); return s; });
  const tunggu = sync.addSoalCecilia(uid, { jenis: 'adiksimba', pertanyaan: 'Apa itu bagian f?', kunci: '- x', jejak: ['x'], bidang: 'umum' }, T0); kirim(uid, 'jawaban_assessment', { soal_id: tunggu, teks: 'Baru dikirim.' }, T0 + 9 * M); kirim(uid, 'sesi_kuis', sesi([soal(uid, 1, ['x'], 'biologi'), soal(uid, 2, ['x'])], (i) => (i ? 'B' : 'A'), T0 + 20 * M), T0 + 21 * M);
  const semua = []; let kursor = ''; for (;;) { const r = sync.jawabanSoal(uid, { kursor, batas: 3 }).body; semua.push(...r.butir); if (!r.ada_lagi) break; kursor = r.kursor; } assert.equal(semua.length, 8); assert.equal(new Set(semua.map((x) => x.id)).size, 8); assert.deepEqual(semua.map((x) => x.hasil).slice(2), ['menunggu', ...[...HASIL].reverse()]);
  const x = sync.jawabanSoal(uid, { hasil: 'kurang_lengkap' }).body.butir; assert.equal(x.length, 1); assert.deepEqual([x[0].soal_id, x[0].cara, x[0].jenis, x[0].bidang, x[0].pertanyaan, x[0].jawaban, x[0].kritik.cara, x[0].poin[0].putusan], [tulis[1], 'menulis', 'adiksimba', 'Biologi', 'Apa itu bagian b?', 'Jawaban 1.', 'Tambahkan a.', 'tidak']);
  const k = sync.jawabanSoal(uid, { hasil: 'salah' }).body.butir; assert.deepEqual([k.length, k[0].jenis, k[0].dipilih, k[0].kunci, k[0].bidang, Object.keys(k[0].pilihan).length], [1, 'kuis', 'B', 'A', null, 4]); assert.equal(sync.jawabanSoal(uid, { hasil: 'x' }).error.http, 422); assert.equal(sync.jawabanSoal(uid, { kursor: '!!' }).error.http, 400);
  kirim(uid, 'hasil_belajar', { teks: CATATAN }, T0 + 30 * M); const p = sync.penilaian(uid).body; assert.deepEqual(p.hasil, { ...Object.fromEntries(HASIL.map((h) => [h, 1])), benar: 1, salah: 1, menunggu: 1 }); assert.deepEqual([p.per_topik, p.entri.at(-1).skor], [[], null]); const b = p.per_bidang.find((y) => y.bidang === 'Biologi'); assert.deepEqual([b.jawaban, b.hasil.tepat, b.hasil.benar], [5, 1, 1]);
  const r = sync.bacaRaw(uid, {}).body.entri.find((e) => e.sumber.soal_id === tulis[0]); assert.deepEqual([r.nilai.hasil, r.nilai.kritik.kurang], ['tepat', 'Belum menyebut a.']);
});
