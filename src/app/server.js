// Layanan API aplikasi (kontrak v0.2, /v1). node:http, tanpa dependensi. Log tanpa isi catatan, nomor, kode, atau token.
import http from 'node:http';
import { LIMITS, cmpVersion } from './rules.js';
import * as auth from './auth.js';
import * as sync from './sync.js';
import { enqueue } from './outbox.js';
import { KABARI, pernahChat } from './tanya-cecilia.js';
import fs from 'node:fs';
import * as rilis from './rilis.js';
import { createDebat } from './debat.js';
import * as visual from './visual.js';
import * as paket from './paket.js';
import { WEB, resolveWeb, serveWeb } from './web.js';
import * as bank from './bank.js';
import * as cariMod from './cari.js';
import * as manual from './manual.js';
import * as bacaan from './bacaan.js';
import * as audio from './audio.js';
import * as asisten from './tanya.js';
import { batalkan, keadaanReset, reset } from './reset.js';
import { tulisGrafSatu } from './graf-ringkas.js';
import { saklar } from './saklar.js';
import { tur } from './tur.js';
import { afirmasi } from './afirmasi.js';
import { keadaan as keadaanAi } from './ai/gerbang.js';
import { ringkasGalat } from './ai/catat.js';

export const API_VERSION = '0.1';
const ERR = (http, kode, pesan, rinci = {}) => ({ error: { http, kode, pesan, rinci } });

function send(res, status, body) {
  const h = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (body === undefined) { res.writeHead(status, h); res.end(); return; }
  const s = JSON.stringify(body);
  res.writeHead(status, { ...h, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(s) });
  res.end(s);
}
/** decodeURIComponent yang tidak melempar: null = bentuk rusak (audit O21; dulu dijawab 500). */
const urai = (s) => { try { return decodeURIComponent(s); } catch { return null; } };
const sendErr = (res, e) => send(res, e.http, { kode: e.kode, pesan: e.pesan, rinci: e.rinci || {} });

function readBody(req, limit = LIMITS.bodyBytes) {
  return new Promise((resolve) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > limit) { resolve(ERR(413, 'badan_terlalu_besar', 'Data terlalu besar.')); req.resume(); return; }
    const chunks = []; let size = 0, over = false;
    req.on('data', (c) => { size += c.length; if (size > limit) over = true; else chunks.push(c); });
    req.on('end', () => {
      if (over) return resolve(ERR(413, 'badan_terlalu_besar', 'Data terlalu besar.'));
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({ body: {} });
      try { resolve({ body: JSON.parse(raw) }); } catch { resolve(ERR(400, 'permintaan_salah', 'Data bukan JSON yang sah.')); }
    });
    req.on('error', () => resolve(ERR(400, 'permintaan_salah', 'Permintaan terputus.')));
  });
}

/**
 * @param {{log?:Function, now?:Function, minVersion?:string|null}} opts
 * @returns {http.Server}
 */
