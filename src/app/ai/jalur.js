// Saklar per tugas (#123). Bentuk jawabannya sama dengan klien pintu lama ({ok:true, body} | {ok:false, tunda, kode}), ditambah sebab, supaya pekerja tidak
// perlu tahu siapa yang mengerjakan. keputusan desain: bawaan `sendiri`; bila kunci belum ada atau gateway mati pekerjaan DITUNDA, tidak pernah
// beralih sendiri ke Cecilia. `pintu` hanya jalan mundur yang dinyalakan tangan di state/ai.json.
import fs from 'node:fs';
import { callCecilia, socketPath } from '../cecilia.js';
import { userDb } from '../sync.js';
import { GalatAI, keadaan, sudahBanding, catatBanding, catatMutu } from './gerbang.js';
import { TUGAS, jalurTugas } from './tugas.js';
import { catat, ringkasGalat, akun as label, perluCatat } from './catat.js';
import { kunciGateway } from './kunci.js';
import { BERVERSI } from './prompt.js';
import { kutipanIstilah } from './telusur.js';
import * as K from './kerja.js';

export const BANDING_MAKS = 10;
const TANPA_PINTU = new Set(['adiksimba']);                                                                                                               // tidak ada padanannya di Cecilia: selalu dikerjakan sendiri
const SEBAB = { kepanjangan: 'bahan', permintaan: 'bahan', bentuk: 'bentuk', program: 'bentuk', jatah: 'jatah', 'jatah-akun': 'jatah', mati: 'mati', rem: 'rem' };   // selain ini: gateway
const SEMUA = new Set(['pemutus', 'tanpa-kunci', 'putus', 'kunci', 'batas-gateway', 'jatah', 'rem']);                                                       // mengenai semua akun: putaran berhenti
/** Rute pintu lama → tugas. null = bukan pekerjaan AI (mis. /ringkasan, satu-satunya yang tetap milik Cecilia). */
export function tugasRute(p, b = {}) {
  if (p === '/butir') return b.tipe === 'kuis' ? 'kuis' : 'esai';
  return { '/adiksimba': 'adiksimba', '/susun': 'susun', '/nilai': 'nilai', '/manual': 'manual', '/debat/giliran': 'debat', '/debat/ringkasan': 'debat' }[p] || null;
}
const KERJA = { '/susun': K.susun, '/butir': (b, c) => (b.tipe === 'kuis' ? K.kuis(b, c) : K.esai(b, c)), '/adiksimba': K.adiksimba, '/nilai': K.nilai, '/manual': K.manual, '/debat/giliran': K.debat, '/debat/ringkasan': K.ringkas };

