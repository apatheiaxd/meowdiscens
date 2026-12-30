// Pagar kode AI Meowdiscens (#123; asalnya pagar Cecilia, RANCANGAN 116 C). Murni, tanpa I/O. Yang dijaga kode hanya hal mekanis: bukti dan sumber benar
// ada, angka/singkatan/nama tidak dikarang, bentuk sah, dan (baru, temuan A1) isi lama tidak HILANG. Penilaian makna milik model.
const STOP = new Set(('yang dengan untuk dari pada dalam adalah akan atau juga karena sebagai tidak bukan sudah belum bisa dapat ' +
  'harus lebih sangat secara kepada oleh agar supaya tetapi namun jika maka saat ketika setelah sebelum antara tentang seperti ' +
  'hanya masih pernah semua setiap beberapa banyak sedikit sendiri itu ini mereka kami kita kamu saya anda dia apa bagaimana ' +
  'mengapa kapan dimana mana siapa berapa jelaskan sebutkan tuliskan menurut catatan kamu').split(/\s+/));

/** Normalkan untuk pencocokan: NFC, huruf kecil, tanda baca jadi spasi, spasi tunggal, diapit spasi. */
export const normal = (s) => ` ${String(s ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}.,]+/gu, ' ').replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim()} `;
export const kalimat = (s) => String(s ?? '').split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);

/** Fakta yang bisa diperiksa beserta kelasnya: angka, singkatan (huruf besar), nama (kapital di tengah kalimat). */
export function faktaKelas(teks) {
  const out = new Map(); const tambah = (f, k) => { if (!out.has(f)) out.set(f, k); };
  for (const m of String(teks ?? '').matchAll(/\d+(?:[.,]\d+)*/g)) tambah(m[0].replace(/,/g, '.'), 'angka');
  for (const kal of kalimat(teks)) {
    const kata = kal.split(/\s+/);
    kata.forEach((w, i) => { const c = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); if (!c) return;
      if (/^\p{Lu}{2,}$/u.test(c)) return tambah(c.toLowerCase(), 'singkatan');
      if (i > 0 && /^\p{Lu}\p{Ll}+/u.test(c) && !/[:\-]$/.test(kata[i - 1])) tambah(c.toLowerCase(), 'nama'); });
  }
  return out;
}
const sumberNormal = (s) => normal(s).replace(/(\d),(\d)/g, '$1.$2');
/** Fakta di `out` yang tidak ada di `src`. */
export function faktaAsing(out, src) { const n = sumberNormal(src); return [...faktaKelas(out)].filter(([f]) => !n.includes(` ${f} `)).map(([f, kelas]) => ({ f, kelas })); }

/** Kata isi (≥ 4 huruf, bukan kata tugas). */
export const kataIsi = (s) => normal(s).trim().split(' ').filter((w) => w.length >= 4 && /\p{L}/u.test(w) && !STOP.has(w));
/** Bagian kata isi `a` yang juga ada di `b` (0..1); akhiran longgar. Tanpa kata isi = 1. */
export const KATA_BERMAKNA_MIN = 3;
/** Tulisan yang bisa ditanyakan atau dijadikan jawaban: minimal tiga kata isi yang berbeda. Fakta sependek "Entropi mengukur ketidakteraturan" tetap ikut. */
export const layakSoal = (teks) => new Set(kataIsi(teks)).size >= KATA_BERMAKNA_MIN;
export function padan(a, b) {
  const wa = kataIsi(a); if (!wa.length) return 1; const nb = normal(b);
  return wa.filter((w) => nb.includes(` ${w} `) || nb.includes(` ${w.slice(0, Math.max(4, w.length - 3))}`)).length / wa.length;
}

