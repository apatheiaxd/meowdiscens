// Rem bersama (#131): satu berkas kecil yang ditulis Kendali utama di konsol dan dibaca tiap layanan. Tiga rem: AI (biasa, hemat, henti), kerja latar (jalan, henti),
// dan grup WhatsApp (biasa, diam). Berkas tidak ada, rusak, atau sudah lewat waktunya = semuanya normal, tanpa ada yang perlu menulis ulang.
//
// Cara memakai di satu layanan:
//   import { createRem } from '…/util/rem.js';  const rem = createRem({ catat: (ev, isi) => log.info(ev, isi) });
//   if (!rem.bolehAi({ ditunggu: true })) …     // hemat: hanya yang sedang ditunggu orang (balasan chat, debat, asisten); henti: tidak ada panggilan sama sekali
//   if (!rem.bolehLatar()) …                    // kerja latar, sapuan malam, uji banding
//   if (rem.grupDiam()) …                       // digabung "atau" dengan saklar /stop yang sudah ada
// Tiap kali nilainya berubah, `catat` menerima `rem.ikut`; konsol membacanya dari log sebagai bukti layanan itu sudah menurut.
import fs from 'node:fs'; import path from 'node:path';
import { JALUR } from './config.js';

export const NILAI_REM = Object.freeze({ mode: ['normal', 'hemat', 'perawatan', 'sendiri'], ai: ['biasa', 'hemat', 'henti'], latar: ['jalan', 'henti'], grup: ['biasa', 'diam'] });
export const BIASA = Object.freeze({ mode: 'normal', ai: 'biasa', latar: 'jalan', grup: 'biasa', sejak: null, sampai: null });
export const BACA_MS = 5000;
export const berkasRem = () => process.env.REM_FILE || path.join(process.env.KONSOL_DATA || path.join(JALUR.induk(), 'console', 'data'), 'rem', 'rem.json');

/** Teks berkas → rem yang berlaku sekarang. Murni. @returns {{rem:object, keadaan:'kosong'|'dipakai'|'lewat'|'rusak'}} */
export function uraiRem(teks, now) {
  if (teks == null) return { rem: BIASA, keadaan: 'kosong' }; let j; try { j = JSON.parse(teks); } catch { return { rem: BIASA, keadaan: 'rusak' }; }
  if (!j || j.v !== 1 || Object.entries(NILAI_REM).some(([k, a]) => !a.includes(j[k]))) return { rem: BIASA, keadaan: 'rusak' };
  const iso = (v) => (Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null); const sampai = iso(j.sampai); if (j.sampai != null && !sampai) return { rem: BIASA, keadaan: 'rusak' };
  if (sampai && Date.parse(sampai) <= now) return { rem: BIASA, keadaan: 'lewat' }; if (j.ai === 'biasa' && j.latar === 'jalan' && j.grup === 'biasa') return { rem: BIASA, keadaan: 'kosong' };
  return { rem: Object.freeze({ mode: j.mode, ai: j.ai, latar: j.latar, grup: j.grup, sejak: iso(j.sejak), sampai }), keadaan: 'dipakai' };
}
/** Pembaca satu layanan: berkas dilihat paling sering tiap 5 detik, dan hanya diurai ulang bila waktu ubahnya berganti. Tidak pernah melempar. */
export function createRem({ file = berkasRem(), now = Date.now, catat = null, tiapMs = BACA_MS } = {}) {
  let cekAt = -Infinity; let tanda = null; let teks = null; let terakhir = null;
  function kini() {
    const t = now();
    if (t - cekAt >= tiapMs || t < cekAt) {
      cekAt = t; let s = null; try { s = fs.statSync(file); } catch { /* belum pernah dipasang */ } const baru = s ? `${s.ino}:${s.mtimeMs}:${s.size}` : '';
      if (baru !== tanda) { tanda = baru; teks = null; if (s && s.size <= 4096) { try { teks = fs.readFileSync(file, 'utf8'); } catch { teks = ''; } } else if (s) teks = ''; }
    }
    const { rem, keadaan } = uraiRem(teks, t); const kunci = `${rem.mode}|${rem.ai}|${rem.latar}|${rem.grup}`;
    if (kunci !== terakhir) { const awal = terakhir === null; terakhir = kunci; if (catat && !(awal && rem === BIASA)) { try { catat('rem.ikut', { mode: rem.mode, ai: rem.ai, latar: rem.latar, grup: rem.grup }); } catch { /* log tidak boleh menggagalkan layanan */ } } }
    return { ...rem, keadaan };
  }
  return { kini, bolehAi: ({ ditunggu = false } = {}) => { const { ai } = kini(); return ai === 'biasa' || (ai === 'hemat' && ditunggu === true); }, bolehLatar: () => kini().latar === 'jalan', grupDiam: () => kini().grup === 'diam' };
}
