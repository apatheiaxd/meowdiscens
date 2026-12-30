import { describe, expect, it } from 'vitest';
import { KAP_APP, KlienApiHttp, entriRawDariJson } from './api';
import { soalAntrean, jenisSoal, topikArsip } from './antrean';
import { Gudang } from './gudang';
import { grafDariJson } from './graf';
import { alasanKuisTakSah, isiSesi, pecahSorot, pilihSoalKuis, PENGATURAN_KUIS_AWAL, ringkasSesi, soalKuisTersedia, type SesiKuis } from './kuis';
import type { Soal } from './model';
import { hasilDebat, materiDariJson, riwayatKuisDariJson, sesiDebatDariJson, ukuranByte } from './putaran19';
import { PenyimpananMemori } from './simpan';
import { soalDariJson } from './gudang';

const kuis = (id: string, o: Partial<Soal> = {}): Soal => ({
  id,
  jenis_assessment: 'recall',
  pertanyaan: `Soal ${id}`,
  dibuat: '2026-12-09T00:00:00Z',
  urutan: 0,
  status: 'antre',
  tipe: 'kuis',
  bidang: null,
  pilihan: { A: 'a', B: 'b', C: 'c', D: 'd' },
  kunci: 'B',
  ...o,
});
const essay = (id: string, status = 'antre'): Soal => ({ id, jenis_assessment: 'recall', pertanyaan: 'E', dibuat: '', urutan: 0, status, tipe: 'essay' });

async function gudang(p = new PenyimpananMemori()) {
  const g = await Gudang.buka(p, 't', () => undefined);
  await g.simpanSesi('t', 'a', 'Asia/Jakarta');
  return g;
}