// ---------- pencocok kata dasar (#80): "dihasilkan" = "menghasilkan" ----------
// Tanpa kamus (kamus Sastrawi berlisensi nonkomersial): dua kata seakar bila salah satu bentuk dasarnya sama. Hanya untuk membandingkan, tidak mengubah teks.
const AWALAN = [[/^(?:meny|peny)/, 's'], [/^(?:meng|peng)/, 'k'], [/^(?:mem|pem)/, 'p'], [/^(?:men|pen)/, 't'], [/^(?:di|ke|se|ber|ter|per|me|pe)/, '']]; const AKHIRAN = /(?:kannya|annya|inya|kan|nya|lah|kah|an|i)$/;
export function bentukDasar(w) {
  const s = new Set([w]); let antre = [w];
  for (let n = 0; n < 2; n++) { const baru = []; for (const x of antre) for (const [re, luluh] of AWALAN) if (re.test(x)) { const b = x.replace(re, ''); if (b.length >= 3) baru.push(b); if (luluh && b.length >= 3) baru.push(luluh + b); } antre = baru.filter((x) => x.length >= 4 && !s.has(x)); antre.forEach((x) => s.add(x)); }
  for (const x of [...s]) { const b = x.replace(AKHIRAN, ''); if (b.length >= 4) s.add(b); } return s;
}
/** Bagian kata isi `a` yang seakar dengan kata di `b` (0..1). Jawaban tanpa kata isi ("6", "ATP"): semua katanya harus ada di `b`. */
export function padanAkar(a, b) {
  const nb = sumberNormal(b); const wa = kataIsi(a); if (!wa.length) { const t = sumberNormal(a).trim().split(' ').filter(Boolean); return t.length && t.every((x) => nb.includes(` ${x} `)) ? 1 : 0; }
  let dasarB = null; const ada = (w) => { dasarB ||= new Set(kataIsi(b).flatMap((x) => [...bentukDasar(x)])); return [...bentukDasar(w)].some((x) => dasarB.has(x)); };
  return wa.filter((w) => nb.includes(` ${w} `) || ada(w)).length / wa.length;
}
/** Kutipan disalin dari sumber: sama persis (tanda baca dan spasi diabaikan), atau salinan yang nyaris persis (≥ 90% kata isi, tanpa angka atau nama baru). */
export function kutipanSah(kutipan, src) { const k = sumberNormal(kutipan).trim(); if (!k) return false; return sumberNormal(src).includes(` ${k} `) || (kataIsi(kutipan).length >= 3 && padan(kutipan, src) >= 0.9 && !faktaAsing(kutipan, src).length); }

export const RULES = Object.freeze({ judulMax: 120, judulPadan: 0.5, panjangRasio: 1.1, panjangSlack: 40, kalimatPadan: 0.5, kunciPadan: 0.6, buktiPadan: 0.8, catatanMax: 600, pilihanMax: 120, cakupanRaw: 0.5, cakupanLama: 0.8 });
const TOLAK = (alasan, rinci = '') => ({ ok: false, alasan, rinci: String(rinci).slice(0, 160) });
const asingRinci = (a) => a.slice(0, 5).map((x) => x.f).join(', ');

/** Teks rapi sah? Tidak lebih panjang dari bahannya, tanpa fakta asing, tiap kalimat punya padanan. */
export function cekRapi(teks, src) {
  const o = String(teks ?? '').trim(); if (!o) return TOLAK('kosong');
  if (o.length > src.length * RULES.panjangRasio + RULES.panjangSlack) return TOLAK('terlalu-panjang');
  const a = faktaAsing(o, src); if (a.length) return TOLAK('fakta-asing', asingRinci(a));
  const k = kalimat(o).find((x) => padan(x, src) < RULES.kalimatPadan); if (k) return TOLAK('kalimat-asing', k);
  return { ok: true };
}
/** Satu catatan Polished: judul dan teks hanya dari sumbernya (ditambah teks catatan lama bila dilebur). */
export function cekCatatan({ judul, teks }, src) {
  const r = cekRapi(teks, src); if (!r.ok) return r; const j = String(judul ?? '').trim();
  if (!j || j.length > RULES.judulMax) return TOLAK('judul');
  if (faktaAsing(j, src).length || padan(j, src) < RULES.judulPadan) return TOLAK('judul-asing', j);
  return { ok: true };
}
/**
 * Isi catatan lama yang HILANG sesudah dilebur (A1): semua angka, singkatan, dan nama wajib ada, dan ≥ 80% kata isinya. null = tidak ada yang hilang.
 * Pagar lama hanya memeriksa tambahan, jadi ringkasan satu kalimat dari catatan panjang dulu lolos.
 */
