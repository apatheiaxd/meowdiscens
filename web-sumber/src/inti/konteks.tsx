import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { KlienApi } from './api';
import type { Gudang } from './gudang';
import type { Penyinkron } from './penyinkron';
import { jagaTab } from './tab';

export interface Layanan {
  gudang: Gudang;
  penyinkron: Penyinkron;
  api: KlienApi;
}

export const KonteksLayanan = createContext<Layanan | null>(null);

export function useLayanan(): Layanan {
  const l = useContext(KonteksLayanan);
  if (!l) throw new Error('Layanan belum tersedia');
  return l;
}

/** Menggambar ulang komponen tiap gudang atau penyinkron berubah. */
export function useLangganan(): void {
  const { gudang, penyinkron } = useLayanan();
  const [, setN] = useState(0);
  useEffect(() => {
    const naik = () => setN((n) => n + 1);
    const a = gudang.langgan(naik);
    const b = penyinkron.langgan(naik);
    return () => {
      a();
      b();
    };
  }, [gudang, penyinkron]);
}

/** true bila Meowdiscens juga terbuka di tab lain peramban ini (O4). */
export function useTabLain(): boolean {
  const [lain, setLain] = useState(tabLain);
  useEffect(() => {
    pendengarTab.add(setLain);
    if (!dijaga) {
      dijaga = true; // selama halaman terbuka
      jagaTab((x) => {
        tabLain = x;
        for (const f of [...pendengarTab]) f(x);
      });
    }
    setLain(tabLain);
    return () => {
      pendengarTab.delete(setLain);
    };
  }, []);
  return lain;
}
let tabLain = false;
let dijaga = false;
const pendengarTab = new Set<(x: boolean) => void>();
