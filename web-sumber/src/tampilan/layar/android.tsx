import { useEffect, useState } from 'preact/hooks';
import { ambilRilisAndroid, type RilisAndroid } from '../../inti/rilis';

export function TombolAndroid() {
  const [r, setR] = useState<RilisAndroid | null>(null);

  useEffect(() => {
    let hidup = true;
    void ambilRilisAndroid().then((x) => hidup && setR(x));
    return () => {
      hidup = false;
    };
  }, []);

  if (!r) return null;

  const mb = r.ukuran > 0 ? `, ${(r.ukuran / 1048576).toFixed(1)} MB` : '';

  return (
    <div class="android">
      <a class="tombol utama" href={r.url} download>
        Install aplikasi Android
      </a>
      <p class="redup">
        Versi {r.versi}
        {mb}. Setelah terunduh, buka berkasnya dan izinkan pemasangan dari sumber ini.
      </p>
    </div>
  );
}
