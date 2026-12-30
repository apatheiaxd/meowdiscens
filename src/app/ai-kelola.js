// Setelan AI dari konsol (Gerbang AI): dibaca dan diubah lewat jalur kelola. Berlaku di panggilan berikutnya, tanpa memulai ulang layanan.
import fs from 'node:fs';
import { atomicWrite } from '../bersama/fsx.js';
import { keadaan, pemakaian } from './ai/gerbang.js';
import { susunAi, ubahSetelan } from './ai/daftar.js';
import { pastikanSetelan, setelanFile } from './ai/tugas.js';

const isiBerkas = () => { try { return fs.readFileSync(setelanFile(), 'utf8'); } catch { return ''; } };
export const ringkasAi = (now) => ({ keadaan: keadaan(now), ...susunAi(isiBerkas(), pemakaian(now)) });
/** @returns {{ok:boolean, pesan:string, kode?:string}} */
export function tindakanAi(op, b) {
  pastikanSetelan(); const r = ubahSetelan(isiBerkas(), op, b); if (!r.ok) return r;
  atomicWrite(setelanFile(), JSON.stringify(r.isi, null, 1)); fs.chmodSync(setelanFile(), 0o600); return { ok: true, pesan: r.pesan };
}
