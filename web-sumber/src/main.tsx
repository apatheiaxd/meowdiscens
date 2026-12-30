import { render } from 'preact';
import './tampilan/tema.css';
import './tampilan/gaya.css';
import { diAlamatLama, pindahBilaKosong } from './inti/alamat';
import { KlienApiHttp } from './inti/api';
import { Aplikasi } from './tampilan/layar/aplikasi';
import { Gudang } from './inti/gudang';
import { Penyinkron } from './inti/penyinkron';
import { PenyimpananIdb, PenyimpananMemori } from './inti/simpan';
import { bacaToken, tulisToken } from './inti/token';

async function mulai(): Promise<void> {
  const akar = document.getElementById('app');
  if (!akar) return;
  const api = new KlienApiHttp('/v1');
  let gudang: Gudang;
  const simpanan = new PenyimpananIdb();
  try {
    gudang = await Gudang.buka(simpanan, bacaToken(), tulisToken);
  } catch {
    // Penyimpanan peramban tidak terbaca: jangan ditulisi dengan data kosong. Halaman ini memakai memori saja dan menyebutnya.
    gudang = await Gudang.buka(new PenyimpananMemori(), null, () => undefined);
    gudang.gagalSimpan = true;
  }
  const penyinkron = new Penyinkron(gudang, api);
  if (diAlamatLama()) pindahBilaKosong(gudang, penyinkron, () => simpanan.jumlahTitipan());
  // Mencegah peramban membuang kiriman yang belum sampai saat ruang penyimpanan menipis.
  void navigator.storage?.persist?.().catch(() => false);
  render(<Aplikasi layanan={{ gudang, penyinkron, api }} />, akar);
}

void mulai();
