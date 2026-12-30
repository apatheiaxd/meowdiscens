// Klien gateway Meowdiscens (#123): SATU-SATUNYA berkas yang memanggil model. Tipis dengan sengaja: gateway sudah mengalihkan antar penyedia, mendinginkan
// kunci, menghitung kuota, dan menegakkan JSON. Di sini hanya: urutan model pendek, satu batas waktu, pembatalan yang sampai ke gateway, arti tiap
// galat, dan kunci ulang (Idempotency-Key) supaya percobaan sesudah gangguan tidak dibayar dua kali. `node:http`, bukan fetch: lebih hemat memori.
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { extractJson } from '../../bersama/json.js';
import { kunciGateway, alamatGateway } from './kunci.js';
import { TUGAS, modelTugas } from './tugas.js';
import * as gerbang from './gerbang.js';
import { catat, akun as label } from './catat.js';

export const { GalatAI } = gerbang;
const MAKS_BALASAN = 2 * 1024 * 1024;
export const EKSTRA_PIKIR = 1536;   // model berpikir menghabiskan max_tokens untuk pikirannya; diberi jatah lebih sekali lalu diingat

/** Satu permintaan HTTP dengan satu batas waktu menyeluruh. Menolak dengan `kode`: waktu | batal | kode jaringan. */
export function kirimHttp({ url, kunci, badan, kepala = {}, batasMs, signal }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url); const data = Buffer.from(badan); let usai = false, jam = null;
    const tutup = (fn, v) => { if (usai) return; usai = true; clearTimeout(jam); signal?.removeEventListener('abort', batal); fn(v); };
    const galat = (kode) => tutup(reject, Object.assign(new Error(kode), { kode }));
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, Authorization: `Bearer ${kunci}`, ...kepala } }, (res) => {
      const bagian = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > MAKS_BALASAN) { galat('balasan-besar'); req.destroy(); } else bagian.push(c); });
      res.on('end', () => tutup(resolve, { status: res.statusCode, kepala: res.headers, teks: Buffer.concat(bagian).toString('utf8') }));
      res.on('error', (e) => galat(e.code || 'ECONNRESET'));
    });
    const batal = () => { galat('batal'); req.destroy(); };
    jam = setTimeout(() => { galat('waktu'); req.destroy(); }, batasMs);
    req.on('error', (e) => galat(e.code || 'jaringan'));
    if (signal?.aborted) return batal(); signal?.addEventListener('abort', batal, { once: true });
    req.end(data);
  });
}

/** Arti balasan bukan 200. `lanjut` = coba model berikutnya. Murni. */
export function golongkan({ status, kepala = {}, teks = '' }) {
  const t = String(teks).slice(0, 2000); const ra = Number(kepala['retry-after']); const pulihMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0; const salah = status === 400 || status === 422;
  if (status === 429) return /requests per minute/i.test(t) && /rate limit exceeded/i.test(t) ? { kelas: 'batas-gateway', lanjut: false, pulihMs: Math.min(pulihMs || 60_000, 60_000) } : { kelas: 'penuh', lanjut: true, pulihMs };
  if (status === 401 || status === 403) return { kelas: 'kunci', lanjut: false, pulihMs: 0 };
  if (status === 404 || (status === 503 && /no_providers_configured/i.test(t))) return { kelas: 'hilang', lanjut: true, pulihMs: 0 };
  if (salah && /response_format/i.test(t)) return { kelas: 'format', lanjut: true, pulihMs: 0 };
  if (salah && /routed providers rejected/i.test(t)) return { kelas: 'gangguan', lanjut: true, pulihMs: 0 };
  if (status === 413 || (salah && /context|too (long|large)|exceed/i.test(t))) return { kelas: 'kepanjangan', lanjut: true, pulihMs: 0 };
  if (salah) return { kelas: 'permintaan', lanjut: false, pulihMs: 0 };
  return { kelas: 'gangguan', lanjut: true, pulihMs };
}
/** Isi balasan 200. Isi kosong atau sama dengan jejak pikiran = tidak ada jawaban (gateway melipat pikiran ke `content`), kecuali isinya JSON sah. */
export function bacaIsi({ kepala = {}, teks }, { json = true } = {}) {
  let d; try { d = JSON.parse(teks); } catch { return { kelas: 'gangguan', lanjut: true }; }
  const c = d?.choices?.[0]; const isi = typeof c?.message?.content === 'string' ? c.message.content.trim() : ''; const pikir = String(c?.message?.reasoning_content ?? c?.message?.reasoning ?? '').trim();
  let j = null; if (json && isi) { try { j = extractJson(isi); } catch { /* dinilai di bawah */ } }
  if (!isi || (!j && pikir && pikir === isi)) return { kelas: 'habis-berpikir', lanjut: true };
  if (json && !j) return { kelas: 'bentuk', lanjut: true };
  const via = String(kepala['x-routed-via'] || ''); const lompat = Number(kepala['x-fallback-attempts']) || 0;
  return { kelas: 'ok', teks: isi, json: j, model: String(d.model || via.split('/').slice(1).join('/') || ''), penyedia: via.split('/')[0] || null, selesai: c?.finish_reason ?? null, lompat, masuk: d.usage?.prompt_tokens ?? null, keluar: d.usage?.completion_tokens ?? null };
}
const PUTUS = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);

