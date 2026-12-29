/** «Today» (`YYYY-MM-DD`) in Europe/Kyiv. */
export function todayInKyiv(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The number of days from one date (`YYYY-MM-DD`) to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** The initial meetups never start sooner than this many days from today. */
export const MIN_DAYS_AHEAD = 14;

/**
 * How many days to add to the dates of the initial meetups, so the first one is at least
 * MIN_DAYS_AHEAD days ahead. Whole weeks: the weekdays, the order, and the gaps stay the same.
 */
export function initialMeetupsShift(firstDate: string, today: string = todayInKyiv()): number {
  const missing = MIN_DAYS_AHEAD - daysBetween(today, firstDate);
  return missing > 0 ? Math.ceil(missing / 7) * 7 : 0;
}
