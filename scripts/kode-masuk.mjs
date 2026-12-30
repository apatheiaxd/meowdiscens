#!/usr/bin/env node
// Tanpa pengirim pesan, kode masuk dibaca di terminal server. Biarkan menyala selama ada yang masuk.
import { drainOutbox } from '../src/app/outbox.js';

const cetak = () => drainOutbox({
  send: async (tujuan, teks) => console.log(`\nUntuk nomor berakhiran ${tujuan.split('@')[0].slice(-3)}:\n${teks}`),
  feedback: async (x) => console.log('\nUmpan balik:', x.teks),
});
console.log('Menunggu permintaan kode masuk… (Ctrl+C untuk berhenti)');
setInterval(cetak, 2000);
cetak();
