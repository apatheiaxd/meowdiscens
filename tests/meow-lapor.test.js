// #102 (laporan hasil AI), #47 (latihan berulang), #52, #53. Folder sementara, nomor fiktif, tanpa model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lapor-')); const p = (...x) => path.join(base, ...x);
Object.assign(process.env, { USERS_DIR: p('data', 'users'), APP_OUTBOX_DIR: p('keluar'), APP_ACCOUNTS_FILE: p('akun.json'), APP_AUTH_DB: p('auth.db'), APP_STATE_DIR: p('data', 'state'), APP_KERJA: '0' });
const O = '../src/app/'; const sync = await import(O + 'sync.js'); const ulang = await import(O + 'ulang.js'); const { terbitkanUlangan } = await import(O + 'latihan.js'); const visual = await import(O + 'visual.js'); const cari = await import(O + 'cari.js'); const paket = await import(O + 'paket.js'); const kerja = await import(O + 'kerja.js'); const T = await import(O + 'tur.js'); const F = await import(O + 'afirmasi.js');
test.after(() => { sync._closeUsers(); fs.rmSync(base, { recursive: true, force: true }); });
const HARI = 86400_000; let clock = Date.parse('2026-12-23T03:00:00Z'); const uuid = () => crypto.randomUUID(); const item = (jenis, isi) => ({ id: uuid(), jenis, dibuat: new Date(clock).toISOString(), isi });
const kirim = (u, ...items) => sync.kirim(u, { items }, { now: clock, perangkat: 'x' }).body.hasil; const satu = (u, jenis, isi) => { const h = kirim(u, item(jenis, isi))[0]; return [h.status, h.kode]; };
const KAP = new Set(['kuis', 'hierarki', 'hasil']); const LAMA = new Set(['kuis', 'hierarki']);
const tarik = (u, kap = KAP, kursor = '') => { const ev = []; let k = kursor; for (;;) { const r = sync.tarik(u, { kursor: k, kap, batas: 500 }, clock).body; ev.push(...r.peristiwa); k = r.kursor; if (!r.ada_lagi) return { ev, k }; } };
const raw = (u, teks) => { const it = item('hasil_belajar', { teks }); kirim(u, it); return it.id; };
const kuis = (u, r, i = 0) => sync.addSoal(u, { jenis_assessment: 'recall', pertanyaan: `Berapa ${i}?`, tipe: 'kuis', bidang: 'umum', pilihan: { A: 'benar', B: 'b', C: 'c', D: 'd' }, kunci: 'A', jejak: [r] }, clock);
const sesi = (u, id, pilih) => kirim(u, item('sesi_kuis', { mulai: new Date(clock).toISOString(), selesai: new Date(clock + 9000).toISOString(), pengaturan: { baca_dtk: 1, jawab_dtk: 13, jeda_dtk: 1, mode: 'acak', jumlah: 1 }, jawaban: [{ soal_id: id, tampil: new Date(clock).toISOString(), pilihan_muncul: new Date(clock + 1000).toISOString(), jawab_pada: new Date(clock + 3000).toISOString(), pilihan: pilih, status: 'dijawab' }] }))[0];
const node = (u, id, judul, teks, sumber) => { const db = kerja.nodeDb(u); db.prepare('INSERT INTO polished_node(id, judul, teks, sumber, dibuat, diubah) VALUES (?, ?, ?, ?, ?, ?)').run(id, judul, teks, JSON.stringify(sumber), clock, clock); for (const jenis of ['polished', ...(sumber.length > 1 ? ['hubungan'] : [])]) sync.catatHasil(db, { jenis, ref: id, judul, isi: teks, promptVersi: 'susun-v9', model: 'model-x' }, clock); };

