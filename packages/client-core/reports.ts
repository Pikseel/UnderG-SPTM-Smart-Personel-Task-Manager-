import { useEffect, useRef, useState } from "react";
import { localDate, type Report } from "../contracts";
import type { ScreenProps } from "./index";
import { addDays, formatDay, useRunner, weekOf } from "./planning";
import { viewRange } from "./calendar";

export type Period = "week" | "month" | "quarter";
export const periodLabels: Record<Period, string> = {
  week: "Hafta",
  month: "Ay",
  quarter: "Son 90 gün",
};
export function reportRange(period: Period, date: string) {
  if (period === "week") return viewRange("week", date);
  if (period === "quarter") return { from: addDays(date, -89), to: date };
  const from = date.slice(0, 7) + "-01";
  const next = addDays(from.slice(0, 8) + "28", 4).slice(0, 8) + "01";
  return { from, to: addDays(next, -1) };
}
export function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && h + " sa", (m || !h) && m + " dk"].filter(Boolean).join(" ");
}
// ReportsView (FR-74).
export function useReport({ api, session }: ScreenProps) {
  const today = localDate(new Date(), session.timeZone);
  const [period, setPeriod] = useState<Period>("week");
  const [date, setDate] = useState(today);
  const [report, setReport] = useState<Report>();
  const r = useRunner();
  const range = reportRange(period, date);
  const request = useRef(0);
  const load = async () => {
    const current = ++request.current;
    const next = await api.call("getReport", undefined, range);
    if (current === request.current) setReport(next);
  };
  useEffect(() => {
    void r.run(load);
  }, [api, range.from, range.to]);
  const counts = new Map(report?.completedByDay.map((c) => [c.date, c.count]));
  // Days for short periods, weeks for the long one: at most 31 bars.
  const bars: { key: string; label: string; count: number }[] = [];
  if (report)
    for (let d = report.from; d <= report.to; d = addDays(d, 1)) {
      const key = period === "quarter" ? weekOf(d) : d;
      const label = formatDay(key, { day: "numeric", month: "short" });
      const last = bars.at(-1);
      const count = counts.get(d) ?? 0;
      if (last?.key === key) last.count += count;
      else bars.push({ key, label, count });
    }
  const short: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  return {
    ...r,
    period,
    setPeriod(p: Period) {
      setPeriod(p);
      setDate(today);
    },
    report,
    bars,
    peak: Math.max(1, ...bars.map((b) => b.count)),
    heading:
      formatDay(range.from, short) +
      " – " +
      formatDay(range.to, { ...short, year: "numeric" }),
    canGoForward: range.to < today,
    shift: (n: number) =>
      setDate((d) =>
        period === "week"
          ? addDays(d, 7 * n)
          : period === "quarter"
            ? addDays(d, 90 * n)
            : addDays(n < 0 ? range.from : range.to, n),
      ),
    refresh: () => r.run(load),
  };
}
