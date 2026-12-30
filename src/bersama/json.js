// Bug -16: model penalaran sering menulis pikiran (yang bisa memuat kurung kurawal) sebelum JSON-nya.
// Ambil objek JSON seimbang TERAKHIR yang valid (sadar string), bukan potongan dari '{' pertama sampai '}' terakhir.
export function extractJson(text) {
  const s = String(text ?? ''); const found = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '{') continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { try { found.push(JSON.parse(s.slice(i, j + 1))); i = j; } catch { /* bukan JSON, cari lagi */ } break; }
    }
  }
  if (!found.length) throw new Error('tidak ada JSON');
  return found.reduce((a, b) => (JSON.stringify(b).length >= JSON.stringify(a).length * 0.5 ? b : a));   // yang terakhir, kecuali jauh lebih kecil dari sebelumnya
}