test('#102 soal: laporan menyisihkan, menyimpan potret dan versi prompt, laporan kedua diabaikan, batal mengembalikan dengan penanda hidup lagi', () => {
  const u = 'u941'; const r = raw(u, 'Gaya adalah massa kali percepatan.'); const id = kuis(u, r); const db = sync.userDb(u); sync.catatAsal(db, id, { tugas: 'soal', versi: 'soal-v7', model: 'model-x' }, clock); const k = tarik(u).k;
  assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'soal', ref: id, masalah: 'kunci_salah', alasan: '  kuncinya C  ' }), ['diterima', 'ok']); assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'soal', ref: id }), ['duplikat', 'sudah_dilaporkan']);
  const l = db.prepare('SELECT * FROM laporan').all(); assert.equal(l.length, 1); assert.deepEqual([l[0].masalah, l[0].alasan, l[0].prompt_versi, l[0].model, JSON.parse(l[0].potret).pertanyaan], ['kunci_salah', 'kuncinya C', 'soal-v7', 'model-x', 'Berapa 0?']);
  assert.equal(tarik(u, KAP, k).ev.filter((e) => e.jenis === 'soal').at(-1).data.status, 'ditahan'); assert.ok(!tarik(u).ev.some((e) => e.jenis === 'soal'), 'keluar dari bank di potret penuh'); const k2 = tarik(u).k;
  assert.deepEqual(satu(u, 'batal_lapor', { jenis: 'soal', ref: id }), ['diterima', 'ok']); const h = tarik(u, KAP, k2).ev.find((e) => e.jenis === 'soal').data; assert.equal(h.status, 'antre'); assert.equal(h.hidup_lagi, true); assert.equal(h.kunci, 'A', 'kunci ikut kembali'); assert.deepEqual(satu(u, 'batal_lapor', { jenis: 'soal', ref: id }), ['duplikat', 'tidak_dilaporkan']);
  assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'soal', ref: id, masalah: 'tidak_jelas' }), ['diterima', 'ok'], 'boleh dilaporkan lagi sesudah dibatalkan');
});

test('laporan hasil AI juga sampai ke konsol: jenis, tanda masalah, dan alasan pelapor, tanpa isi catatannya', () => {
  const u = 'u943', r = raw(u, 'Gaya adalah massa kali percepatan.'), id = kuis(u, r), keluar = [], lapor = (isi) => sync.kirim(u, { items: [item('lapor_hasil', isi)] }, { now: clock, feedback: (x) => keluar.push(x) });
  lapor({ jenis: 'soal', ref: id, masalah: 'kunci_salah', alasan: 'kuncinya C' }); lapor({ jenis: 'soal', ref: id }); assert.equal(keluar.length, 1, 'laporan kedua tidak dikirim lagi'); assert.match(keluar[0].teks, /^Hasil AI dilaporkan: soal, .+\. "kuncinya C"$/); assert.doesNotMatch(keluar[0].teks, /Berapa|massa/);
});

test('#102 masukan salah ditolak; yang tidak dikenal ditolak tanpa mengubah apa pun', () => {
  const u = 'u941'; for (const isi of [{ jenis: 'lain', ref: 'x' }, { jenis: 'soal' }, { jenis: 'soal', ref: 'x', masalah: 'asal' }, { jenis: 'topik', ref: 'x', masalah: 'kunci_salah' }, { jenis: 'soal', ref: 'x', alasan: 'a'.repeat(501) }, { jenis: 'soal', ref: 'x', alasan: 5 }]) assert.deepEqual(satu(u, 'lapor_hasil', isi), ['ditolak', 'validasi_gagal'], JSON.stringify(isi).slice(0, 60));
  assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'soal', ref: 'tidak-ada' }), ['ditolak', 'tidak_ditemukan']);
});

