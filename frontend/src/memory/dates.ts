/** Resolve a calendar midnight in an IANA zone without assuming 24-hour days. */
export function midnight(date: string, timeZone: string): string {
  const target = Date.parse(`${date}T12:00:00Z`);
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 10) !== date)
    throw new Error('Invalid calendar date');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  let lo = target - 36 * 3600000,
    hi = target + 36 * 3600000;
  // Find the beginning of the local date, including zones that skip midnight.
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const parts = formatter.formatToParts(new Date(mid));
    const shown = ['year', 'month', 'day']
      .map((name) => parts.find((p) => p.type === name)!.value)
      .join('-');
    if (shown >= date) hi = mid;
    else lo = mid + 1;
  }
  return new Date(lo).toISOString();
}
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function today(zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year')!.value}-${parts.find((p) => p.type === 'month')!.value}-${parts.find((p) => p.type === 'day')!.value}`;
}
export function monday(zone: string): string {
  const day = today(zone);
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -(weekday + 6) % 7);
}