export function kehilangan(lama, baru) {
  const n = sumberNormal(baru); if ([...faktaKelas(lama).keys()].some((f) => !n.includes(` ${f} `))) return 'isi-lama-hilang';
  return padan(lama, baru) < RULES.cakupanLama ? 'isi-lama-hilang' : null;
}

/** Catatan asal sebuah soal: label yang disebut bila kutipannya memang di sana; bila tidak, catatan yang memuat kutipan itu. [] = kutipan karangan. */
export function sumberKutipan(kutipan, jejak, isi) { const benar = jejak.filter((id) => isi.has(id) && kutipanSah(kutipan, isi.get(id))); return benar.length ? benar : [...isi].filter(([, t]) => kutipanSah(kutipan, t)).map(([id]) => id).slice(0, 1); }
// ---------- mutu soal (#80, 24 Des): kembar, bisa ditebak, bukan jenisnya ----------
const BENTUK_TANYA = new Set(('apa apakah yang dimaksud maksud definisi didefinisikan mendefinisikan pengertian arti artinya istilah adalah ialah yaitu merupakan disebut jelaskan sebutkan tuliskan dengan dari dalam pada untuk oleh atau dan ' +
  'sebuah suatu manakah tersebut berikut ini itu paling tepat benar tentang secara saja kamu menurut').split(' '));
