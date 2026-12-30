// Rilis Android dari GET /v1/versi (publik, tanpa token).

export interface RilisAndroid {
  versi: string;
  url: string;
  ukuran: number;
}

/** Baca jawaban publik GET /v1/versi; hanya tautan https atau satu origin. */
export function rilisDariJson(j: unknown, asal: string): RilisAndroid | null {
  if (typeof j !== 'object' || j === null) return null;
  const o = j as Record<string, unknown>;
  if (typeof o.versi !== 'string' || typeof o.apk_url !== 'string') return null;
  let u: URL;
  try {
    u = new URL(o.apk_url, asal);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.origin !== new URL(asal).origin) return null;
  return { versi: o.versi, url: u.href, ukuran: typeof o.ukuran === 'number' ? o.ukuran : 0 };
}

/** Ambil rilis Android terbaru; null bila belum ada atau gagal. */
export async function ambilRilisAndroid(): Promise<RilisAndroid | null> {
  try {
    const res = await fetch('/v1/versi', { cache: 'no-store', headers: { Accept: 'application/json' } });
    return res.ok ? rilisDariJson(await res.json(), location.href) : null;
  } catch {
    return null;
  }
}
