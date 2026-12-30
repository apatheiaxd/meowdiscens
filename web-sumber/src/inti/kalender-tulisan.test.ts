import { describe, expect, it } from 'vitest';
import { geserHari, hariWib, susunKalender } from './kalender-tulisan';

const wib = (hari: number, jam: number) => new Date(Date.UTC(2026, 11, hari, jam - 7)).toISOString();
const KINI = Date.parse(wib(27, 4)); // Minggu, 27 Des 2026 pukul 04.00 WIB, di UTC masih hari Sabtu
const e = (hari: number, jam: number, karakter: number) => ({ dibuat: wib(hari, jam), karakter });

describe('kalender tulisan', () => {
  it('53 kolom mulai hari Minggu, berhenti di hari ini, tanpa tanggal yang terlewat', () => {
    const k = susunKalender([], KINI);
    const hari = k.minggu.flat().map((x) => x.hari);
    expect(k.minggu).toHaveLength(53);
    expect(k.minggu.at(-1)!.map((x) => x.hari)).toEqual(['2026-12-27']);
    expect(new Date(`${hari[0]}T00:00:00Z`).getUTCDay()).toBe(0);
    expect(hari.every((h, i) => i === 0 || h === geserHari(hari[i - 1]!, 1))).toBe(true);
    expect(k.terisi).toEqual([]);
  });
  it('tulisan sehari dijumlahkan menurut tanggal WIB, yang lebih dari setahun tidak ikut', () => {
    const k = susunKalender([e(26, 0, 10), e(26, 23, 30), { dibuat: '2024-01-01T00:00:00Z', karakter: 999 }], KINI);
    expect(k.terisi.map((x) => [x.hari, x.karakter, x.isi.length])).toEqual([['2026-12-26', 40, 2]]);
    expect(hariWib('2026-01-05T17:00:00Z')).toBe('2026-01-06');
  });
  it('satu hari yang sangat panjang tidak membuat hari lain tampak kosong', () => {
    const k = susunKalender([e(20, 8, 8), e(21, 8, 80), e(22, 8, 160), e(23, 8, 9000)], KINI);
    expect(k.terisi.map((x) => x.tingkat)).toEqual([1, 2, 3, 4]);
    expect(susunKalender([e(20, 8, 8)], KINI).terisi[0]!.tingkat).toBe(4);
    expect(susunKalender([e(20, 8, 0)], KINI).terisi[0]!.tingkat).toBe(0);
  });
  it('nama bulan berurutan dan tidak bertumpuk', () => {
    const { bulan } = susunKalender([], KINI);
    expect(bulan.map((x) => x.bulan)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(bulan.every((x, i) => i === 0 || x.kolom - bulan[i - 1]!.kolom >= 3)).toBe(true);
  });
});