describe('putaran 19', () => {
  it('soal kuis terbaca dari server, essay bawaan', () => {
    const s = soalDariJson({ id: 'k', tipe: 'kuis', pilihan: { A: 'x', B: 'y' }, kunci: 'A', kelompok: 'g', bidang: 'fisika' })!;
    expect(s.tipe).toBe('kuis');
    expect(s.pilihan).toEqual({ A: 'x', B: 'y' });
    expect(s.kelompok).toBe('g');
    expect(soalDariJson({ id: 'e' })!.tipe).toBe('essay');
  });

  it('Assessment hanya essay yang masih antre', () => {
    const bank = [essay('e1'), kuis('k1'), essay('e2', 'ditahan'), essay('e3', 'dijawab')];
    expect(soalAntrean(bank, null, []).map((s) => s.id)).toEqual(['e1']);
    expect(jenisSoal(bank)).toEqual([{ jenis: 'recall', nama: '', jumlah: 1 }]);
  });

  it('pemilihan kuis: maks 2 per kelompok, bergiliran, yang lama tidak tampil dulu, batas jumlah dan bidang', () => {
    const bank = [
      ...[0, 1, 2, 3].map((i) => kuis(`a${i}`, { kelompok: 'A', urutan: i })),
      ...[0, 1, 2].map((i) => kuis(`b${i}`, { kelompok: 'B', urutan: i })),
      kuis('c0'),
      kuis('x', { status: 'dijawab' }),
      essay('e'),
    ];
    const p = { ...PENGATURAN_KUIS_AWAL, jumlah: null };
    const pilih = pilihSoalKuis(bank, p).map((s) => s.id);
    expect(pilih).toHaveLength(5);
    expect(new Set(pilih.slice(0, 3).map((i) => i[0]))).toEqual(new Set(['a', 'b', 'c']));
    bank[0].terakhir_tampil = '2026-12-09T00:00:00Z';
    expect(pilihSoalKuis(bank, p).filter((s) => s.id.startsWith('a')).map((s) => s.id)).toEqual(['a1', 'a2']);
    expect(pilihSoalKuis(bank, { ...p, jumlah: 2 })).toHaveLength(2);
    expect(pilihSoalKuis([kuis('s', { bidang: 'Statistik' }), kuis('u', { bidang: 'umum' })], { ...p, mode: 'bidang', bidang: 'statistik' }).map((s) => s.id)).toEqual(['s']);
  });

  it('pengaturan kuis divalidasi', () => {
    expect(alasanKuisTakSah(PENGATURAN_KUIS_AWAL)).toBeNull();
    expect(alasanKuisTakSah({ ...PENGATURAN_KUIS_AWAL, jawab_dtk: 0 })).not.toBeNull();
    expect(alasanKuisTakSah({ ...PENGATURAN_KUIS_AWAL, jumlah: 501 })).not.toBeNull();
    expect(alasanKuisTakSah({ ...PENGATURAN_KUIS_AWAL, mode: 'bidang' })).not.toBeNull();
  });

  it('sesi kuis: item sesi_kuis sesuai kontrak, dijawab keluar dari bank, habis tetap', async () => {
    const g = await gudang();
    g.data.soal.push(kuis('k1'), kuis('k2'));
    const t0 = Date.parse('2026-12-09T01:00:00Z');
    const sesi: SesiKuis = {
      id: 'sesi-1',
      mulai: t0,
      selesai: t0 + 40000,
      pengaturan: { ...PENGATURAN_KUIS_AWAL, jumlah: null },
      jawaban: [
        { soal: g.data.soal[0], tampil: t0, pilihan_muncul: t0 + 2000, jawab_pada: t0 + 5000, pilihan: 'B' },
        { soal: g.data.soal[1], tampil: t0 + 20000, pilihan_muncul: t0 + 22000, jawab_pada: null, pilihan: null },
      ],
    };
    const r = ringkasSesi(sesi);
    expect([r.benar, r.tidak_dijawab, r.rata_jawab_ms]).toEqual([1, 1, 3000]);
    await g.simpanSesiKuis(sesi);
    expect(g.data.soal[0].status).toBe('dijawab');
    expect(soalKuisTersedia(g.data.soal).map((s) => s.id)).toEqual(['k2']);
    expect(g.data.stat_kuis).toMatchObject({ dijawab: 1, benar: 1, sesi: 1, total_jawab_ms: 3000 });
    const item = g.data.antrean.find((i) => i.jenis === 'sesi_kuis')!;
    expect(item.id).toBe('sesi-1');
    const isi = item.isi as ReturnType<typeof isiSesi> & { jawaban: Record<string, unknown>[]; pengaturan: Record<string, unknown> };
    expect(isi.pengaturan['jumlah']).toBeNull();
    expect(isi.pengaturan['bidang']).toBeUndefined();
    expect(isi.jawaban[0]).toMatchObject({ soal_id: 'k1', pilihan: 'B', status: 'dijawab', jawab_pada: '2026-12-09T01:00:05.000Z' });
    expect(isi.jawaban[1]).toMatchObject({ soal_id: 'k2', pilihan: null, jawab_pada: null, status: 'habis' });

    expect(g.laporHasil('soal', 'k2')).toBeNull();
    expect(g.data.soal[1].status).toBe('ditahan');
    expect(g.data.antrean.at(-1)).toMatchObject({ jenis: 'lapor_hasil', isi: { jenis: 'soal', ref: 'k2' } });
    // Soal yang sudah dikerjakan pun bisa dilaporkan sebelum entri hasilnya sampai dari server (#102).
    expect(g.sudahDilaporkan('soal', 'k1')).toBe(false);
    expect(g.laporHasil('soal', 'k1', 'kunci_salah')).toBeNull();
    expect(g.sudahDilaporkan('soal', 'k1')).toBe(true);
    expect(g.laporHasil('soal', 'k1')).toBe('sudah_dilaporkan');
    g.batalLapor('soal', 'k1');
    expect(g.sudahDilaporkan('soal', 'k1')).toBe(false);
  });

  it('kemampuan klien baru memicu tarik ulang penuh sekali', async () => {
    const p = new PenyimpananMemori();
    const g = await gudang(p);
    g.data.kursor = 'lama';
    g.data.kap_sinkron = 'lama';
    await g.simpanSemua();
    const g2 = await Gudang.buka(p, 't', () => undefined);
    expect(g2.data.kursor).toBeNull();
    expect(g2.data.kap_sinkron).toBe(KAP_APP);
    await g2.setKursor('k2');
    const g3 = await Gudang.buka(p, 't', () => undefined);
    expect(g3.data.kursor).toBe('k2');
  });

  it('peristiwa soal lama tidak menghidupkan soal yang dijawab atau dilaporkan', async () => {
    const g = await gudang();
    g.data.soal.push(kuis('k1', { status: 'ditahan' }), kuis('k2', { status: 'dijawab' }));
    await g.terapkanPeristiwa([
      { id: '1', jenis: 'soal', waktu: '', data: { ...kuis('k1'), status: 'antre' } },
      { id: '2', jenis: 'soal', waktu: '', data: { ...kuis('k2') } },
    ]);
    expect(soalKuisTersedia(g.data.soal)).toHaveLength(0);
  });

  it('edit Polished dan hapus Raw masuk antrean', async () => {
    const g = await gudang();
    expect(g.editPolished('p1', 'isi baru', 'J')).toBeNull();
    g.hapusRaw('r1');
    expect(g.data.antrean.map((i) => i.jenis)).toEqual(['edit_polished', 'hapus_raw']);
    expect(g.data.antrean[0].isi).toEqual({ id: 'p1', teks: 'isi baru', judul: 'J' });
    expect(g.data.antrean[1].isi).toEqual({ raw_id: 'r1' });
    expect(g.editPolished('p1', '   ')).not.toBeNull();
  });

  it('tong sampah (#135): alasan wajib, topik pindah ke Arsip, dan bertahan sesudah tarikan ulang', async () => {
    const g = await gudang();
    const asli = { id: 't1', judul: 'Osmosis', bidang: [], status: 'antre', dibuat: '2026-12-01T00:00:00Z', kunci_acak: 0.5 };
    g.data.topik.push({ ...asli });
    expect(g.hapusTopik('t1', null)).toBe('alasan_belum_dipilih');
    expect(g.hapusTopik('t1', 'karangan')).toBe('alasan_belum_dipilih');
    expect(g.hapusTopik('t1', 'lainnya', '  ')).toBe('alasan_kosong');
    expect(g.hapusTopik('t1', 'terlalu_umum', 'x'.repeat(501))).toBe('alasan_terlalu_panjang');
    expect([g.data.topik[0].status, g.data.antrean.length, topikArsip(g.data.topik).length]).toEqual(['antre', 0, 0]);
    expect(g.hapusTopik('t1', 'terlalu_umum', ' kurang jelas ')).toBeNull();
    expect(g.hapusTopik('t1', 'sudah_paham')).toBeNull(); // menekan dua kali tidak menambah kiriman dan tidak mengganti alasannya
    expect(g.data.antrean.map((i) => [i.jenis, i.isi])).toEqual([['hapus_topik', { topik_id: 't1', judul: 'Osmosis', masalah: 'terlalu_umum', alasan: 'kurang jelas' }]]);
    await g.terapkanPeristiwa([{ id: '1', jenis: 'topik', waktu: '', data: { ...asli } }]);
    expect(topikArsip(g.data.topik).map((t) => [t.status, t.hapus_sebab, t.hapus_alasan])).toEqual([['ditahan', 'terlalu_umum', 'kurang jelas']]);
    await g.terapkanPeristiwa([{ id: '2', jenis: 'topik', waktu: '', data: { ...asli, id: 't2', status: 'ditahan', dihapus: '2099-01-01T00:00:00Z', hapus_sebab: 'sudah_paham', hapus_alasan: null } }]);
    await g.terapkanPeristiwa([{ id: '3', jenis: 'topik', waktu: '', data: { ...asli, id: 't3', status: 'ditahan' } }]); // dilaporkan (#102): bukan isi Arsip
    expect(topikArsip(g.data.topik).map((t) => t.id)).toEqual(['t2', 't1']);
    g.data.topik[0].status = 'selesai';
    expect(g.hapusTopik('t1', 'sudah_paham')).toBe('topik_sudah_selesai');
    expect(g.hapusTopik('tidak-ada', 'sudah_paham')).toBe('topik_tidak_ditemukan');
  });

  it('header x-app-kap ikut di setiap permintaan', async () => {
    let kepala: Record<string, string> = {};
    const api = new KlienApiHttp('/v1', 1000, (async (_u: unknown, o: RequestInit) => {
      kepala = o.headers as Record<string, string>;
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch);
    await api.json('GET', '/kuis/ringkas', 't');
    expect(kepala['x-app-kap']).toBe('kuis,hierarki,hasil');
    expect(kepala['X-App-Versi']).toBeUndefined();
  });

  it('pembaca: sorotan, Raw kuis, garis induk, materi manual, riwayat kuis, debat', () => {
    expect(pecahSorot('ab ⟦statist⟧ika')).toEqual([
      { teks: 'ab ', tebal: false },
      { teks: 'statist', tebal: true },
      { teks: 'ika', tebal: false },
    ]);
    const e = entriRawDariJson({ id: 'r', jenis: 'jawaban_kuis', teks: 'x', sumber: { jenis: 'kuis', soal_id: 's' }, nilai: { jenis: 'kuis', benar: true } });
    expect(e.nilai).toEqual({ jenis: 'kuis', benar: true });
    const g = grafDariJson({
      simpul: [
        { id: 'b:fisika', label: 'fisika', jenis: 'bidang' },
        { id: 'k1', label: 'gaya', jenis: 'konsep', diubah_manual: true, sumber_hilang: 2 },
      ],
      garis: [{ dari: 'b:fisika', ke: 'k1', jenis: 'induk' }],
    });
    expect(g.garis[0].jenis).toBe('induk');
    expect(g.cari('k1')).toMatchObject({ diubah_manual: true, sumber_hilang: 2 });
    const m = materiDariJson({ id: 'm', status: 'siap', hasil: { topik: [{ no: 1, judul: 'A', status: 'mirip', mirip_dengan: 'B' }], ringkas: { mirip: 1 } } });
    expect(m.topik[0].mirip_dengan).toBe('B');
    expect(m.ringkas).toEqual({ mirip: 1 });
    expect(ukuranByte('é')).toBe(2);
    const rk = riwayatKuisDariJson({ sesi: [{ id: 's', benar: 1, soal: [{ no: 1, dipilih: 'A', benar: false }] }], ada_lagi: true, kursor: 'c' });
    expect(rk.kursor).toBe('c');
    expect(rk.sesi[0].soal[0].benar).toBe(false);
    const d = sesiDebatDariJson({ id: 'd', format: 'parlemen', status: 'selesai', sebab: 'cecilia_menyerah' });
    expect(d.peran_pengguna).toBe('pemerintah');
    expect(hasilDebat(d)).toBe('Kamu menang (AI menyerah)');
  });
});
