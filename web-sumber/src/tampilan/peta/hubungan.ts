// Tag di garis (#143): satu kata sampai satu frasa yang menyebut hubungan dua catatan, bukan penjelasannya. Dibaca dari kata tepat sebelum nama catatan lain
// disebut: "seperti paus" = Contoh, "bagian dari sel" = Bagian dari. Tanpa model AI. Tiap tag punya dua sebutan, dilihat dari tiap ujungnya (cara label
// berbalik di obsidian-labelled-links, Michael Naumov, MIT): dari Mamalia, Paus adalah "Contoh"; dari Paus, Mamalia dibaca "Termasuk".
// Dipakai server Cecilia dan Meowdiscens; disusun `skrip/susun-peta.mjs`.

/** [dari catatan yang menyebut, dari catatan yang disebut]. Nomor urutnya dipakai data peta: tambah di akhir, jangan menyisipkan. */
export const TAG: [string, string][] = [
  ['Terhubung dengan', 'Terhubung dengan'],
  ['Penjelasan tambahan', 'Dibahas di'],
  ['Contoh', 'Termasuk'],
  ['Termasuk', 'Contoh'],
  ['Bagian dari', 'Terdiri dari'],
  ['Terdiri dari', 'Bagian dari'],
  ['Berasal dari', 'Asal dari'],
  ['Terletak di', 'Tempat dari'],
  ['Ada di', 'Tempat dari'],
  ['Lahir di', 'Tempat lahir'],
  ['Wafat di', 'Tempat wafat'],
  ['Dibuat oleh', 'Membuat'],
  ['Dipimpin oleh', 'Memimpin'],
  ['Milik', 'Memiliki'],
  ['Memiliki', 'Milik'],
  ['Disebabkan oleh', 'Menyebabkan'],
  ['Menyebabkan', 'Disebabkan oleh'],
  ['Dipengaruhi oleh', 'Memengaruhi'],
  ['Memengaruhi', 'Dipengaruhi oleh'],
  ['Berbeda dengan', 'Berbeda dengan'],
  ['Mirip dengan', 'Mirip dengan'],
  ['Nama lain', 'Nama lain'],
  ['Dipakai untuk', 'Memakai'],
  ['Memakai', 'Dipakai untuk'],
  ['Berdasarkan', 'Dasar dari'],
  ['Berbatasan dengan', 'Berbatasan dengan'],
  ['Dalam bidang', 'Mencakup'],
  ['Pada masa', 'Masa dari'],
  ['Berperan sebagai', 'Peran dari'],
  ['Bekerja sama', 'Bekerja sama'],
];
const no = (nama: string) => TAG.findIndex(([a]) => a === nama);
export const BIASA = 0;
export const TAMBAHAN = no('Penjelasan tambahan');
export const TERDIRI = no('Terdiri dari');

