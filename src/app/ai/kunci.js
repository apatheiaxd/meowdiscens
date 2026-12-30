// Kunci gateway milik Meowdiscens (#123). Dibaca dari kredensial systemd (LoadCredential=gateway:…; $CREDENTIALS_DIRECTORY, di memori khusus layanan)
// atau dari berkas AI_KUNCI_FILE (tes, pengembangan). SENGAJA tidak dari nilai variabel lingkungan: itu turun ke proses anak dan terbaca di /proc.
// Belum ada kunci = null: layanan tetap hidup, pekerjaan AI menunggu, /v1/health menyebut "tanpa_kunci". Isi kunci tidak pernah dicatat.
import fs from 'node:fs';
import path from 'node:path';
import { JALUR } from '../../bersama/config.js';

const calon = () => [process.env.CREDENTIALS_DIRECTORY && path.join(process.env.CREDENTIALS_DIRECTORY, 'gateway'), process.env.AI_KUNCI_FILE].filter(Boolean);
export function kunciGateway() {
  for (const f of calon()) { try { const k = fs.readFileSync(f, 'utf8').trim(); if (/^[\x21-\x7e]{8,400}$/.test(k)) return k; } catch { /* belum dipasang */ } }
  return null;
}
export const alamatGateway = () => String(process.env.AI_GATEWAY_URL || `http://127.0.0.1:${JALUR.port.gateway()}/v1`).replace(/\/+$/, '');