test('#102 polished dan hubungan: keluar dari graf, pencarian, dan bahan soal; hubungan mencatat pasangan yang tidak boleh digabung lagi', () => {
  const u = 'u942'; const a = raw(u, 'Fotosintesis mengubah cahaya matahari menjadi energi.'), b = raw(u, 'Klorofil menyerap cahaya pada daun.'); node(u, 'p00000000000a', 'Fotosintesis', 'Fotosintesis dan klorofil memakai cahaya matahari.', [a, b]); const db = sync.userDb(u);
  assert.equal(visual.graf(u, 'polished').body.simpul.length, 1); assert.equal(cari.cari(u, { q: 'klorofil', ruang: 'polished' }).body.hasil.length, 1);
  assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'hubungan', ref: 'p00000000000a', masalah: 'tidak_berkaitan' }), ['diterima', 'ok']); assert.equal(visual.graf(u, 'polished').body.simpul.length, 0); assert.equal(cari.cari(u, { q: 'klorofil', ruang: 'polished' }).body.hasil.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM raw_pisah').get().n, 1); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM polished_node').get().n, 1, 'disisihkan, tidak dihapus'); assert.equal(JSON.parse(db.prepare("SELECT potret FROM laporan WHERE jenis = 'hubungan'").get().potret).sumber.length, 2);
  assert.deepEqual(satu(u, 'batal_lapor', { jenis: 'hubungan', ref: 'p00000000000a' }), ['diterima', 'ok']); assert.equal(visual.graf(u, 'polished').body.simpul.length, 1); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM raw_pisah').get().n, 0);
  satu(u, 'lapor_hasil', { jenis: 'polished', ref: 'p00000000000a', masalah: 'isi_salah' }); db.prepare('DELETE FROM polished_node').run(); assert.deepEqual(satu(u, 'batal_lapor', { jenis: 'polished', ref: 'p00000000000a' }), ['ditolak', 'sudah_diganti']);
});

test('#102 topik: laporan dari paket sebelum atau sesudah ditambahkan; aplikasi lama tetap melihatnya sebagai antre', () => {
  const u = 'u943'; const x = paket.kirimPaket(u, { judul: 'Learning List: 1 topik', isi: 'x', data: '1. pelajari tentang Entropi *untuk* memahami panas |fisika\n', hasil: [{ judul: 'pelajari tentang Entropi', isi: 'Dari catatanmu tentang panas.', promptVersi: 'list-v3', model: 'model-x' }] }, clock);
  const h = tarik(u).ev.filter((e) => e.jenis === 'hasil').map((e) => e.data); assert.equal(h.length, 1); assert.deepEqual([h[0].jenis, h[0].ref, h[0].status], ['topik', `${x.paket.id}:1`, 'baru']); assert.ok(!tarik(u, LAMA).ev.some((e) => e.jenis === 'hasil'), 'aplikasi lama tidak menerimanya');
  assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'topik', ref: h[0].ref, masalah: 'terlalu_umum' }), ['diterima', 'ok'], 'sebelum ditambahkan'); satu(u, 'batal_lapor', { jenis: 'topik', ref: h[0].ref });
  const t = item('tambah_topik', { judul: 'pelajari tentang Entropi', bidang: ['fisika'] }); kirim(u, t); const k = tarik(u).k; assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'topik', ref: h[0].ref }), ['diterima', 'ok']);
  assert.equal(tarik(u, KAP, k).ev.find((e) => e.jenis === 'topik').data.status, 'ditahan'); assert.equal(tarik(u, LAMA, k).ev.find((e) => e.jenis === 'topik').data.status, 'antre'); assert.equal(cari.cari(u, { q: 'entropi', ruang: 'topik' }).body.hasil.length, 0);
  assert.equal(kirim(u, item('tambah_topik', { judul: 'Pelajari tentang entropi', bidang: ['fisika'] }))[0].topik_id, t.id); assert.equal(sync.userDb(u).prepare('SELECT status FROM topik WHERE id = ?').get(t.id).status, 'antre', 'ditambahkan lagi dengan sengaja = kembali');
});