/** Kata yang mengubah apa yang ditanyakan: "Apa itu X" dan "Mengapa X" bukan soal yang sama walau kata bendanya sama. */
const ARAH_TANYA = /^(?:mengapa|bagaimana|kapan|siapa|berapa|dimana|mana|fungsi\w*|tujuan\w*|manfaat\w*|contoh\w*|perbedaan|beda\w*|syarat\w*|penyebab\w*|sebab|akibat\w*|dampak\w*|ciri\w*|jenis|langkah\w*|cara\w*|kelebihan\w*|kekurangan\w*|kelemahan\w*|tidak|bukan)$/;
/** Inti pertanyaan: kata isinya tanpa kata pembentuk definisi, kata arahnya, dan angkanya. Murni. */
export function intiTanya(s) {
  const w = String(s ?? '').normalize('NFC').toLowerCase().replace(/\bjenis\s+apa\b/g, ' ').replace(/\bkenapa\b/g, 'mengapa').replace(/\bdi\s+mana\b/g, 'dimana').replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter((x) => x && (x.length >= 3 || /\d/.test(x)) && !BENTUK_TANYA.has(x));
  return { kata: new Set(w), arah: w.filter((x) => ARAH_TANYA.test(x)).sort().join(' '), angka: w.filter((x) => /\d/.test(x)).sort().join(' ') };
}
export const SOAL_SAMA = 0.8;
/** Dua pertanyaan menanyakan hal yang sama: arah dan angkanya sama, dan ≥ 80% kata intinya sama. Menerima teks atau hasil `intiTanya`. */
export function soalSama(a, b, ambang = SOAL_SAMA) {
  const A = typeof a === 'string' ? intiTanya(a) : a, X = typeof b === 'string' ? intiTanya(b) : b; if (!A.kata.size || !X.kata.size || A.arah !== X.arah || A.angka !== X.angka) return false;
  let i = 0; for (const w of A.kata) if (X.kata.has(w)) i++; return i / (A.kata.size + X.kata.size - i) >= ambang;
}
const UMUM_TANYA = new Set('terjadi berlangsung cara proses bisa dapat disebut dilakukan dianggap menjadi digunakan dipakai'.split(' '));
/** Bahan pembanding satu soal uraian: pokok pertanyaannya dan isi jawabannya, dalam bentuk kata dasar. */
export function pokokUraian(teks, kunci) {
  const q = intiTanya(teks); const akar = (l) => l.map((w) => [...bentukDasar(w)]); const t = akar([...q.kata].filter((w) => !ARAH_TANYA.test(w) && !UMUM_TANYA.has(w))), k = akar([...new Set(kataIsi(kunci))]);
  return { arah: q.arah, angka: q.angka, t, k, T: new Set(t.flat()), K: new Set(k.flat()) };
}
/** Dua soal uraian menanyakan hal yang sama walau kalimatnya lain: jawabannya sama dan pokoknya tidak berbeda ("Apa itu Rhizopus?" dan "Apa itu ragi Rhizopus?"). */
export function uraianSama(a, b) {
  if (a.arah !== b.arah || a.angka !== b.angka || !a.k.length || !b.k.length) return false; const kena = (l, ...S) => l.filter((w) => w.some((x) => S.some((s) => s.has(x)))).length;
  if (kena(a.k, b.K) / a.k.length < SOAL_SAMA || kena(b.k, a.K) / b.k.length < SOAL_SAMA) return false; return kena(a.t, b.T, b.K) === a.t.length || kena(b.t, a.T, a.K) === b.t.length;
}
/** Kata yang ditulis model terbelah ("sec ara") disatukan lagi bila gabungannya ada di sumber dan pecahannya tidak. */
export function satukanKata(teks, src) {
  const ada = new Set(normal(src).trim().split(' ')); const n = (x) => normal(x).trim(); const w = String(teks ?? '').split(' '), out = [];
  for (let i = 0; i < w.length; i++) { const b = w[i + 1]; if (b && ada.has(n(w[i] + b)) && !(ada.has(n(w[i])) && ada.has(n(b)))) { out.push(w[i] + b); i++; } else out.push(w[i]); } return out.join(' ');
}
const DEFINISI = /^\s*(?:apa(?:kah)?\s+(?:itu\b|yang\s+(?:dimaksud|disebut)\b|(?:definisi|pengertian|arti|makna|istilah)\b)|(?:jelaskan|sebutkan|tuliskan)\s+(?:apa\s+(?:itu|yang\s+dimaksud)|(?:definisi|pengertian|arti)\b)|istilah\s+apa\b)|\b(?:didefinisikan|definisi\s+dari|disebut\s+(?:apa|dengan\s+istilah))\b/i;
export const soalDefinisi = (t) => DEFINISI.test(String(t ?? ''));
const JENIS_DEFINISI = new Set(['recall', 'pemahaman_konsep']);
/**
 * Kelemahan yang membuat soal bisa dijawab tanpa tahu isinya. Bukan alasan membuang: soalnya diminta diganti sekali, dan bila gantinya tidak ada, soal aslinya
 * tetap dipakai. Aturannya dari SAQUET (longest_answer_correct: pengecoh terpanjang < 75% jawaban benar; word_repeats_in_stem_and_correct_answer).
 */
