import fs from 'node:fs';
import path from 'node:path';

export function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
export const readJson = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };

/**
 * Tautan di `letak` yang menunjuk `target`, untuk berkas soket yang pindah tempat (#113). Yang diganti hanya soket atau tautan; berkas biasa dan folder
 * tidak pernah disentuh. @returns {boolean} true bila tautannya sekarang menunjuk `target`
 */
export function tautkan(target, letak) {
  if (path.resolve(target) === path.resolve(letak)) return false;
  try { const s = fs.lstatSync(letak); if (!s.isSocket() && !s.isSymbolicLink()) return false; fs.unlinkSync(letak); } catch (e) { if (e.code !== 'ENOENT') return false; }
  try { fs.symlinkSync(path.relative(path.dirname(letak), target), letak); return true; } catch { return false; }
}
