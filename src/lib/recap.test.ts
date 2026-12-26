import { describe, expect, it } from 'vitest';
import {
  firstWednesdayOfDecember,
  formatListeningTime,
  formatRecapMonth,
  isAnnualRecapReady,
  isMonthlyRecapFinalized,
} from './recap';

describe('recap date and formatting helpers', () => {
  it('computes the first Wednesday of December accurately', () => {
    // 2026-12-01 is Tuesday -> first Wednesday is Dec 2
    expect(firstWednesdayOfDecember(2026).toISOString().slice(0, 10)).toBe(
      '2026-12-02',
    );
    // 2025-12-01 is Monday -> first Wednesday is Dec 3
    expect(firstWednesdayOfDecember(2025).toISOString().slice(0, 10)).toBe(
      '2025-12-03',
    );
    // 2027-12-01 is Wednesday -> Dec 1
    expect(firstWednesdayOfDecember(2027).toISOString().slice(0, 10)).toBe(
      '2027-12-01',
    );
  });

  it('evaluates annual and monthly readiness relative to current date', () => {
    const dec1 = new Date(Date.UTC(2026, 11, 1, 12, 0));
    const dec2 = new Date(Date.UTC(2026, 11, 2, 0, 0));

    expect(isAnnualRecapReady(2026, dec1)).toBe(false);
    expect(isAnnualRecapReady(2026, dec2)).toBe(true);
    expect(isAnnualRecapReady(2025, dec1)).toBe(true);

    expect(isMonthlyRecapFinalized(2026, 11, dec1)).toBe(true);
    expect(isMonthlyRecapFinalized(2026, 12, dec1)).toBe(false);
    expect(isMonthlyRecapFinalized(2025, 12, dec1)).toBe(true);
  });

  it('formats listening time and month labels cleanly', () => {
    expect(formatListeningTime(0)).toBe('0 min');
    expect(formatListeningTime(45)).toBe('< 1 min');
    expect(formatListeningTime(2520)).toBe('42 min');
    expect(formatListeningTime(7200)).toBe('2h');
    expect(formatListeningTime(8100)).toBe('2h 15m');
    expect(formatRecapMonth(2026, 12)).toBe('December 2026');
  });
});
