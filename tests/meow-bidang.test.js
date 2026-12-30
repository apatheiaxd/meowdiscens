// #140: mengelola bidang di Meowdiscens (ganti nama, gabung, hapus, pulihkan). Folder sementara, data karangan.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bid-')); const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_STATE_DIR: p('state'), APP_LOG_DIR: p('log'), APP_KERJA: '0' });
const O = '../src/app/'; const sync = await import(O + 'sync.js'); const B = await import(O + 'bidang.js'); const { cari, pastikanIndeks } = await import(O + 'cari.js');
test.after(() => { sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
let jam = Date.parse('2026-12-25T03:00:00Z'); const uuid = () => crypto.randomUUID();
const kirim = (u, jenis, isi) => { jam += 1000; return sync.kirim(u, { items: [{ id: uuid(), jenis, dibuat: new Date(jam).toISOString(), isi }] }, { now: jam }).body.hasil[0]; };
const topik = (u, judul, bidang) => kirim(u, 'tambah_topik', { judul, bidang }).topik_id;
/** Bidang baru ada sesudah pemakai menulis deskripsinya. */
const arti = (u, ...nama) => { for (const n of nama) assert.equal(kirim(u, 'isi_bidang', { nama: n, teks: `Penjelasanku tentang ${n}.` }).status, 'diterima'); };
const bd = (u, id) => JSON.parse(sync.userDb(u).prepare('SELECT bidang FROM topik WHERE id = ?').get(id).bidang);
const atur = (u) => { let k = null, a = null; for (let i = 0; i < 50; i++) { const r = sync.tarik(u, k ? { kursor: k } : {}, jam).body; for (const e of r.peristiwa ?? r.items ?? []) if (e.jenis === 'pengaturan') a = e.data; k = r.kursor; if (!r.lagi && !r.ada_lagi) break; } return a; };
const peristiwa = (u, jenis) => sync.userDb(u).prepare('SELECT data FROM peristiwa WHERE jenis = ? ORDER BY seq').all(jenis).map((x) => JSON.parse(x.data));

test('ganti nama berlaku di topik, soal, dan fokus; urutan bidang tetap; huruf besar kecil dianggap sama', () => {
  const u = 'u940'; arti(u, 'Statistk', 'Ekonomi', 'Biologi'); const a = topik(u, 'Regresi', ['Statistk', 'Ekonomi']); const b = topik(u, 'Median', ['statistk']); const c = topik(u, 'Osmosis', ['Biologi']);
  const s = sync.addSoalCecilia(u, { jenis: 'recall', pertanyaan: 'Apa itu median?', kunci: 'nilai tengah', jejak: [], bidang: 'statistk' }, jam); kirim(u, 'ubah_pengaturan', { fokus_bidang: ['Statistk', 'Biologi'] });
  const r = kirim(u, 'ubah_bidang', { dari: 'statistk', jadi: 'Statistik' }); assert.deepEqual([r.status, r.jumlah], ['diterima', 2]);
  assert.deepEqual([bd(u, a), bd(u, b), bd(u, c)], [['Statistik', 'Ekonomi'], ['Statistik'], ['Biologi']]);
  assert.equal(sync.userDb(u).prepare('SELECT bidang FROM soal WHERE id = ?').get(s?.id ?? s)?.bidang, 'statistik'); assert.deepEqual(atur(u).fokus_bidang, ['Statistik', 'Biologi']);
  assert.deepEqual(peristiwa(u, 'topik').slice(-2).map((t) => t.bidang[0]), ['Statistik', 'Statistik']); assert.equal(peristiwa(u, 'soal').at(-1).bidang, 'statistik');
  assert.equal(kirim(u, 'ubah_bidang', { dari: 'statistk', jadi: 'Lain' }).kode, 'bidang_tidak_ditemukan'); for (const isi of [{ dari: 'Biologi' }, { dari: 'Biologi', jadi: '  ' }, { dari: 'Biologi', jadi: 'x'.repeat(61) }, { jadi: 'a' }]) assert.equal(kirim(u, 'ubah_bidang', isi).status, 'ditolak');
  // Nama lama yang datang lagi dari paket baru langsung memakai nama barunya.
  assert.deepEqual(bd(u, topik(u, 'Varians', ['STATISTK'])), ['Statistik']); assert.deepEqual(bd(u, sync.addTopikCecilia(u, { judul: 'Kovarians', jejak: [], bidang: ['statistk'] }, jam)), ['Statistik']);
  assert.equal(kirim(u, 'ubah_bidang', { dari: 'Statistik', jadi: 'STATISTIK' }).jumlah, 4); assert.deepEqual(bd(u, a), ['STATISTIK', 'Ekonomi']); assert.deepEqual(bd(u, topik(u, 'Modus', ['statistk'])), ['STATISTIK'], 'dua kali ganti tetap tersambung');
});

test('mengganti ke nama yang sudah ada menggabungkan, tanpa bidang kembar di satu topik; bolak-balik tidak berputar', () => {
  const u = 'u941'; arti(u, 'Bio', 'Biologi', 'Kimia'); const a = topik(u, 'A', ['Bio', 'Biologi']); const b = topik(u, 'B', ['Kimia', 'Bio']); kirim(u, 'ubah_pengaturan', { fokus_bidang: ['Bio', 'Biologi'] });
  assert.equal(kirim(u, 'ubah_bidang', { dari: 'Bio', jadi: 'Biologi' }).jumlah, 2); assert.deepEqual([bd(u, a), bd(u, b)], [['Biologi'], ['Kimia', 'Biologi']]); assert.deepEqual(atur(u).fokus_bidang, ['Biologi']);
  kirim(u, 'ubah_bidang', { dari: 'Biologi', jadi: 'Bio' }); assert.deepEqual(bd(u, topik(u, 'C', ['Bio'])), ['Bio']); assert.deepEqual(bd(u, topik(u, 'D', ['Biologi'])), ['Bio']);
});

test('hapus: topik dan soalnya tetap ada, bidangnya tidak muncul lagi dari paket atau AI; Pulihkan mengembalikan ke tempat semula', () => {
  const u = 'u942'; arti(u, 'materi', 'Ekonomi', 'Sosial', 'Hukum'); const a = topik(u, 'A', ['materi', 'Ekonomi']); const b = topik(u, 'B', ['Ekonomi', 'Materi', 'Sosial']); const s = sync.addSoalCecilia(u, { jenis: 'recall', pertanyaan: 'Apa itu inflasi?', kunci: 'k', jejak: [], bidang: 'materi' }, jam); const sid = s?.id ?? s;
  kirim(u, 'ubah_pengaturan', { fokus_bidang: ['materi'] }); assert.equal(atur(u).bidang_dihapus, undefined, 'bentuk lama tetap selama belum ada yang dihapus');
  const r = kirim(u, 'hapus_bidang', { nama: 'materi' }); assert.deepEqual([r.status, r.jumlah], ['diterima', 2]); assert.deepEqual([bd(u, a), bd(u, b)], [['Ekonomi'], ['Ekonomi', 'Sosial']]);
  assert.deepEqual(sync.userDb(u).prepare('SELECT COUNT(*) AS n FROM topik').get().n, 2); assert.equal(sync.userDb(u).prepare('SELECT bidang FROM soal WHERE id = ?').get(sid).bidang, 'umum');
  assert.deepEqual([atur(u).fokus_bidang, atur(u).bidang_dihapus.map((x) => [x.nama, x.topik])], [[], [['materi', 2]]]); assert.equal(kirim(u, 'hapus_bidang', { nama: 'materi' }).kode, 'bidang_tidak_ditemukan');
  assert.deepEqual(bd(u, topik(u, 'C', ['Materi', 'Hukum'])), ['Hukum']); const s2 = sync.addSoalCecilia(u, { jenis: 'recall', pertanyaan: 'Apa itu deflasi?', kunci: 'k', jejak: [], bidang: 'materi' }, jam); assert.equal(sync.userDb(u).prepare('SELECT bidang FROM soal WHERE id = ?').get(s2?.id ?? s2).bidang, 'umum');
  assert.equal(kirim(u, 'pulihkan_bidang', { nama: 'MATERI' }).jumlah, 2); assert.deepEqual([bd(u, a), bd(u, b)], [['materi', 'Ekonomi'], ['Ekonomi', 'materi', 'Sosial']]); assert.equal(sync.userDb(u).prepare('SELECT bidang FROM soal WHERE id = ?').get(sid).bidang, 'materi');
  assert.deepEqual([atur(u).fokus_bidang, atur(u).bidang_dihapus], [['materi'], undefined]); assert.deepEqual(bd(u, topik(u, 'D', ['materi'])), ['materi']); assert.equal(kirim(u, 'pulihkan_bidang', { nama: 'materi' }).kode, 'bidang_tidak_ditemukan');
});

test('ribuan topik sekaligus: cepat, pencarian ikut berubah, dan pemicunya tetap bekerja sesudahnya', () => {
  const u = 'u943'; arti(u, 'Botani'); const db = sync.userDb(u); pastikanIndeks(db); db.exec('BEGIN'); const ins = db.prepare("INSERT INTO topik(id, judul, kunci, bidang, dibuat, kunci_acak) VALUES (?, ?, ?, '[\"materi\",\"Ekonomi\"]', 1, 0.5)"); for (let i = 0; i < 4000; i++) ins.run(uuid(), 'Topik ' + i, 'topik ' + i); db.exec('COMMIT');
  const t0 = performance.now(); assert.equal(kirim(u, 'ubah_bidang', { dari: 'materi', jadi: 'Zoologi' }).jumlah, 4000); assert.ok(performance.now() - t0 < 3000, 'di bawah 3 detik');
  const n = (q) => db.prepare('SELECT COUNT(*) AS n FROM cari_fts WHERE cari_fts MATCH ?').get(q).n; assert.deepEqual([n('bidang:zoologi'), n('bidang:materi')], [4000, 0]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'cari_topik_%'").get().n, 3); topik(u, 'Topik 7', ['Botani']); assert.equal(n('bidang:botani'), 1); assert.equal(typeof cari, 'function');
});

test('deskripsi bidang: hanya tulisan pemakai; ikut saat ganti nama, bergabung, dihapus, dan dipulihkan; bidang tanpa topik tetap ada', () => {
  const u = 'u944'; const isi = (nama, teks) => kirim(u, 'isi_bidang', { nama, teks }); const arti = () => Object.fromEntries((atur(u).bidang_isi || []).map((x) => [x.nama, x.teks])); topik(u, 'A', ['Bio', 'Kimia']); assert.equal(atur(u)?.bidang_isi, undefined, 'bentuk lama tetap selama belum ada deskripsi');
  assert.equal(isi('Bio', ' Ilmu tentang makhluk hidup. ').status, 'diterima'); assert.equal(isi('Sejarah', '').status, 'ditolak', 'bidang tanpa deskripsi tidak dibuat'); assert.equal(isi('Sejarah', '  \n ').status, 'ditolak'); isi('Sejarah', 'Ilmu masa lampau.'); assert.deepEqual(arti(), { Bio: 'Ilmu tentang makhluk hidup.', Sejarah: 'Ilmu masa lampau.' });
  for (const x of [[undefined, 'a'], ['', 'a'], ['Bio', 'x'.repeat(2001)], ['Bio', 'a\u0000b'], ['Bio', 5]]) assert.equal(isi(...x).status, 'ditolak', JSON.stringify(x[0])); const db = sync.userDb(u);
  assert.equal(sync.kirim(u, { items: [{ id: uuid(), jenis: 'isi_bidang', dibuat: new Date(jam - 3600_000).toISOString(), isi: { nama: 'bio', teks: 'tulisan lama' } }] }, { now: jam }).body.hasil[0].kode, 'usang'); assert.equal(arti().Bio, 'Ilmu tentang makhluk hidup.');
  kirim(u, 'ubah_bidang', { dari: 'Bio', jadi: 'Biologi' }); assert.equal(arti().Biologi, 'Ilmu tentang makhluk hidup.'); isi('Kimia', 'Ilmu tentang zat.'); kirim(u, 'ubah_bidang', { dari: 'Kimia', jadi: 'biologi' }); assert.equal(arti().biologi, 'Ilmu tentang makhluk hidup.\n\nIlmu tentang zat.', 'tulisan keduanya dipertahankan');
  kirim(u, 'hapus_bidang', { nama: 'Biologi' }); assert.deepEqual(arti(), { Sejarah: 'Ilmu masa lampau.' }); assert.equal(kirim(u, 'pulihkan_bidang', { nama: 'biologi' }).status, 'diterima'); assert.match(arti().biologi, /makhluk hidup/);
  assert.equal(kirim(u, 'hapus_bidang', { nama: 'Sejarah' }).status, 'diterima', 'bidang tanpa topik pun bisa dihapus'); isi('Sejarah', 'Ilmu masa lalu.'); assert.equal(arti().Sejarah, 'Ilmu masa lalu.'); assert.deepEqual(bd(u, topik(u, 'B', ['Sejarah'])), ['Sejarah'], 'nama yang ditulis lagi hidup kembali'); assert.equal(db.prepare('SELECT COUNT(*) n FROM bidang_isi').get().n, 2);
});

test('bidang dari AI belum menjadi bidang sebelum ada deskripsi: disimpan sebagai calon, tidak tampil, dan hidup di semua topik serta soal begitu pemakai menjelaskannya', () => {
  const u = 'u945'; const db = sync.userDb(u); arti(u, 'Kimia'); const a = sync.addTopikCecilia(u, { judul: 'Apa itu osmosis?', jejak: [], bidang: ['Biologi', 'Kimia'] }, jam); const b = topik(u, 'Apa itu difusi?', ['biologi']); const s = sync.addSoalCecilia(u, { jenis: 'adiksimba', pertanyaan: 'Apa itu sel?', kunci: '- unit terkecil', jejak: [], bidang: ['biologi'] }, jam);
  assert.deepEqual([bd(u, a), bd(u, b)], [['Kimia'], []]); assert.equal(db.prepare('SELECT bidang FROM soal WHERE id = ?').get(s).bidang, 'umum'); assert.equal(peristiwa(u, 'soal').at(-1).bidang, 'umum'); assert.deepEqual(B.calonBidang(db), ['Biologi']); assert.equal(atur(u).bidang_isi.length, 1, 'calon tidak tampil sebagai bidang');
  const t = topik(u, 'Apa itu biologi?', []); const jawab = 'Biologi itu ilmu yang mempelajari makhluk hidup dan kehidupannya, kata guruku.'; kirim(u, 'hasil_belajar', { teks: 'ga tau', topik_id: topik(u, 'Apa itu fisika?', []) }); kirim(u, 'hasil_belajar', { teks: jawab, topik_id: t });
  assert.equal(atur(u).bidang_isi.find((x) => x.nama === 'Biologi')?.teks, jawab, 'kata pemakai apa adanya'); assert.deepEqual([bd(u, a), bd(u, b)], [['Kimia', 'Biologi'], ['Biologi']]); assert.equal(db.prepare('SELECT bidang FROM soal WHERE id = ?').get(s).bidang, 'biologi'); assert.deepEqual(B.calonBidang(db), []);
  assert.equal(atur(u).bidang_isi.some((x) => /fisika/i.test(x.nama)), false, 'jawaban tanpa isi bukan deskripsi');
});
