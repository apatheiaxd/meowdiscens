// #52: tur panduan = data (tur.json), tanpa model. Hanya langkah `terbit: true` yang dikirim; yang lain menunggu tinjauan pemilik.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = () => process.env.APP_TUR_FILE || fileURLToPath(new URL('./tur.json', import.meta.url));
export const MAKS_AWAL = 5;
const ISI = ['id', 'halaman', 'judul', 'fungsi', 'cara', 'manfaat'];
export const semuaLangkah = () => { try { const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')); return { versi: Number(j.versi) || 1, langkah: (Array.isArray(j.langkah) ? j.langkah : []).filter((l) => l && ISI.every((k) => typeof l[k] === 'string' && l[k].trim())) }; } catch { return { versi: 1, langkah: [] }; } };
/** GET /v1/tur: {versi, langkah:[{id, halaman, versi, awal, judul, fungsi, cara, manfaat}]}; `awal` 1..5 = tur pertama, null = hanya lewat tombol "?". */
export function tur() {
  const { versi, langkah } = semuaLangkah(); let n = 0;
  const out = langkah.filter((l) => l.terbit === true).map((l) => ({ ...Object.fromEntries(ISI.map((k) => [k, l[k]])), versi: Number.isInteger(l.versi) ? l.versi : 1, awal: Number.isInteger(l.awal) ? l.awal : null }))
    .sort((a, b) => (a.awal ?? 99) - (b.awal ?? 99)).map((l) => (l.awal !== null && ++n > MAKS_AWAL ? { ...l, awal: null } : l));
  return { status: 200, body: { versi, langkah: out } };
}
