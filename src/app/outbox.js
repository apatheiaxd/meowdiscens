// Kotak keluar antarproses: layanan API (proses terpisah) TIDAK mengirim WhatsApp sendiri. Ia menaruh permintaan
// (OTP, umpan balik) sebagai berkas kecil di data/state/app-keluar/; wa-agent mengurasnya dan mengirim lewat sesinya.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ringkasGalat } from './ai/catat.js';

export const outboxDir = () => path.resolve(process.env.APP_OUTBOX_DIR || path.join(process.env.STATE_DIR || 'data/state', 'app-keluar'));

/** Sisi API: taruh satu permintaan. kind: 'otp' | 'umpan_balik' (dari Meowdiscens, ditandai uid) | 'laporan' (dari layanan lain, ditandai nomor). */
export function enqueue(kind, payload, now = Date.now()) {
  const dir = outboxDir(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = `${now}-${crypto.randomBytes(4).toString('hex')}.json`;
  const tmp = path.join(dir, '.' + name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify({ kind, at: now, ...payload }), { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, name));
  return name;
}

export const otpText = (kode) => `Kode masuk aplikasimu: ${kode}\nBerlaku 10 menit. Jangan berikan kode ini ke siapa pun.`;

/**
 * Sisi wa-agent: kirim semua permintaan yang menunggu. Berkas OTP dihapus SEBELUM dikirim (gagal kirim tidak diulang;
 * pengguna bisa meminta kode baru). Umpan balik dihapus SESUDAH tersimpan (audit O23): bila gagal, dicoba lagi, paling lama 7 hari.
 * OTP yang kedaluwarsa dibuang. Saat /stop (silent) OTP tidak dikirim. `boleh(nomor)` = pemeriksa opsional sebelum mengirim kode (#97: hanya
 * nomor yang pernah chat dengan Cecilia); false = dibuang tanpa mencatat nomornya. Ia juga diberi teks pesannya: jawaban 'nama' = Cecilia menahannya
 * di memori, bertanya siapa namanya, lalu mengirimnya sendiri.
 * @returns {Promise<{otp:number, umpan:number, buang:number, tahan:number}>}
 */
export async function drainOutbox({ send, feedback, now = Date.now(), silent = () => false, log = () => {}, boleh = null } = {}) {
  const dir = outboxDir(); const out = { otp: 0, umpan: 0, buang: 0, tahan: 0 };
  let names = []; try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json') && !n.startsWith('.')).sort(); } catch { return out; }
  for (const n of names) {
    const f = path.join(dir, n); let j = null;
    try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* rusak */ }
    const umpan = j?.kind === 'umpan_balik' || j?.kind === 'laporan'; const buang = () => { try { fs.rmSync(f, { force: true }); return true; } catch { return false; } };
    if (!umpan && !buang()) continue;
    if (!j) { out.buang++; continue; }
    try {
      if (j.kind === 'otp') {
        const tunda = () => (Number.isFinite(j.at) ? Math.max(0, Date.now() - j.at) : null);   // putaran 19 (179, 19.6.1): selisih minta → terkirim/dibuang, hanya angka
        if (!(j.exp > now) || !/^\d{8,15}$/.test(String(j.nomor)) || !/^\d{6}$/.test(String(j.kode))) { out.buang++; log('app.otp_dropped', { why: 'kedaluwarsa', tundaMs: tunda() }); continue; }
        if (silent()) { out.buang++; log('app.otp_dropped', { why: 'diam', tundaMs: tunda() }); continue; }
        const ya = boleh ? await boleh(String(j.nomor), { teks: otpText(j.kode), exp: j.exp }) : true; if (ya === 'nama') { out.tahan++; log('app.otp_nama', { tundaMs: tunda() }); continue; }
        if (!ya) { out.buang++; log('app.otp_dropped', { why: 'belum-pernah-chat', tundaMs: tunda() }); continue; }
        await send(`${j.nomor}@s.whatsapp.net`, otpText(j.kode)); out.otp++; log('app.otp_sent', { tundaMs: tunda() });
      } else if (j.kind === 'umpan_balik') {
        await feedback({ uid: j.uid, teks: String(j.teks || ''), versi_app: j.versi_app || null }); buang(); out.umpan++; log('app.feedback', {});
      } else if (j.kind === 'laporan') {
        const teks = String(j.teks || '').trim(); if (!teks || !/^[a-z-]{3,20}$/.test(String(j.layanan))) { buang(); out.buang++; continue; }
        await feedback({ layanan: String(j.layanan), nomor: /^\d{8,15}$/.test(String(j.nomor)) ? String(j.nomor) : null, nama: String(j.nama || '').slice(0, 60), teks: teks.slice(0, 2000) }); buang(); out.umpan++; log('app.feedback', { layanan: j.layanan });
      } else out.buang++;
    } catch (e) { out.buang++; if (umpan && !(now - Number(j.at) < 7 * 86400_000)) buang(); log('app.outbox_failed', { kind: j.kind, err: ringkasGalat(e) }); }
  }
  return out;
}
