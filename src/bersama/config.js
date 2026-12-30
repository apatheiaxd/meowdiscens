// Jalur dan port. Semuanya bisa ditimpa lewat lingkungan.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
const AKAR = () => process.env.RUMAH_INDUK || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const JALUR = Object.freeze({
  induk: AKAR,
  cecilia: () => path.join(AKAR(), 'cecilia'),   // teman bicara AI: opsional dan tidak ikut di sini
  ceciliaSock: () => process.env.CECILIA_SOCKET || path.join(AKAR(), 'data', 'state', 'cecilia.sock'),
  port: Object.freeze({ gateway: () => num(process.env.GATEWAY_PORT, 3001), meowdiscens: () => num(process.env.APP_PORT, 3110) }),
});