const OLEH = '(?: langsung| utama| bersama)? oleh';
/** Isyarat di akhir kalimat yang sudah terbaca sebelum nama catatan. Yang pertama cocok dipakai, jadi yang khusus di atas yang umum. */
const ISYARAT: [string, RegExp][] = ([
  ['Berbeda dengan', '(?:berbeda|dibedakan|berlawanan|bertentangan|kontras|bertolak belakang)(?: \\S+)? (?:dengan|dari)|lawan dari|kebalikan(?: dari)?'],
  ['Mirip dengan', '(?:mirip|serupa|sama|setara|sejenis|identik|sinonim|sepadan) (?:dengan|seperti)|menyerupai'],
  ['Berbatasan dengan', 'berbatasan(?: \\S+)? dengan'],
  ['Pada masa', '(?:pada|selama|sejak|sepanjang|di)(?: masa| era| awal| akhir| zaman| periode| abad| pertengahan)+|selama|sejak|era|masa|zaman'],
  ['Lahir di', '(?:lahir|kelahiran|dilahirkan)(?: di| pada| dari)?(?: kota| desa| kabupaten| provinsi)?'],
  ['Wafat di', '(?:meninggal|wafat|tewas|dimakamkan)(?: dunia)?(?: di)(?: kota)?'],
  ['Disebabkan oleh', `(?:disebabkan|diakibatkan|dipicu|ditimbulkan|dihasilkan)${OLEH}|disebabkan|akibat(?: dari| adanya)?|karena adanya`],
  ['Menyebabkan', 'menyebabkan|mengakibatkan|memicu|menimbulkan|menghasilkan|berujung pada|berdampak pada|mengarah pada'],
  ['Dipengaruhi oleh', `(?:dipengaruhi|terpengaruh|terinspirasi|diilhami)(?:${OLEH}| dari)|pengaruh(?: dari)?`],
  ['Memengaruhi', 'memengaruhi|mempengaruhi'],
  ['Dibuat oleh', `(?:disutradarai|dikembangkan|diciptakan|dibuat|ditulis|diproduksi|didirikan|diterbitkan|dirancang|digagas|diperkenalkan|dirilis|dikemukakan|dibangun|dirumuskan|dipelopori|dibintangi|dinyanyikan|diusulkan|dicetuskan|disusun|ditemukan)${OLEH}|karya|ciptaan|buatan`],
  ['Dipimpin oleh', `(?:dipimpin|diketuai|dikepalai|diperintah|dikuasai|dilatih|dipegang)${OLEH}|di bawah(?: pimpinan| kepemimpinan| naungan| kekuasaan| pemerintahan)(?: presiden| raja| perdana menteri)?`],
  ['Milik', `(?:dimiliki|diakuisisi|dikelola|dioperasikan)${OLEH}|milik|kepunyaan|anak perusahaan(?: dari)?`],
  ['Nama lain', '(?:dikenal|disebut|dinamakan|dijuluki|disebut sebut)(?: \\S+)?(?: sebagai| dengan nama| dengan sebutan)|(?:juga|sering|biasa) disebut|bernama|dengan nama|nama lain(?:nya)?|alias|disingkat|singkatan dari|kependekan dari'],
  ['Contoh', 'seperti|misalnya|misal|contohnya|contoh(?: dari)?|antara lain|di antaranya|diantaranya|termasuk'],
  ['Bagian dari', '(?:bagian|anggota|cabang|subbidang|turunan|unsur|komponen|salah satu(?: \\S+)?|elemen|tahap)(?: \\S+)?(?: dari| dalam)|cabang(?: ilmu)?|anggota'],
  ['Terdiri dari', '(?:terdiri|tersusun|dibentuk|terbentuk) (?:dari|atas)|meliputi|mencakup|terbagi menjadi|dibagi menjadi|memuat|berisi|mengandung|melibatkan'],
  ['Memiliki', 'memiliki|mempunyai|menguasai'],
  ['Berasal dari', '(?:berasal|diturunkan|diambil|dipisahkan|diserap|diadaptasi|berakar|bermula|muncul) (?:dari|pada)(?: bahasa| kata| keluarga)?|asal(?: dari)?|diadaptasi dari|sejak dari'],
  ['Terletak di', '(?:terletak|berada|berlokasi|berbasis|bermarkas|berkantor|berpusat|ditemukan|tersebar|tinggal|menetap|hidup|berkembang|diadakan|berlangsung) (?:di|pada)(?: \\S+)?'],
  ['Berdasarkan', '(?:didasarkan|bergantung|mengacu|berpedoman|berlandaskan|bersandar)(?: pada)?|berdasarkan|menurut'],
  ['Dipakai untuk', '(?:digunakan|dipakai|berfungsi|dimanfaatkan|berguna|diterapkan|dirancang|berperan penting)(?: \\S+)? (?:untuk|dalam|pada|bagi)'],
  ['Memakai', 'menggunakan|memakai|memanfaatkan|menerapkan|dengan bantuan|berbahan|dengan menggunakan|penggunaan'],
  ['Bekerja sama', '(?:bekerja sama|bekerjasama|bergabung|berkolaborasi|bersekutu|bermitra) dengan|bersama(?: dengan)?'],
  ['Berperan sebagai', '(?:menjabat|berperan|bekerja|bertugas|berprofesi|terpilih|diangkat|dikenal|berfungsi|digunakan)(?: \\S+)? sebagai|menjadi seorang|sebagai(?: seorang| anggota)?|gelar'],
  ['Termasuk', '(?:adalah|merupakan|ialah)(?: seorang| sebuah| suatu| salah satu| sejenis| jenis| bentuk| satu)?|(?:sebuah|seorang|suatu|jenis|sejenis)|tergolong(?: dalam)?|diklasifikasikan sebagai'],
  ['Dalam bidang', '(?:dalam|di|pada)(?: konteks| bidang| dunia| ilmu| kajian| studi| tradisi| disiplin)+|bidang|konteks|ilmu'],
  ['Ada di', 'di(?: kota| wilayah| provinsi| negara| kabupaten| kawasan| pulau| daerah| universitas| tangga lagu)?'],
  ['Penjelasan tambahan', 'mengenai|tentang|membahas|terkait(?: dengan)?|berkaitan(?: \\S+)? dengan|konsep|teori|istilah|prinsip|definisi|pengertian|merujuk pada|berfokus pada|fokus pada|didefinisikan sebagai|berarti|artinya|menjelaskan|mempelajari|memahami|yaitu|yakni'],
] as [string, string][]).map(([t, r]) => [t, new RegExp(`(?:^| )(?:${r})$`)]);
const NOMOR = ISYARAT.map(([t]) => no(t));
/** Tag yang berlaku untuk seluruh deretan: "seperti A, B, dan C". */
const DERETAN = new Set(['Contoh', 'Terdiri dari', 'Termasuk', 'Bagian dari', 'Berbatasan dengan', 'Dibuat oleh', 'Memakai', 'Dalam bidang', 'Terletak di', 'Ada di', 'Memiliki', 'Berperan sebagai', 'Penjelasan tambahan'].map(no));

