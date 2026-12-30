import { useLangganan, useLayanan } from '../../inti/konteks';
import { kalimatAi } from '../pesan';

/** Satu baris tenang di halaman yang menunggu AI. Tidak tampil saat AI siap, dan tidak pernah mengunci tombol menulis atau menjawab. */
export function KeadaanAi() {
  useLangganan();
  const { api, penyinkron } = useLayanan();
  const kalimat = penyinkron.terhubung ? kalimatAi(api.ai) : null;
  return kalimat ? <p class="keadaan-ai" role="status">{kalimat}</p> : null;
}
