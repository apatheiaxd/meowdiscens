// Tab kedua di peramban yang sama (O4). Tab pertama memegang satu kunci selama hidup; tab lain tahu ia bukan yang pertama.
// Kirimannya tetap aman (disimpan per butir dan dikirim bergiliran); ini hanya supaya pengguna tidak bingung melihat dua tampilan.

type Beri = (tabLain: boolean) => void;
const NAMA = 'meowdiscens-tab';

/** Mengembalikan fungsi untuk berhenti menjaga. */
export function jagaTab(beri: Beri): () => void {
  const l = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!l) return () => undefined;
  let lepas: () => void = () => undefined;
  let berhenti = false;
  const tahan = () => (berhenti ? undefined : new Promise<void>((r) => (lepas = r)));
  const tunggu = new AbortController();
  void l
    .request(NAMA, { ifAvailable: true }, (k) => {
      if (k) return tahan();
      beri(true);
      void l
        .request(NAMA, { signal: tunggu.signal }, () => {
          beri(false);
          return tahan();
        })
        .catch(() => undefined);
      return undefined;
    })
    .catch(() => undefined);
  return () => {
    berhenti = true;
    tunggu.abort();
    lepas();
  };
}