export const MANUAL_BODY = manual.MANUAL.maksBytes + 256 * 1024;   // putaran 19 (19.3): teks ≤ 1 MB + ruang untuk tanda kutip JSON
export function createServer({ log = () => {}, now = () => Date.now(), minVersion = process.env.APP_MIN_VERSION || null, limiter = rilis.createLimiter(), debat = null, debatLimiter = rilis.createLimiter(), webLimiter = rilis.createLimiter({ perMenit: WEB.perMenit }), cariLimiter = rilis.createLimiter({ perMenit: 60 }),
  masukLimiter = rilis.createLimiter({ perMenit: auth.RULES.ipMaks, jendelaMs: auth.RULES.ipMenit * 60_000 }) } = {}) {
  const D = debat || createDebat({ log, now });
  const handle = async (req, res) => {
    const t0 = Date.now(); if (!URL.canParse(req.url, 'http://x')) return sendErr(res, ERR(400, 'alamat_tidak_sah', 'Alamat tidak sah.').error);   // "//" dulu melempar di luar try dan mematikan layanan (23 Des)
    const url = new URL(req.url, 'http://x'); const p = url.pathname; const m = req.method;
    let status = 500;
    const reply = (s, b) => { status = s; send(res, s, b); };
    const fail = (e) => { e = e.error || e; status = e.http; sendErr(res, e); };   // menerima ERR(...) maupun r.error
    try {
      const v = req.headers['x-app-versi'];
      const jalurPembaruan = (m === 'GET' && p === '/v1/versi') || ((m === 'GET' || m === 'HEAD') && p.startsWith('/v1/unduh/'));   // aplikasi lama tetap harus bisa memperbarui diri
      if (minVersion && v && !jalurPembaruan && cmpVersion(v, minVersion) < 0) return fail(ERR(426, 'app_terlalu_lama', 'Perbarui aplikasi untuk melanjutkan.', { versi_minimal: minVersion }));
      if (m === 'GET' && p === '/v1/health') return reply(200, { ok: true, api: API_VERSION, waktu: new Date(now()).toISOString(), ai: keadaanAi() });   // #123: `ai` = satu kata keadaan, tanpa rincian (rute publik)
      if ((m === 'GET' || m === 'HEAD') && (p === WEB.prefix || p.startsWith(WEB.prefix + '/'))) {   // persiapan web (RANCANGAN 165 C.1): berkas statis, tanpa auth dan tanpa data akun
        if (!webLimiter.boleh(rilis.clientIp(req), now())) return fail(ERR(429, 'terlalu_sering', 'Terlalu banyak permintaan. Coba lagi sebentar.', { ulang_setelah_detik: 60 }));
        status = serveWeb(req, res, resolveWeb(p)); return;
      }
      if (jalurPembaruan) {                                                                    // butir 107: publik, batas ringan per IP
        if (!limiter.boleh(rilis.clientIp(req), now())) return fail(ERR(429, 'terlalu_sering', 'Terlalu banyak permintaan. Coba lagi sebentar.', { ulang_setelah_detik: 60 }));
        if (p === '/v1/versi') return reply(200, rilis.versiTerbaru());
        const nama = urai(p.slice('/v1/unduh/'.length)); if (nama === null) return fail(ERR(400, 'alamat_tidak_sah', 'Alamat tidak sah.'));
        const b = rilis.berkasRilis(nama); if (!b) return fail(ERR(404, 'tidak_ditemukan', 'Versi tidak ditemukan.'));
        const s = rilis.layaniUnduh(req, res, b, limiter, { log }); if (s === 503) return fail(ERR(503, 'sibuk', 'Server sedang melayani unduhan lain. Coba lagi sebentar.'));   // #46: bisa dilanjutkan
        status = s; return;
      }
      const badan = async (maks) => { const b = await readBody(req, maks); if (b.error) return b; return b.body && typeof b.body === 'object' && !Array.isArray(b.body) ? b : ERR(400, 'permintaan_salah', 'Badan permintaan harus objek JSON.'); };
      if (m === 'POST' && (p === '/v1/auth/otp/minta' || p === '/v1/auth/otp/periksa')) {
        if (saklar('masuk_ketat') && !masukLimiter.boleh(rilis.clientIp(req), now())) return fail(ERR(429, 'terlalu_sering', 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.', { ulang_setelah_detik: auth.RULES.ipMenit * 60 }));   // audit O9
        const b = await badan(LIMITS.bodyMasuk); if (b.error) return fail(b.error);
        if (p === '/v1/auth/otp/minta') {
          const r = auth.requestOtp(b.body, now()); if (r.error) return fail(r.error);
          if (await pernahChat(r.nomor, r.terdaftar) === false) { auth.lupakanMinta(r.id); return fail(ERR(403, 'belum_kenal', KABARI)); } return reply(r.status, r.body);   // kodenya tidak akan sampai, jadi lebih baik dikatakan
        }
        const r = auth.verifyOtp(b.body, now()); if (r.error) return fail(r.error);
        if (r.lain > 0) { try { sync.addInbox(r.akun.uid, { judul: 'Perangkat baru masuk', isi: `Akunmu kini dipakai di ${r.lain + 1} perangkat. Jika bukan kamu, keluarkan perangkat itu dari daftar perangkat.` }, now()); } catch { /* opsional */ } }
        log('app.login', { lain: r.lain }); return reply(200, r.body);
      }
      if (!p.startsWith('/v1/')) return fail(ERR(404, 'tidak_ditemukan', 'Alamat tidak ditemukan.'));
      const a = auth.authenticate(req.headers.authorization, now());
      const pm = m === 'GET' ? p.match(/^\/v1\/paket\/([^/]+)$/) : null;   // kontrak HP 0.1.6: berkas paket Learning List
      const dm = p.match(/^\/v1\/debat(?:\/([0-9a-f-]{36})(?:\/(giliran|menyerah))?)?$/i);   // putaran 4: Debat (131–132)
      const mm = p.match(/^\/v1\/manual\/(m[0-9a-f]{12})(?:\/(analisis|tambahkan|batal))?$/);   // putaran 19 (19.3): Input Manual
      const bc = p.match(bacaan.JALUR_BACAAN);
      if (bc) { if (a.error) return fail(a.error); const r = await bacaan.layani({ req, res, url, m, cocok: bc, akun: a.akun, badan, now: now(), log }); if (r.error) return fail(r.error); if (r.langsung) { status = r.status; return; } return reply(r.status, r.body); }
      const au = p.match(audio.JALUR_AUDIO);
      if (au) { if (a.error && !(m === 'GET' && au[2] === 'putar')) return fail(a.error); const r = await audio.layani({ req, res, url, m, cocok: au, akun: a.akun, badan, now: now(), log }); if (r.error) return fail(r.error); if (r.langsung) { status = r.status; return; } return reply(r.status, r.body); }   // pemutar peramban tidak bisa mengirim kunci masuk: ia memakai alamat sementara
      const kap = sync.kapOf(req.headers['x-app-kap']);                                       // putaran 19 (19.1.9): kemampuan klien
      const known = (m === 'POST' && ['/v1/auth/keluar', '/v1/sinkron/kirim'].includes(p)) || (m === 'GET' && ['/v1/auth/perangkat', '/v1/sinkron/tarik', '/v1/raw', '/v1/visual/graf', '/v1/penilaian', '/v1/jawaban', '/v1/bank', '/v1/kuis/ringkas', '/v1/kuis/sesi', '/v1/cari', '/v1/manual', '/v1/tur', '/v1/afirmasi', '/v1/reset'].includes(p)) || (m === 'POST' && ['/v1/reset', '/v1/reset/batal', '/v1/manual', '/v1/tanya'].includes(p))
        || (mm && ((m === 'GET' && !mm[2]) || (m === 'POST' && mm[2]))) || (m === 'DELETE' && /^\/v1\/auth\/perangkat\/[^/]+$/.test(p))
        || pm
        || (dm && ((m === 'POST' && (!dm[1] || dm[2])) || (m === 'GET' && !dm[2])));
      if (!known) return fail(ERR(404, 'tidak_ditemukan', 'Alamat tidak ditemukan.'));
      if (a.error) return fail(a.error);
      const { akun, perangkat } = a;
      let body = {};                                                                           // badan baru dibaca SESUDAH token diperiksa (audit O8)
      if (m === 'POST') { const b = await badan(p === '/v1/manual' ? MANUAL_BODY : LIMITS.bodyBytes); if (b.error) return fail(b.error); body = b.body; }
      if (m === 'POST' && p === '/v1/auth/keluar') { auth.logout(perangkat.id, now()); return reply(204); }
      if (m === 'GET' && p === '/v1/auth/perangkat') return reply(200, { perangkat: auth.listDevices(akun.akun_id, perangkat.id) });
      if (m === 'DELETE') { const id = urai(p.split('/').pop()); return id !== null && auth.revokeDevice(akun.akun_id, id, now()) ? reply(204) : fail(ERR(404, 'tidak_ditemukan', 'Perangkat tidak ditemukan.')); }
      if (m === 'POST' && p === '/v1/sinkron/kirim') {
        const r = sync.kirim(akun.uid, body, { now: now(), perangkat: perangkat.id, feedback: (fb) => enqueue('umpan_balik', { uid: akun.uid, ...fb }, now()) });
        if (r.error) return fail(r.error);
        if (r.galat) log('app.kirim_gagal', r.galat);                                         // satu butir gagal: yang sebelumnya tetap tersimpan, sisanya tetap di antrean perangkat
        log('app.kirim', { n: r.body.hasil.length, ditolak: r.body.hasil.filter((h) => h.status === 'ditolak').length, baca: (body.items || []).filter((x) => x?.jenis === 'baca_inbox' || x?.jenis === 'baca_inbox_semua').length });   // `baca` = jumlah item tandai-dibaca (hanya angka)
        if ((body.items || []).some((x) => x?.jenis === 'ubah_pengaturan' && x.isi?.izin_developer !== undefined)) { try { tulisGrafSatu(akun.uid, now()); } catch (e) { log('graf.gagal', { err: ringkasGalat(e) }); } }   // izin yang dimatikan langsung menghapus judul dari graf konsol
        for (const h of r.body.hasil) if (h.ringkas && h.status === 'diterima') log('kuis.sesi', h.ringkas);   // putaran 19 (19.6.1): hanya angka
        return reply(200, r.body);
      }
      if (m === 'GET' && p === '/v1/sinkron/tarik') {
        const r = sync.tarik(akun.uid, { kursor: url.searchParams.get('kursor') || '', batas: url.searchParams.get('batas') ?? undefined, kap }, now());
        return r.error ? fail(r.error) : reply(200, r.body);
      }
      if (m === 'GET' && p === '/v1/raw') {                                                    // -69: Raw milik sendiri, per entri
        const q = (k) => url.searchParams.get(k) ?? '';
        const r = sync.bacaRaw(akun.uid, { dari: q('dari'), sampai: q('sampai'), kursor: q('kursor'), batas: url.searchParams.get('batas') ?? undefined });
        return r.error ? fail(r.error) : reply(200, r.body);
      }
      if (m === 'GET' && p === '/v1/penilaian') return reply(200, { ...sync.penilaian(akun.uid).body, membaca: bacaan.lamaMembaca(akun.uid, now()) });   // putaran 16 (173 I.5): data dashboard penilaian, hanya akun sendiri
      if (m === 'GET' && p === '/v1/jawaban') { const q = (k) => url.searchParams.get(k) ?? ''; const r = sync.jawabanSoal(akun.uid, { kursor: q('kursor'), batas: url.searchParams.get('batas') ?? undefined, hasil: q('hasil') }); return r.error ? fail(r.error) : reply(200, r.body); }
      if (m === 'GET' && p === '/v1/visual/graf') {                                            // kontrak HP 0.1.4: graf Visual (raw|polished)
        const r = visual.graf(akun.uid, url.searchParams.get('ruang') || '', { hierarki: kap.has('hierarki') });
        if (r.error) return fail(r.error);
        log('app.visual', { ruang: url.searchParams.get('ruang'), simpul: r.body.simpul.length, garis: r.body.garis.length });
        return reply(200, r.body);
      }
      if (m === 'GET' && p === '/v1/tur') { const r = tur(); return reply(200, r.body); }                              // #52: data, tanpa model
      if (m === 'GET' && p === '/v1/afirmasi') { const r = afirmasi(akun.uid, akun.akun_id, { hari: url.searchParams.get('hari') ?? undefined, sembunyi: url.searchParams.get('sembunyi') || '' }, now()); return r.error ? fail(r.error) : reply(200, r.body); }   // #53
      // ---------- putaran 19 (RANCANGAN 179) ----------
      if (m === 'POST' && p === '/v1/tanya') { const r = await asisten.layani(akun, body, { now: now() }); return r.error ? fail(r.error) : reply(200, r.body); }
      if (p === '/v1/reset' || p === '/v1/reset/batal') {
        const r = m === 'GET' ? keadaanReset(akun, now()) : (p.endsWith('/batal') ? batalkan : reset)(akun, body, { now: now(), log }); if (m === 'POST' && body.kering !== true) log('app.reset', { bagian: r.body?.bagian || null, batal: p.endsWith('/batal'), ...(r.error ? { kode: r.error.kode } : {}) });
        return r.error ? fail(r.error) : reply(200, r.body);
      }
      if (m === 'GET' && p === '/v1/bank') return reply(200, bank.ringkasBank(akun.uid).body);              // 19.1.8: angka saja
      if (m === 'GET' && p === '/v1/kuis/ringkas') return reply(200, sync.kuisRingkas(akun.uid).body);             // 19.2.4
      if (m === 'GET' && p === '/v1/kuis/sesi') { const r = sync.kuisSesi(akun.uid, { kursor: url.searchParams.get('kursor') || '', batas: url.searchParams.get('batas') ?? undefined }); return r.error ? fail(r.error) : reply(200, r.body); }
      if (m === 'GET' && p === '/v1/cari') {                                                   // 19.4: FTS5, 60 per menit per akun, tanpa model
        if (!cariLimiter.boleh(akun.akun_id, now())) return fail(ERR(429, 'terlalu_sering', 'Terlalu banyak pencarian. Coba lagi sebentar.', { ulang_setelah_detik: 60 }));
        const t1 = Date.now(); const r = cariMod.cari(akun.uid, { q: url.searchParams.get('q') || '', ruang: url.searchParams.get('ruang') || 'semua', batas: url.searchParams.get('batas') ?? undefined, kursor: url.searchParams.get('kursor') || '' });
        if (r.error) return fail(r.error);
        log('app.cari', { ruang: url.searchParams.get('ruang') || 'semua', n: r.body.hasil ? r.body.hasil.length : Object.values(r.body.kelompok).reduce((a, k) => a + k.hasil.length, 0), ms: Date.now() - t1 });
        return reply(200, r.body);
      }
      if (p === '/v1/manual' || mm) {                                                          // 19.3: Input Manual Learning List (bukan Raw)
        let r;
        if (m === 'POST' && p === '/v1/manual') r = manual.buatManual(akun.uid, body, now());
        else if (m === 'GET' && p === '/v1/manual') r = manual.daftarManual(akun.uid);
        else if (m === 'GET') r = manual.lihatManual(akun.uid, mm[1]);
        else if (mm[2] === 'analisis') r = manual.analisisManual(akun.uid, mm[1], now());
        else if (mm[2] === 'tambahkan') r = manual.tambahkanManual(akun.uid, mm[1], body, now());
        else r = manual.batalManual(akun.uid, mm[1], now());
        if (r.error) return fail(r.error);
        if (m === 'POST') log('app.manual', { aksi: mm?.[2] || 'buat', s: r.status, ...(r.body.ditambahkan !== undefined ? { ditambahkan: r.body.ditambahkan, digabung: r.body.digabung } : {}) });
        return reply(r.status, r.body);
      }
      if (pm) {                                                                                // text/plain apa adanya; 404 bila tidak ada atau bukan milik akun
        const b = paket.berkasPaket(akun.uid, urai(pm[1]));
        if (!b) return fail(ERR(404, 'tidak_ditemukan', 'Paket tidak ditemukan.'));
        status = 200;
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': b.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        const st = fs.createReadStream(b.file); st.on('error', () => res.destroy()); res.on('close', () => st.destroy()); st.pipe(res);
        log('app.paket', { ukuran: b.size });
        return;
      }
      if (dm) {
        if (!debatLimiter.boleh(akun.akun_id, now())) return fail(ERR(429, 'terlalu_sering', 'Terlalu banyak permintaan. Coba lagi sebentar.', { ulang_setelah_detik: 60 }));
        const id = dm[1] ? dm[1].toLowerCase() : null; let r;
        if (m === 'POST' && !id) r = D.buat(akun.uid, body);
        else if (m === 'POST' && dm[2] === 'giliran') r = await D.giliran(akun.uid, id, body);
        else if (m === 'POST' && dm[2] === 'menyerah') r = D.menyerah(akun.uid, id);
        else if (m === 'GET' && id) r = D.lihat(akun.uid, id);
        else r = D.daftar(akun.uid);
        return r.error ? fail(r.error) : reply(r.status, r.body);
      }
      return fail(ERR(404, 'tidak_ditemukan', 'Alamat tidak ditemukan.'));
    } catch (e) {
      log('app.error', { err: ringkasGalat(e) });
      if (!res.headersSent) fail(ERR(500, 'galat_server', 'Terjadi galat di server.'));
    } finally {
      if (status >= 500 || (p !== '/v1/health' && !p.startsWith(WEB.prefix))) log('app.req', { m, p: p.replace(/\/perangkat\/[^/]+$/, '/perangkat/:id').replace(/\/debat\/[0-9a-f-]{36}/i, '/debat/:id').replace(/\/manual\/m[0-9a-f]{12}/, '/manual/:id').replace(/\/bacaan\/b[0-9a-f]{12}/, '/bacaan/:id').replace(/\/audio\/a[0-9a-f]{12}/, '/audio/:id').replace(/\/paket\/[^/]+$/, '/paket/:id'), s: status, ms: Date.now() - t0 });
    }
  };
  const server = http.createServer((req, res) => { handle(req, res); });
  server.requestTimeout = 30_000; server.headersTimeout = 15_000; server.keepAliveTimeout = 5_000; server.maxConnections = 256;
  return server;
}
