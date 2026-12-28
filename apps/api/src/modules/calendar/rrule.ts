import {
  instantOf,
  wallClock,
  type EventData,
} from "../../../../../packages/contracts";
import { weekday } from "../appointment/recurrence";
import { toDate } from "../planning/days";

type Recurrence = EventData["recurrence"];
const names = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export function toRrule(
  recurrence: NonNullable<Recurrence>,
  zone: string,
  allDay: boolean,
) {
  const parts = ["FREQ=" + recurrence.frequency];
  if (recurrence.frequency === "WEEKLY")
    parts.push(
      "BYDAY=" + recurrence.daysOfWeek.map((d) => names[d - 1]).join(","),
    );
  if (recurrence.endDate) {
    // UNTIL is inclusive: a date for all-day events, otherwise the last second in UTC.
    const last = instantOf(recurrence.endDate, "23:59:59.000", zone);
    parts.push(
      "UNTIL=" +
        (allDay
          ? recurrence.endDate.replaceAll("-", "")
          : last.toISOString().replace(/[-:]|\.\d{3}/g, "")),
    );
  }
  return "RRULE:" + parts.join(";");
}

// Undefined: SPTM cannot represent this rule, so the stored one must be left alone.
export function fromRrule(
  lines: string[] | undefined,
  start: Date,
  zone: string,
): Recurrence | undefined {
  if (!lines?.length) return null;
  if (lines.length > 1 || !lines[0].startsWith("RRULE:")) return undefined;
  const rule = new Map(
    lines[0]
      .slice(6)
      .split(";")
      .map((p) => p.split("=") as [string, string]),
  );
  const known = ["FREQ", "BYDAY", "UNTIL", "INTERVAL", "WKST"];
  if ([...rule.keys()].some((k) => !known.includes(k))) return undefined;
  if ((rule.get("INTERVAL") ?? "1") !== "1") return undefined;
  const frequency = rule.get("FREQ");
  if (frequency !== "DAILY" && frequency !== "WEEKLY") return undefined;
  const byDay = rule.get("BYDAY")?.split(",");
  const days = byDay?.map((d) => names.indexOf(d) + 1);
  if (days?.includes(0) || (days && frequency === "DAILY")) return undefined;
  let endDate: string | undefined;
  const until = rule.get("UNTIL");
  if (until) {
    const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)Z)?$/.exec(until);
    if (!m) return undefined;
    const date = [m[1], m[2], m[3]].join("-");
    endDate = m[4]
      ? wallClock(new Date(`${date}T${m[4]}:${m[5]}:${m[6]}Z`), zone).day
      : date;
    if (Number.isNaN(toDate(endDate).getTime())) return undefined;
  }
  return {
    frequency,
    daysOfWeek:
      frequency === "WEEKLY"
        ? (days ?? [weekday(wallClock(start, zone).day)]).sort()
        : [],
    ...(endDate ? { endDate } : {}),
  };
}