/** Tag dari kata-kata sebelum sebuah nama, dalam kalimat yang sama (huruf kecil, tanpa tanda baca). */
export function tagDari(sebelum: string): number {
  const s = sebelum.trim();
  if (!s) return BIASA;
  for (let i = 0; i < ISYARAT.length; i++) if (ISYARAT[i][1].test(s)) return NOMOR[i];
  return BIASA;
}

export interface Kata {
  kata: string[];
  /** Nomor kalimat tiap kata. */
  kalimat: Uint32Array;
  /** Ada koma atau garis miring tepat sebelum kata ini. */
  koma: Uint8Array;
}
/** Kata sebuah teks, sama dengan membuang tanda bacanya, tetapi batas kalimatnya diingat. */
export function pecahKata(teks: string): Kata {
  const t = teks.toLocaleLowerCase('id').normalize('NFKC');
  const kata: string[] = [], kalimat: number[] = [], koma: number[] = [];
  let k = 0, akhir = 0;
  for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) {
    const sela = t.slice(akhir, m.index);
    if (/[.!?;:\n]/.test(sela)) k++;
    kata.push(m[0]);
    kalimat.push(k);
    koma.push(/[,/]/.test(sela) ? 1 : 0);
    akhir = m.index + m[0].length;
  }
  return { kata, kalimat: Uint32Array.from(kalimat), koma: Uint8Array.from(koma) };
}

/** Membaca tag tiap nama yang disebut di satu teks, dari kiri ke kanan. */
export function pembaca(t: Kata): (mulai: number, panjang: number) => number {
  let kalimat = -1, deret = BIASA, akhir = -1;
  return (mulai, panjang) => {
    const k = t.kalimat[mulai];
    if (k !== kalimat) {
      kalimat = k;
      deret = BIASA;
      akhir = -1;
    }
    let a = mulai;
    while (a > 0 && mulai - a < 5 && t.kalimat[a - 1] === k && !t.koma[a]) a--;
    let tag = tagDari(t.kata.slice(a, mulai).join(' '));
    // "seperti A, B, dan C": B dan C mengikuti tag A bila yang memisahkan hanya koma, "dan", "atau", atau beberapa kata sesudah koma.
    const sambung = t.koma[mulai] === 1 || /^(dan|atau|serta|maupun|hingga)$/.test(t.kata[mulai - 1] ?? '');
    if (tag === BIASA && sambung && deret !== BIASA && mulai - akhir <= 8) tag = deret;
    if (DERETAN.has(tag)) {
      deret = tag;
      akhir = mulai + panjang;
    } else if (tag !== BIASA) deret = BIASA;
    return tag;
  };
}

/** Dari beberapa kali disebut, tag yang paling berarti: yang bukan "Terhubung dengan" dan bukan yang umum. */
const UMUM = new Set([BIASA, no('Penjelasan tambahan'), no('Dalam bidang'), no('Pada masa')]);
export const lebihBerarti = (lama: number, baru: number): number => (lama === BIASA || (UMUM.has(lama) && !UMUM.has(baru)) ? baru : lama);