test('#102 nilai: nilai dihapus supaya dinilai ulang; batal mengembalikan nilai lama; hasil soal baru muncul sesudah dikerjakan', () => {
  const u = 'u944'; const r = raw(u, 'Gaya adalah massa kali percepatan.'); const s = sync.addSoal(u, { jenis_assessment: 'recall', pertanyaan: 'Apa itu gaya?', jejak: [r], kunci: 'massa kali percepatan' }, clock); assert.ok(!tarik(u).ev.some((e) => e.jenis === 'hasil'), 'soal yang belum dikerjakan tidak bocor');
  kirim(u, item('jawaban_assessment', { soal_id: s, teks: 'm x a' })); assert.deepEqual(tarik(u).ev.filter((e) => e.jenis === 'hasil').map((e) => [e.data.jenis, e.data.ref]), [['soal', s]]); const db = sync.userDb(u);
  db.prepare("INSERT INTO nilai(soal_id, nilai, catatan, status, dibuat) VALUES (?, 40, 'kurang', 'ok', ?)").run(s, clock); sync.catatHasil(db, { jenis: 'nilai', ref: s, judul: 'Apa itu gaya?', isi: 'Nilai 40/100.' }, clock);
  assert.deepEqual(satu(u, 'lapor_hasil', { jenis: 'nilai', ref: s, masalah: 'terlalu_rendah' }), ['diterima', 'ok']); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nilai').get().n, 0); assert.deepEqual(satu(u, 'batal_lapor', { jenis: 'nilai', ref: s }), ['diterima', 'ok']); assert.deepEqual({ ...db.prepare('SELECT nilai, catatan, status FROM nilai').get() }, { nilai: 40, catatan: 'kurang', status: 'ok' });
});

test('Hasil Belajar tidak dinilai: nilai lama yang masih tersimpan tidak ikut di Raw', () => {
  const u = 'u961'; const r = raw(u, 'Gaya adalah massa kali percepatan.'); sync.userDb(u).prepare("INSERT INTO nilai_hasil(raw_id, data, status, dibuat) VALUES (?, '{}', 'ok', ?)").run(r, clock); const e = sync.bacaRaw(u).body.entri.find((x) => x.id === r); assert.equal(e.nilai, null); assert.equal(e.belum_cukup, undefined);
});

test('#47 ringkas: hitungan benar per bidang dan jenis soal untuk urutan Latihan', () => {
  const u = 'u962'; const r = raw(u, 'Gaya adalah massa kali percepatan.'); const a = kuis(u, r, 1), b = kuis(u, r, 2); sesi(u, a, 'A'); sesi(u, b, 'B');
  assert.deepEqual(sync.kuisRingkas(u).body.per_jenis.map((x) => ({ ...x })), [{ bidang: 'umum', jenis: 'recall', dijawab: 2, benar: 1 }]);
});

test('#102 entri hasil: diperbarui di tempat, paling banyak 300 per jenis dan 90 hari; laporannya tetap', () => {
  const u = 'u945'; const db = sync.userDb(u); for (let i = 0; i < 320; i++) sync.catatHasil(db, { jenis: 'nilai', ref: 'r' + i, judul: 'j', isi: 'i' }, clock + i); sync.catatHasil(db, { jenis: 'nilai', ref: 'r319', judul: 'baru', isi: 'i' }, clock + 400); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hasil').get().n, 320); assert.throws(() => sync.catatHasil(db, { jenis: 'lain', ref: 'x', judul: 'x', isi: 'x' }, clock));
  sync.catatLaporan(db, { jenis: 'nilai', hasil_id: 'r319', masalah: null }, clock); sync.pruneUser(u, clock + 1000); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hasil').get().n, 300); assert.equal(db.prepare("SELECT judul FROM hasil WHERE ref = 'r319'").get().judul, 'baru'); sync.pruneUser(u, clock + 91 * HARI); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hasil').get().n, 0); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM laporan').get().n, 1);
});

test('#47 rumus: sama dengan angka uji rujukan FSRS-6', () => {
  let st = null; [1, 3, 3, 3, 3, 3].forEach((g, i) => { st = ulang.maju(st, [0, 0, 1, 3, 8, 21][i], g); }); assert.ok(Math.abs(st.s - 53.62691) < 1e-4); assert.ok(Math.abs(st.d - 6.3574867) < 1e-4);
  const urut = (gs) => { let s = null, t = 0; return gs.map((g) => { s = ulang.maju(s, t, g); return (t = ulang.jarak(s.s)); }); }; assert.deepEqual(urut([3, 3, 3, 3]), [2, 11, 46, 163]); assert.deepEqual(urut([1, 3, 3, 3, 3]), [1, 2, 6, 17, 44]); assert.deepEqual([90, 70, 20].map(ulang.nilaiEsai), [3, 2, 1]);
});