export function kelemahanSoal({ teks, jenis = 'recall', benar = null, pengecoh = [] }) {
  if (!JENIS_DEFINISI.has(jenis) && soalDefinisi(teks)) return TOLAK('bukan-jenisnya', `yang diminta jenis ${jenis.replace(/_/g, ' ')}, bukan menanyakan definisi`);
  if (benar === null) return { ok: true }; const b = rapat(benar);
  if (b.split(' ').length >= 4 && Math.max(...pengecoh.map((x) => rapat(x).length)) < b.length * 0.75) return TOLAK('kunci-terpanjang', 'jawaban benar jauh lebih panjang dari pengecohnya; samakan panjang keempat pilihan');
  const tanya = new Set(kataIsi(teks)); const petunjuk = kataIsi(benar).find((w) => tanya.has(w) && !pengecoh.some((x) => kataIsi(x).includes(w)));
  return petunjuk ? TOLAK('petunjuk-kata', `kata "${petunjuk}" di pertanyaan hanya muncul di jawaban benar`) : { ok: true };
}
const rapat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Pertanyaan sah (#80): berdiri sendiri, angka/singkatan/nama hanya dari catatannya, dan tidak membocorkan jawabannya. Kemiripan kata dengan catatan TIDAK
 *  lagi disyaratkan: itu menolak kalimat yang hanya berbeda pilihan katanya; maknanya diuji pemeriksa yang tidak melihat kunci. */
export function cekPertanyaan(teks, src, jawaban = '') {
  if (!teks) return TOLAK('kosong'); if (menyebutCatatan(teks)) return TOLAK('menyebut-catatan', 'tanyakan isinya, jangan menyebut catatan, label, atau nomornya'); if (menyebutPenulis(teks, src)) return TOLAK('menyebut-catatan', 'tanyakan isinya, bukan apa yang ditulis penulis atau pengguna'); const a = faktaAsing(teks, src); if (a.length) return TOLAK('fakta-asing', asingRinci(a));
  const j = normal(jawaban).trim(); return (j.split(' ').length >= 2 || kataIsi(jawaban).length) && normal(teks).includes(` ${j} `) ? TOLAK('jawaban-bocor', 'pertanyaan sudah memuat jawabannya') : { ok: true };
}
/** Jawaban atau poin kunci berasal dari kutipannya. */
export function cekJawaban(jawaban, kutipan, src) { const a = faktaAsing(jawaban, src); if (a.length) return TOLAK('benar-fakta-asing', asingRinci(a)); return padanAkar(jawaban, kutipan) < RULES.kunciPadan ? TOLAK('jawaban-bukan-dari-kutipan') : { ok: true }; }
const PILIHAN_TERLARANG = /\b(semua(nya)?\s+(jawaban\s+)?(benar|salah)|semua\s+(di\s+)?atas|tidak\s+ada\s+(yang\s+)?(benar|jawaban)|bukan\s+salah\s+satu)\b/i;
/** Empat pilihan: benar + tepat tiga pengecoh, berbeda semua, pendek, bukan "semua benar". */
export function cekPilihan({ teks, benar, pengecoh }) {
  const b = String(benar ?? '').trim(); if (!b || [...b].length > RULES.pilihanMax) return TOLAK('benar-tidak-sah'); if (pengecoh.length !== 3) return TOLAK('pengecoh-bukan-tiga');
  const n = (s) => normal(s).trim(); if (pengecoh.some((x) => !x || [...x].length > RULES.pilihanMax)) return TOLAK('pengecoh-tidak-sah');
  if (new Set([n(b), ...pengecoh.map(n)]).size !== 4) return TOLAK('pengecoh-kembar');
  return pengecoh.some((x) => n(x) === n(teks) || PILIHAN_TERLARANG.test(x)) ? TOLAK('pengecoh-terlarang') : { ok: true };
}
// #80: soal harus bisa dipahami tanpa membuka catatan. Awalan "Menurut catatan," dibuang kode (hanya bila sesudahnya koma atau kata tanya); rujukan lain ditolak.
const AWALAN_CATATAN = /^\s*(?:menurut|berdasarkan|dari|dalam|pada|di)\s+(?:catatan|teks|bacaan|bahan|kutipan)(?:mu|nya)?(?:\s+(?:ini|itu|tersebut|kamu|pengguna|belajar|di\s+atas|di\s+bawah|\[?[KE]\d+\]?))*\s*(?:[,:]\s*|\s(?=(?:apa|bagaimana|mengapa|kenapa|kapan|siapa|di\s*mana|berapa|manakah|sebutkan|jelaskan|tuliskan)))/i;
const RUJUK_CATATAN = /^\s*(?:apa\s+)?isi\s+(?:dari\s+)?(?:catatan|teks|bacaan)|^\s*(?:teks|kalimat|bacaan)\s+(?:apa|mana)(?:kah)?\b|\bcatatan\s+(?:mana(?:kah)?|yang)\b|\b(?:id|nomor|label|kode|jumlah|isi)\s+(?:dari\s+)?catatan\b|\b(?:catatan|teks|bacaan|bahan|kutipan)\s+(?:ini|itu|tersebut|kamu|pengguna|di\s+(?:atas|bawah)|(?:dengan\s+)?(?:nomor|label|id|kode)\b|\[?[KE]\d+\b)|\b(?:menurut|berdasarkan|sesuai|dalam|pada)\s+(?:catatan|bacaan|kutipan)\s*(?:mu\b|[,?.:]|$)|\b(?:konteks|refleksi|jurnal|paragraf|uraian|penjelasan)\s+(?:ini|itu|tersebut|di\s+(?:atas|bawah))\b|\[[KE]\d+\]|\b[KE]\d{1,2}\b|[0-9a-f]{8}-[0-9a-f]{4}/i;
// Akhiran "…, menurut catatan?" juga dibuang (24 Des: 586 soal lama memuatnya).
const AKHIRAN_CATATAN = /\s*,?\s*(?:berdasarkan\s+(?:deskripsi|penjelasan|uraian|informasi|keterangan|refleksi|definisi)\s+)?(?:yang\s+(?:dijelaskan|disebutkan|disebut|tertulis|dicatat|terdapat|ada|diberikan)\s+)?(?:menurut|berdasarkan|sesuai(?:\s+dengan)?|dalam|pada|dari|di)\s+(?:isi\s+)?(?:catatan|teks|bacaan|jurnal\s+refleksi)(?:\s+(?:ini|itu|tersebut|pengguna|kamu|definisi|di\s+atas|yang\s+(?:ada|diberikan|tersedia)))*\s*(?=[?.!]|$)/i;
// "Sebuah keadaan … . Berdasarkan catatan, apa …?": rujukannya ada di tengah, sesudah keadaannya digambarkan.
const TENGAH_CATATAN = /([.!?;]\s+)(?:menurut|berdasarkan|sesuai|dalam|pada)\s+(?:catatan|teks|bacaan)(?:\s+(?:ini|itu|tersebut|pengguna|kamu|di\s+atas))*\s*,\s*(\p{L})/giu;
export function bersihkanSoal(t) { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); const p = s.replace(AWALAN_CATATAN, '').replace(TENGAH_CATATAN, (_, a, h) => a + h.toUpperCase()).replace(AKHIRAN_CATATAN, ''); return p && p !== s ? p[0].toUpperCase() + p.slice(1) : s; }
export const menyebutCatatan = (t) => RUJUK_CATATAN.test(String(t ?? ''));
/** "Apa yang dirasakan penulis": orang yang menjawab tidak tahu siapa penulisnya. Sah bila bahannya sendiri membahas penulis atau pengguna. */
export const menyebutPenulis = (t, src) => ['penulis', 'pengguna'].some((w) => normal(t).includes(` ${w} `) && !normal(src).includes(` ${w}`));

/** Topik dari Input Manual: judul wajib dari teks; deskripsi yang tidak lolos dibuang, topiknya tetap. */
export function cekManual({ judul, deskripsi }, src) {
  const j = String(judul ?? '').replace(/\s+/g, ' ').trim(); if (!j || [...j].length > 200) return TOLAK('judul-tidak-sah'); if (faktaAsing(j, src).length) return TOLAK('fakta-asing', j); if (padan(j, src) < 0.8) return TOLAK('judul-asing', j);
  const d = String(deskripsi ?? '').replace(/\s+/g, ' ').trim(); return { ok: true, judul: j, deskripsi: d && [...d].length <= 2000 && !faktaAsing(d, src).length && padan(d, src) >= 0.6 ? d : null };
}
/** Kutipan benar-benar ada di teks (kata isi ≥ 80%). */
export const adaKutipan = (kutipan, teks) => !!String(kutipan ?? '').trim() && padan(kutipan, teks) >= RULES.buktiPadan;
/** Daftar {kata, saran}: hanya kata yang benar-benar ada di tulisan. */
export function daftarKata(a, src) {
  const ada = (k) => new RegExp(`(^|[^\\p{L}])${String(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu').test(src);
  return (a || []).filter((t) => t.kata && t.saran && t.kata.toLowerCase() !== t.saran.toLowerCase() && ada(t.kata)).slice(0, 10);
}
