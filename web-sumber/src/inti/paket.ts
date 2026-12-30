// Paket Learning List: server atau Cecilia menaruh paket di
// Inbox; pengguna menekan tombol konfirmasi dan seluruh isinya ditambahkan.
//
// Format standar, satu butir per baris:
//   N. pelajari <judul> (deskripsi: <deskripsi>; bidang: <b1>, <b2>)
// Kata "pelajari" di depan judul dibuang; deskripsi disimpan.

export interface ButirPaket {
  /** Nomor barisnya; bersama id paket menjadi tanda topik ini saat dilaporkan (#102). */
  no: number;
  judul: string;
  deskripsi: string;
  bidang: string[];
}

export interface HasilBaca {
  butir: ButirPaket[];
  /** Baris berisi yang tidak cocok format (dilewati, tidak menggagalkan paket). */
  dilewati: number;
}

const NOMOR = /^\s*(\d+)\s*[.)]\s*(.*)$/u;
const EKOR = /^(.*?)\s*\(\s*deskripsi:\s*(.*?)\s*;\s*bidang:\s*(.*?)\s*\)\s*$/iu;
const PELAJARI = /^pelajari\s+(?:tentang\s+)?/iu;
// Karakter kontrol (mis. NUL yang terselip di berkas) dibuang: server menolaknya.
// eslint-disable-next-line no-control-regex
const KONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
const SPASI = /[ \t]{2,}/g;

export function bacaLearningList(teks: string): HasilBaca {
  const butir: ButirPaket[] = [];
  let dilewati = 0;
  for (const mentah of teks.split(/\r\n|\n|\r/u)) {
    const baris = mentah.replace('﻿', '').replace(KONTROL, ' ').replace(SPASI, ' ').trim();
    if (baris === '') continue;
    const m = NOMOR.exec(baris);
    if (!m) {
      dilewati++;
      continue;
    }
    const isi = m[2].trim();
    const e = EKOR.exec(isi);
    const judul = (e ? e[1] : isi).replace(PELAJARI, '').trim();
    if (judul === '') {
      dilewati++;
      continue;
    }
    butir.push({
      no: Number(m[1]),
      judul,
      deskripsi: e ? e[2].trim() : '',
      bidang: e
        ? e[3]
            .split(',')
            .map((b) => b.trim())
            .filter((b) => b !== '')
        : [],
    });
  }
  return { butir, dilewati };
}