/**
 * Tanya model untuk satu tugas. @param {string} tugas @param {{role:string,content:string}[]} pesan
 * @param {{uid?:string, nomor?:number, maksMs?:number, habis?:number, signal?:AbortSignal, json?:boolean, hindari?:string}} o hindari = model yang membuat bahannya: dicoba paling akhir, supaya pemeriksa bukan pembuatnya sendiri; habis = batas jam seluruh pekerjaan; nomor = urutan pekerjaan (sama selama pekerjaan itu belum selesai → jawaban lama diputar ulang gateway)
 * @returns {Promise<{teks:string, json:object|null, model:string, minta:string, penyedia:string|null}>} model = nama nyata dari gateway, minta = nama yang kita minta; atau melempar GalatAI
 */
export function tanya(tugas, pesan, { uid = null, nomor = 0, maksMs, habis: habisKerja = Infinity, signal, json = true, hindari = null } = {}) {
  const T = TUGAS[tugas]; const kunci = kunciGateway(); if (!kunci) return Promise.reject(new GalatAI('tanpa-kunci'));
  const jatahMs = Math.min(maksMs ?? T.maksMs, T.maksMs); const diminta = Date.now();
  return gerbang.antre(T.orang ? 'orang' : 'latar', async () => {
    const habis = Math.min((T.orang ? diminta : Date.now()) + jatahMs, habisKerja);                                       // orang menunggu sejak meminta; pekerjaan latar dihitung sejak gilirannya
    gerbang.cekPemutus(tugas); let akhir = { kelas: 'waktu', lanjut: false }, percobaan = 0, terakhir = null;
    for (const model of gerbang.calon(tugas, modelTugas(tugas)).sort((a, b) => (a === hindari) - (b === hindari))) {
      for (const sudah = new Set(); ;) {
        const sisa = habis - Date.now(); if (sisa < 1000) { akhir = { ...akhir, lanjut: false }; break; }
        await gerbang.slot(tugas, uid); const m = gerbang.sifat(model); terakhir = model;
        const badan = JSON.stringify({ model, messages: pesan, temperature: T.suhu, max_tokens: T.maksToken + (m.berpikir ? EKSTRA_PIKIR : 0), ...(json && !m.tanpaFormat ? { response_format: { type: 'json_object' } } : {}) });
        const kepala = { 'Idempotency-Key': crypto.createHash('sha256').update(`${uid ? label(uid) : '-'}|${tugas}|${nomor}|${badan}`).digest('hex'), 'X-FreeLLM-Cache': 'off' };
        const t0 = Date.now(); percobaan++;
        try { const r = await kirimHttp({ url: `${alamatGateway()}/chat/completions`, kunci, badan, kepala, batasMs: Math.min(T.batasMs, sisa), signal }); akhir = r.status === 200 ? bacaIsi(r, { json }) : golongkan(r); }
        catch (e) { akhir = e.kode === 'batal' ? { kelas: 'batal', lanjut: false } : e.kode === 'waktu' ? { kelas: 'waktu', lanjut: true } : PUTUS.has(e.kode) ? { kelas: 'putus', lanjut: false } : { kelas: 'gangguan', lanjut: true }; }
        catat('ai.panggil', { ...(uid ? { a: label(uid) } : {}), tugas, minta: model, ...(model === hindari ? { sendiri: true } : {}), model: akhir.model || null, penyedia: akhir.penyedia ?? null, kelas: akhir.kelas, ms: Date.now() - t0, percobaan, lompatan: akhir.lompat ?? 0, masuk: akhir.masuk ?? null, keluar: akhir.keluar ?? null, selesai: akhir.selesai ?? null });
        if (akhir.kelas === 'ok') { gerbang.berhasil(model, tugas); return { teks: akhir.teks, json: akhir.json, model: akhir.model || model, minta: model, penyedia: akhir.penyedia }; }
        const ulang = { 'habis-berpikir': { berpikir: true }, format: { tanpaFormat: true } }[akhir.kelas];
        if (ulang && !sudah.has(akhir.kelas)) { sudah.add(akhir.kelas); gerbang.ingat(model, ulang); continue; }                  // sekali di model yang sama, sifatnya diingat
        if (akhir.kelas !== 'batal') gerbang.gagalModel(model, tugas, akhir); break;
      }
      if (!akhir.lanjut) break;
    }
    if (!percobaan) throw new GalatAI('waktu');
    // Model terakhir boleh lama pulih; yang ditunggu adalah model yang paling cepat siap.
    const pulihMs = akhir.kelas === 'penuh' ? gerbang.siapLagiMs(tugas, modelTugas(tugas)) : akhir.pulihMs || 0;
    if (!['bentuk', 'permintaan', 'kepanjangan', 'batal', 'format'].includes(akhir.kelas)) gerbang.gagalGateway(tugas, { kelas: akhir.kelas, pulihMs });
    throw new GalatAI(akhir.kelas === 'format' ? 'permintaan' : akhir.kelas, { pulihMs, model: terakhir, dicoba: true });
  }, signal);
}
