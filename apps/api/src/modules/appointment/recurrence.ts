import type { Frequency } from "../../../../../packages/contracts";
import { instantOf, wallClock } from "../../../../../packages/contracts";
import { addDays, toDate, toDay } from "../planning/days";

export type Series = {
  start: Date;
  end: Date;
  recurrenceRule: {
    frequency: Frequency;
    daysOfWeek: number[];
    endDate: Date | null;
  } | null;
};
export type Occurrence = { start: Date; end: Date };

// 1 (Monday) to 7 (Sunday).
export function weekday(day: string) {
  return ((toDate(day).getUTCDay() + 6) % 7) + 1;
}
// Occurrences keep the owner's wall-clock time, also across daylight saving changes.
// The generator is ordered and unbounded when the rule has no end date.
function* expand(series: Series, zone: string, fromDay: string) {
  const { start, end, recurrenceRule: rule } = series;
  if (!rule) {
    yield { start, end };
    return;
  }
  const first = wallClock(start, zone);
  const last = rule.endDate ? toDay(rule.endDate) : null;
  const length = end.getTime() - start.getTime();
  for (
    let day = fromDay > first.day ? fromDay : first.day;
    !last || day <= last;
    day = addDays(day, 1)
  ) {
    if (rule.frequency === "WEEKLY" && !rule.daysOfWeek.includes(weekday(day)))
      continue;
    const at = instantOf(day, first.time, zone);
    yield { start: at, end: new Date(at.getTime() + length) };
  }
}
// Occurrences that overlap [from, to).
export function occurrences(
  series: Series,
  from: Date,
  to: Date,
  zone: string,
): Occurrence[] {
  const length = series.end.getTime() - series.start.getTime();
  const firstDay = addDays(
    wallClock(new Date(from.getTime() - length), zone).day,
    -1,
  );
  const found: Occurrence[] = [];
  for (const o of expand(series, zone, firstDay)) {
    if (o.start >= to) break;
    if (o.end > from) found.push(o);
  }
  return found;
}
// The first occurrence that starts after the given instant (FR-80).
export function nextOccurrence(series: Series, after: Date, zone: string) {
  for (const o of expand(series, zone, wallClock(after, zone).day))
    if (o.start > after) return o;
  return null;
}
