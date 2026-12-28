// Conversions between instants (UTC) and the owner's wall clock.
const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formats.set(zone, f);
  }
  return f;
}
export function wallClock(at: Date, zone: string) {
  const parts = format(zone).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  const ms = String(at.getUTCMilliseconds()).padStart(3, "0");
  return {
    day: [get("year"), get("month"), get("day")].join("-"),
    time: [get("hour"), get("minute"), get("second")].join(":") + "." + ms,
  };
}
function offset(at: number, zone: string) {
  const { day, time } = wallClock(new Date(at), zone);
  return Date.parse(day + "T" + time + "Z") - at;
}
// A wall-clock time skipped by daylight saving moves forward by the skipped hour.
export function instantOf(day: string, time: string, zone: string) {
  const local = Date.parse(day + "T" + time + "Z");
  const guess = local - offset(local, zone);
  const exact = local - offset(guess, zone);
  if (exact === guess) return new Date(exact);
  return new Date(
    exact + offset(exact, zone) === local ? exact : Math.max(guess, exact),
  );
}
