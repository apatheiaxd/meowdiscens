// SATU-SATUNYA tempat token disimpan. Kebijakan belum diputuskan pengelola (localStorage
// atau cookie httpOnly, masa berlaku): mengubahnya cukup di berkas ini.

import { namaSimpanan } from './alamat';

const KUNCI = `${namaSimpanan().kunci}.token`;

export function bacaToken(): string | null {
  try {
    return localStorage.getItem(KUNCI);
  } catch {
    return null;
  }
}

export function tulisToken(token: string | null): void {
  try {
    if (token === null) localStorage.removeItem(KUNCI);
    else localStorage.setItem(KUNCI, token);
  } catch {
    /* penyimpanan diblokir: sesi hanya hidup selama halaman terbuka */
  }
}
