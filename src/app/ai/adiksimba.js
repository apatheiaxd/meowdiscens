// Adiksimba: enam pertanyaan dasar (Apa, Di mana, Kapan, Siapa, Mengapa, Bagaimana). Satu-satunya tempat yang menulis apa yang dicari tiap pertanyaan
// dan jawaban seperti apa yang dianggap cukup; dipakai pembuat, pemeriksa, dan penjaga kode. Murni, tanpa I/O.
import { faktaAsing, menyebutCatatan, menyebutPenulis, padanAkar } from './pagar.js';

export const ADIKSIMBA = Object.freeze({
  apa: Object.freeze({ kata: 'Apa', cari: 'arti atau jati diri hal itu', hasil: 'satu kalimat yang menerangkan hal itu termasuk jenis apa dan cirinya, seperti "X adalah …" atau "X yaitu …"; hanya menyebut kegunaan, contoh, atau pentingnya belum cukup', lewati: 'hal itu kata sehari-hari yang sudah dikenal semua orang' }),
  dimana: Object.freeze({ kata: 'Di mana', cari: 'tempat, letak, atau lingkup tertentu tempat hal itu ada atau berlaku', hasil: 'tempat, bagian, atau lingkup yang tertentu', lewati: 'hal itu tidak terikat pada tempat, atau jawabannya hanya "di data" atau "di mana saja"' }),
  kapan: Object.freeze({ kata: 'Kapan', cari: 'waktu, tahap, atau keadaan yang membuatnya terjadi atau dipakai', hasil: 'waktu, urutan, atau syarat yang tertentu', lewati: 'jawabannya hanya "kapan saja" atau "saat dibutuhkan"' }),
  siapa: Object.freeze({ kata: 'Siapa', cari: 'tokoh, penemu, lembaga, atau pihak tertentu yang perannya perlu diketahui', hasil: 'nama atau pihak tertentu beserta perannya', lewati: 'jawabannya hanya orang yang memakainya, misalnya "peneliti" atau "siapa saja"' }),
  mengapa: Object.freeze({ kata: 'Mengapa', cari: 'sebab atau alasan di balik hal itu', hasil: 'sebab yang menerangkan akibatnya, bukan pernyataan yang diulang', lewati: 'hal itu hanya nama tanpa sebab' }),
  bagaimana: Object.freeze({ kata: 'Bagaimana', cari: 'cara kerja, proses, atau langkahnya', hasil: 'urutan langkah, rumus, atau cara bagian-bagiannya saling memengaruhi', lewati: 'hal itu tidak punya cara kerja atau langkah' }),
});
export const KATA6 = Object.freeze(Object.keys(ADIKSIMBA));
/** Patokan keenamnya untuk prompt: apa yang dicari dan kapan pertanyaannya tidak perlu. */
export const daftarUji = () => KATA6.map((k) => `- ${k}: mencari ${ADIKSIMBA[k].cari}. Dilewati bila ${ADIKSIMBA[k].lewati}.`).join('\n');

