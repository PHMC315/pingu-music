export function firstWednesdayOfDecember(year: number): Date {
  // December is month index 11 in JS Date (UTC for deterministic checks).
  const dec1 = new Date(Date.UTC(year, 11, 1));
  const dayOfWeek = dec1.getUTCDay(); // 0 = Sun, 3 = Wed
  const offset = (3 - dayOfWeek + 7) % 7;
  return new Date(Date.UTC(year, 11, 1 + offset));
}

export function isAnnualRecapReady(year: number, now: Date = new Date()): boolean {
  const currentYear = now.getUTCFullYear();
  if (currentYear > year) return true;
  if (currentYear < year) return false;
  return now.getTime() >= firstWednesdayOfDecember(year).getTime();
}

export function isMonthlyRecapFinalized(
  year: number,
  month: number,
  now: Date = new Date(),
): boolean {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  return year < currentYear || (year === currentYear && month < currentMonth);
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatRecapMonth(year: number, month: number): string {
  const name = MONTH_NAMES[Math.max(1, Math.min(12, month)) - 1] ?? 'Month';
  return `${name} ${year}`;
}

export function formatListeningTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0 min';
  }
  if (totalSeconds < 60) {
    return '< 1 min';
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} min`;
  }
  if (minutes === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${minutes}m`;
}