test('#47: salah kembali besok sebagai soal baru yang pilihannya diacak; benar makin jarang; empat kali salah berhenti dan catatannya disebut', () => {
  const u = 'u946'; const r = raw(u, 'Air mendidih pada seratus derajat.'); node(u, 'p00000000000b', 'Titik didih', 'Air mendidih pada seratus derajat Celsius.', [r]); const db = sync.userDb(u); let id = kuis(u, r); assert.equal(sesi(u, id, 'B').status, 'diterima'); assert.equal(terbitkanUlangan(u, clock), 0, 'belum jatuh tempo hari ini');
  const jawabAktif = (benar) => { const s = db.prepare("SELECT s.*, j.kunci FROM soal s JOIN jejak j ON j.item_id = s.id WHERE s.status = 'antre' AND s.asal IS NOT NULL").get(); const salah = ['A', 'B', 'C', 'D'].find((h) => h !== s.kunci); sesi(u, s.id, benar ? s.kunci : salah); return s; };
  clock += HARI; assert.equal(terbitkanUlangan(u, clock), 1); const s2 = db.prepare("SELECT * FROM soal WHERE asal = ? AND status = 'antre'").get(id); assert.ok(s2 && s2.id !== id); assert.equal(JSON.parse(s2.pilihan)[db.prepare('SELECT kunci FROM jejak WHERE item_id = ?').get(s2.id).kunci], 'benar', 'kunci mengikuti pilihan yang diacak'); assert.ok(tarik(u).ev.find((e) => e.jenis === 'soal' && e.data.id === s2.id).data.ulangan); assert.equal(terbitkanUlangan(u, clock), 0, 'yang masih menunggu tidak diterbitkan dua kali');
  for (let i = 0; i < 3; i++) { jawabAktif(false); clock += HARI; terbitkanUlangan(u, clock); } const w = db.prepare('SELECT * FROM ulang WHERE asal = ?').get(id); assert.equal(w.berhenti, 'sulit'); assert.equal(w.salah, 4); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM soal WHERE status = 'antre'").get().n, 0); assert.match(db.prepare("SELECT isi FROM inbox WHERE judul = 'Baca lagi catatannya'").get().isi, /Catatan asalnya: Titik didih/);
  id = kuis(u, r, 1); sesi(u, id, 'A'); const j = db.prepare('SELECT jatuh FROM ulang WHERE asal = ?').get(id).jatuh; assert.ok(j > clock + HARI, 'benar pertama: dua hari lagi'); assert.equal(terbitkanUlangan(u, clock + HARI), 0); assert.equal(terbitkanUlangan(u, clock + 2 * HARI), 1);
});

test('#47: soal terlapor dan soal tanpa sumber hidup tidak diulang; paling banyak 20 menunggu walau lama absen', () => {
  const u = 'u947'; const r = raw(u, 'Satu catatan.'), r2 = raw(u, 'Catatan lain.'); const db = sync.userDb(u); const a = kuis(u, r), b = kuis(u, r2, 1); sesi(u, a, 'B'); sesi(u, b, 'B'); satu(u, 'umpan_balik', { teks: 'soal ini bermasalah', soal_id: a }); kirim(u, item('hapus_raw', { raw_id: r2 }));
  clock += HARI; assert.equal(terbitkanUlangan(u, clock), 0); assert.deepEqual(db.prepare('SELECT berhenti FROM ulang ORDER BY berhenti').all().map((x) => x.berhenti), ['dilaporkan', 'sumber-hilang']);
  for (let i = 0; i < 45; i++) sesi(u, kuis(u, r, 100 + i), 'B'); clock += 30 * HARI; assert.equal(terbitkanUlangan(u, clock), 20); assert.equal(terbitkanUlangan(u, clock), 0); clock += HARI; assert.equal(terbitkanUlangan(u, clock), 0, 'yang kemarin belum dijawab: tidak menumpuk');
});