export const BATAS_TANYA = Object.freeze({ huruf: 140, kata: 18, namaPadan: 0.75, salinan: 7 });
const KATA_TANYA = /(?<![\p{L}\p{N}])(?:di\s*mana(?:kah)?|ke\s*mana|dari\s*mana|mana(?:kah)?|apa(?:kah)?|siapa(?:kah)?|kapan(?:kah)?|mengapa|kenapa|bagaimana(?:kah)?|gimana|berapa(?:kah)?)(?![\p{L}\p{N}])/giu;
const BAKU = [[/^di\s*mana/, 'dimana'], [/^apa/, 'apa'], [/^siapa/, 'siapa'], [/^kapan/, 'kapan'], [/^(?:mengapa|kenapa)/, 'mengapa'], [/^(?:bagaimana|gimana)/, 'bagaimana']];
const kataBaku = (w) => BAKU.find(([re]) => re.test(w.toLowerCase()))?.[1] ?? null;
/** Nama yang hanya berisi kata seumum ini tidak menunjuk satu konsep, jadi pertanyaannya tidak bisa dijawab tanpa catatannya. */
const UMUM = new Set('data hasil proses metode cara sistem nilai contoh bahan alat jenis bagian faktor tujuan manfaat fungsi masalah hal kegiatan langkah tahap'.split(' '));
export const terlaluUmum = (nama) => (String(nama).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).every((k) => UMUM.has(k));
/** Kata tanya sebuah kalimat, berurutan; di luar keenamnya = null. */
export const kataTanya = (s) => [...String(s ?? '').matchAll(KATA_TANYA)].map((m) => ({ kata: kataBaku(m[0]), di: m.index }));
/** Jenis Adiksimba sebuah judul; null bila judulnya bukan satu pertanyaan Adiksimba. */
export function jenisTanya(judul) { const s = String(judul ?? '').trim(); const k = kataTanya(s); return s.endsWith('?') && k.length === 1 && k[0].di === 0 ? k[0].kata : null; }
/** Rapikan tulisan model: satu spasi, "Apa yang dimaksud dengan X" menjadi "Apa itu X", huruf besar di awal, "Kenapa" menjadi "Mengapa", "Dimana" menjadi "Di mana", tepat satu tanda tanya di akhir. */
export function rapikanTanya(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').replace(/^dimana(?=kah|\s)/i, 'Di mana').replace(/^(?:kenapa)(?=\s)/i, 'Mengapa').replace(/\s*[?.!]*$/, '');
  const b = t.replace(/^apa\s+(?:yang\s+(?:dimaksud|disebut)(?:\s+dengan)?|(?:pengertian|definisi|arti)(?:\s+dari)?)\s+/i, 'Apa itu ');
  return b ? `${b[0].toUpperCase()}${b.slice(1)}?` : '';
}
const RUJUK = /(?<![\p{L}-])(?:ia|dia|ini|tersebut|masing-masing|keduanya|ketiganya|keempatnya)(?![\p{L}-])/iu;
const kata2 = (s) => String(s ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** Pertanyaan yang hanya menempelkan kalimat catatan di belakang kata tanya: sederet kata yang sama persis. */
function menyalin(t, src) { const a = kata2(t), b = ` ${kata2(src).join(' ')} `; for (let i = 1; i + BATAS_TANYA.salinan <= a.length; i++) if (b.includes(` ${a.slice(i, i + BATAS_TANYA.salinan).join(' ')} `)) return true; return false; }
const TOLAK = (alasan, rinci = '') => ({ ok: false, alasan, rinci: String(rinci).slice(0, 160) });
/**
 * Satu pertanyaan sah: diawali kata tanya yang diminta dan hanya itu kata tanyanya, satu kalimat pendek, menyebut halnya, bisa dibaca tanpa membuka catatan, dan
 * tidak membawa angka atau nama yang tidak ada di bahannya. Masuk akal atau tidaknya diputuskan pemeriksa, bukan kode.
 */
export function cekTanya({ kata, tanya, nama = '' }, src) {
  const t = String(tanya ?? ''); if (!t) return TOLAK('kosong'); if (jenisTanya(t) !== kata) return TOLAK('bukan-satu-kata-tanya', `harus diawali "${ADIKSIMBA[kata]?.kata ?? '?'}" dan hanya memuat satu kata tanya`);
  if ([...t].length > BATAS_TANYA.huruf || t.split(/\s+/).length > BATAS_TANYA.kata || /[.!;\n]\s/.test(t) || (t.match(/\?/g) || []).length !== 1) return TOLAK('terlalu-panjang', 'satu kalimat pendek');
  if (RUJUK.test(t)) return TOLAK('merujuk-luar', 'sebut nama halnya, jangan "ia" atau "tersebut"'); if (menyalin(t, src)) return TOLAK('menyalin-catatan', 'tulis dengan kalimatmu sendiri');
  if (menyebutCatatan(t) || menyebutPenulis(t, src)) return TOLAK('menyebut-catatan'); if (nama && padanAkar(nama, t) < BATAS_TANYA.namaPadan) return TOLAK('tanpa-hal', 'sebut nama halnya');
  const a = faktaAsing(t, `${src}\n${nama}`); return a.length ? TOLAK('fakta-asing', a.slice(0, 5).map((x) => x.f).join(', ')) : { ok: true };
}
