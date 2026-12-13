// Calendar-day window in the platform's existing Europe/Paris timezone.
export function handoverDayAllowed(startAt: string, now: number): boolean {
  const start = Date.parse(startAt);
  if (!Number.isFinite(start) || !Number.isFinite(now)) return false;
  const format = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit'});
  const day = (time: number) => Date.parse(format.format(time) + 'T00:00:00Z');
  const delta = day(now) - day(start);
  return delta === 0 || delta === 86400000;
}