// Nomor pekerjaan: naik hanya sesudah gateway menjawab. Pekerjaan yang diulang karena gangguan memakai nomor yang sama → permintaan identik → gateway memutar
// ulang jawaban yang sudah jadi. Pekerjaan berikutnya dengan bahan yang sama bernomor lain → jawaban baru, bukan salinan yang kemarin ditolak.
const bacaNomor = (db) => { try { return JSON.parse(db.prepare("SELECT v FROM meta WHERE k = 'ai_nomor'").get()?.v || '{}'); } catch { return {}; } };
function naikNomor(db, t) { const n = bacaNomor(db); n[t] = (n[t] || 0) + 1; db.prepare("INSERT INTO meta(k, v) VALUES ('ai_nomor', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(JSON.stringify(n)); }

const jumlah = (b) => (b?.butir ? b.butir.length + (b.terjawab?.length || 0) : null) ?? b?.catatan?.length ?? b?.topik?.length ?? (b?.status === 'ok' || b?.teks || b?.ringkasan ? 1 : 0);
async function sendiri(tugas, rute, body, { timeoutMs, signal } = {}) {
  const db = userDb(body.uid); const t0 = Date.now(); const a = label(body.uid);
  try {
    const out = await KERJA[rute](body, { uid: body.uid, nomor: bacaNomor(db)[tugas] || 0, maksMs: timeoutMs, habis: t0 + TUGAS[tugas].totalMs, signal, telusur: (t) => kutipanIstilah(db, t) }); naikNomor(db, tugas); if (BERVERSI[tugas] && out.versi) catatMutu(out.versi, jumlah(out), out.ditolak);
    catat('ai.kerja', { a, tugas, status: out.status || 'ok', n: jumlah(out), ditolak: out.ditolak, alasan: out.alasan, ms: Date.now() - t0, model: out.model, versi: out.versi, perbaikan: out.perbaikan });
    return { ok: true, body: out };
  } catch (e) {
    const g = e instanceof GalatAI ? e : new GalatAI('program', { dicoba: true }); if (!(e instanceof GalatAI)) catat('ai.galat', { tugas, err: ringkasGalat(e) });
    const sebab = SEBAB[g.kelas] || 'gateway'; if (sebab === 'bahan' || sebab === 'bentuk') naikNomor(db, tugas);
    if (g.dicoba || perluCatat(g.kelas, tugas)) catat('ai.kerja', { a, tugas, status: 'gagal', sebab, kelas: g.kelas, ms: Date.now() - t0, model: g.model });
    return { ok: false, tunda: ['gateway', 'jatah', 'rem'].includes(sebab), kode: g.kelas, sebab, dicoba: g.dicoba, pulihMs: g.pulihMs, semua: SEMUA.has(g.kelas) || (g.kelas === 'penuh' && !g.dicoba) };
  }
}
/** Pintu lama menjawab 200 walau modelnya gagal; di sini diubah menjadi "tunda" supaya tidak lagi dihitung sebagai kesalahan catatan (A2, A3, A8). */
const modelGagal = (b) => b?.alasan === 'model-gagal' || (!!b?.ditolak?.['model-gagal'] && !jumlah(b));
async function lewatPintu(rute, body, { timeoutMs } = {}) {
  const x = await callCecilia(rute, body, { timeoutMs });
  if (x.ok) return modelGagal(x.body) ? { ok: false, tunda: true, kode: 'model-gagal', sebab: 'gateway', dicoba: true, semua: false } : x;
  return x.tunda ? { ...x, sebab: 'gateway', dicoba: x.kode === 'timeout', semua: x.kode !== 'timeout' } : { ...x, sebab: 'bahan', dicoba: true, semua: false };
}

/** Pengganti `callCecilia` untuk semua pekerja. */
export async function panggil(rute, body, opsi = {}) {
  const tugas = tugasRute(rute, body); if (!tugas) return callCecilia(rute, body, opsi);
  const j = jalurTugas(tugas); if (j === 'mati') return { ok: false, tunda: true, kode: 'dimatikan', sebab: 'mati', dicoba: false, semua: false };
  if (j === 'sendiri' || TANPA_PINTU.has(tugas)) return sendiri(tugas, rute, body, opsi);
  const lama = await lewatPintu(rute, body, opsi);
  if (j === 'banding' && lama.ok && sudahBanding(tugas) < BANDING_MAKS && kunciGateway()) {                        // hasil lama yang dipakai; yang baru hanya diukur, tanpa isi
    const t0 = Date.now(); catatBanding(tugas); const baru = await sendiri(tugas, rute, body, { ...opsi });
    catat('ai.banding', { tugas, lama: { n: jumlah(lama.body), ditolak: lama.body.ditolak, status: lama.body.status }, baru: baru.ok ? { n: jumlah(baru.body), ditolak: baru.body.ditolak, status: baru.body.status, ms: Date.now() - t0 } : { kode: baru.kode, ms: Date.now() - t0 } });
  }
  return lama;
}
/** Lawan debat bisa dimulai sekarang? Mengikuti jalur debat yang berlaku. */
export function lawanSiap() { const j = jalurTugas('debat'); return j === 'mati' ? false : j === 'sendiri' ? keadaan() === 'siap' : fs.existsSync(socketPath()); }
