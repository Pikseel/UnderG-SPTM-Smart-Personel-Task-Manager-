import { z } from "zod";
import { Failure } from "../../core/storage";

// Calendar days are YYYY-MM-DD in the owner's time zone and are stored as
// PostgreSQL `date` values (UTC midnight in JavaScript).
export const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const date = toDate(d);
    return !Number.isNaN(date.getTime()) && toDay(date) === d;
  });
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export function toDate(d: string) {
  return new Date(d + "T00:00:00.000Z");
}
export function toDay(date: Date) {
  return date.toISOString().slice(0, 10);
}
export function addDays(d: string, n: number) {
  const date = toDate(d);
  date.setUTCDate(date.getUTCDate() + n);
  return toDay(date);
}
export function parseDay(value: unknown) {
  const parsed = day.safeParse(value);
  if (!parsed.success)
    throw new Failure(400, "INVALID", "Tarihi YYYY-AA-GG biçiminde girin.");
  return parsed.data;
}
// Weeks start on Monday (ISO 8601), the first day of Settings.weeklyReviewDay.
export function parseWeek(value: unknown) {
  const d = parseDay(value);
  if (toDate(d).getUTCDay() !== 1)
    throw new Failure(400, "INVALID", "Hafta pazartesi günüyle başlamalı.");
  return d;
}
export function toTime(t: string) {
  return new Date("1970-01-01T" + t + ":00Z");
}
export function fromTime(t: Date) {
  return t.toISOString().slice(11, 16);
}