test('#47 esai: dijadwalkan dari nilainya, sekali per jawaban', () => {
  const u = 'u948'; const r = raw(u, 'Catatan.'); const s = sync.addSoal(u, { jenis_assessment: 'recall', pertanyaan: 'Apa?', jejak: [r], kunci: 'itu' }, clock); kirim(u, item('jawaban_assessment', { soal_id: s, teks: 'itu' })); const db = sync.userDb(u); sync.ulangEsai(db, s, 50, clock); sync.ulangEsai(db, s, 90, clock); assert.deepEqual({ ...db.prepare('SELECT kali, salah FROM ulang').get() }, { kali: 1, salah: 1 });
});

test('#52: hanya langkah yang sudah diterbitkan yang dikirim; tur pertama paling banyak lima; isi bawaan lengkap dan belum terbit', () => {
  const asli = T.semuaLangkah().langkah; assert.ok(asli.length >= 10); assert.equal(asli.filter((l) => l.terbit === true).length, 0, 'menunggu tinjauan pemilik'); assert.deepEqual(T.tur().body.langkah, []); for (const l of asli) for (const k of ['judul', 'fungsi', 'cara', 'manfaat']) { assert.ok(l[k].length <= 200, l.id); assert.ok(!/[–—]/.test(l[k]), l.id); }
  assert.equal(new Set(asli.map((l) => l.id)).size, asli.length); const f = p('tur.json'); fs.writeFileSync(f, JSON.stringify({ versi: 2, langkah: asli.map((l, i) => ({ ...l, terbit: i !== 0, awal: i + 1 })) })); process.env.APP_TUR_FILE = f; const x = T.tur().body; delete process.env.APP_TUR_FILE; assert.equal(x.versi, 2); assert.equal(x.langkah.length, asli.length - 1); assert.equal(x.langkah.filter((l) => l.awal !== null).length, 5); assert.ok(!('terbit' in x.langkah[0]));
});

test('#53: kalimat sama untuk akun dan hari yang sama, tidak berulang sebelum habis, bisa disembunyikan, belum terbit = kosong', () => {
  const s = F.semuaKalimat(); assert.equal(s.kalimat.length, 60); assert.ok(s.kalimat.every((k) => k.terbit === false && k.teks.length <= 90)); assert.deepEqual(F.afirmasi('u948', 'akun', { hari: 3 }, clock).body.harian, []);
  const f = p('afirmasi.json'); fs.writeFileSync(f, JSON.stringify({ kalimat: s.kalimat.map((k) => ({ ...k, terbit: true })), angka: s.angka.map((k) => ({ ...k, terbit: true })) })); process.env.APP_AFIRMASI_FILE = f;
  try {
    const a = F.afirmasi('u948', 'akun-1', { hari: 14 }, clock).body.harian; assert.equal(a.length, 14); assert.deepEqual(F.afirmasi('u948', 'akun-1', { hari: 14 }, clock).body.harian, a); assert.equal(new Set(a.map((x) => x.hari)).size, 14); const biasa = a.slice(1).map((x) => x.id); assert.equal(new Set(biasa).size, biasa.length); const besok = F.afirmasi('u948', 'akun-1', { hari: 2 }, clock + HARI).body.harian[1]; assert.deepEqual(besok, a[2], 'hari yang sama, kalimat yang sama');
    assert.ok(!F.afirmasi('u948', 'akun-1', { hari: 14, sembunyi: a[1].id }, clock).body.harian.some((x) => x.id === a[1].id)); assert.equal(F.afirmasi('u948', 'x', { hari: 15 }, clock).error.http, 422); assert.equal(F.afirmasi('u948', 'x', { hari: 'a' }, clock).error.http, 422); const ang = F.pilih('x', 10, { kalimat: s.kalimat, angka: s.angka }, { topik: 4 }); assert.match(ang.teks, /4/); assert.ok(!/\{n\}/.test(ang.teks)); assert.ok(!/^[tc]\d$/.test(F.pilih('x', 10, { kalimat: s.kalimat, angka: s.angka }, { topik: 0, catatan: 0 }).id), 'tanpa kemajuan: kalimat biasa');
  } finally { delete process.env.APP_AFIRMASI_FILE; }
});
