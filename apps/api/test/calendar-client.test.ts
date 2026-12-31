import assert from "node:assert/strict";
import test from "node:test";
import type { Appointment, Mission } from "../../../packages/contracts";
import {
  fromForm,
  mainMissionText,
  onDay,
  syncCheckDelay,
  syncLabels,
  timeLabel,
  toForm,
  viewRange,
} from "../../../packages/client-core/calendar";
import { duration, reportRange } from "../../../packages/client-core/reports";

const zone = "Europe/Istanbul";
test("takip görevi ana misyonun tam metnini gösterir", () => {
  const longText = "Birlikte öğrenmek ".repeat(80) + "\nİkinci satır";
  const mission = (isMain: boolean, text: string) =>
    ({ isMain, text }) as Mission;
  assert.equal(mainMissionText(null), "");
  assert.equal(mainMissionText([mission(false, "Alt misyon")]), "");
  assert.equal(
    mainMissionText([mission(false, "Alt misyon"), mission(true, longText)]),
    longText,
  );
});
test("eşitleme bitince durum kontrolü durur, yerel kayıtta rozet görünmez", () => {
  const row = (syncState: Appointment["syncState"]) =>
    appointment("2026-12-28T06:00:00.000Z", "2026-12-28T07:00:00.000Z", {
      syncState,
    });
  assert.equal(syncLabels.NONE, "");
  assert.equal(syncLabels.SYNCED, "✓ Eşitlendi");
  assert.equal(syncCheckDelay([row("NONE"), row("SYNCED")], 0), null);
  assert.equal(syncCheckDelay([row("FAILED"), row("PENDING")], 0), 1000);
  assert.equal(syncCheckDelay([row("PENDING")], 8), 30000);
  assert.equal(syncCheckDelay([row("FAILED")], 0), 30000);
});
const appointment = (start: string, end: string, extra = {}) =>
  ({
    id: "a",
    updatedAt: "2026-12-28T00:00:00.000Z",
    title: "Ders",
    location: "",
    start,
    end,
    seriesStart: start,
    seriesEnd: end,
    recurrence: null,
    ...extra,
  }) as Appointment;

test("randevu formu sahibin saatinde çevrilir ve geri alınır", () => {
  const timed = appointment(
    "2026-12-28T06:00:00.000Z",
    "2026-12-28T07:30:00.000Z",
    { recurrence: { frequency: "WEEKLY", daysOfWeek: [1, 3] } },
  );
  const form = toForm(timed, zone);
  assert.deepEqual(
    [form.startDay, form.startTime, form.endTime, form.allDay],
    ["2026-12-28", "09:00", "10:30", false],
  );
  const back = fromForm(form, zone);
  assert.ok(typeof back !== "string");
  assert.deepEqual(
    [back.start, back.end, back.recurrence],
    [timed.start, timed.end, timed.recurrence],
  );
  const allDay = appointment(
    "2026-12-27T21:00:00.000Z",
    "2026-12-29T21:00:00.000Z",
  );
  const days = toForm(allDay, zone);
  assert.deepEqual(
    [days.allDay, days.startDay, days.endDay],
    [true, "2026-12-28", "2026-12-29"],
  );
  const same = fromForm(days, zone);
  assert.ok(typeof same !== "string");
  assert.deepEqual([same.start, same.end], [allDay.start, allDay.end]);
  for (const wrong of [
    { title: " " },
    { endTime: "08:00" },
    { startTime: "9" },
    { startDay: "2026-13-01" },
    { daysOfWeek: [] },
  ])
    assert.equal(typeof fromForm({ ...form, ...wrong }, zone), "string");
});

test("görünüm aralıkları ve günlere dağılım", () => {
  assert.deepEqual(viewRange("week", "2027-01-03"), {
    from: "2026-12-28",
    to: "2027-01-03",
  });
  assert.deepEqual(viewRange("month", "2027-02-10"), {
    from: "2027-02-01",
    to: "2027-02-28",
  });
  assert.deepEqual(viewRange("month", "2026-12-31"), {
    from: "2026-11-30",
    to: "2027-01-03",
  });
  assert.deepEqual(reportRange("month", "2028-02-10"), {
    from: "2028-02-01",
    to: "2028-02-29",
  });
  // 23:00 to 01:00 touches both days; an end at midnight does not touch the next one.
  const night = appointment(
    "2026-12-28T20:00:00.000Z",
    "2026-12-28T22:00:00.000Z",
  );
  const on = (a: Appointment, d: string) => onDay([a], d, zone).length;
  assert.deepEqual([on(night, "2026-12-28"), on(night, "2026-12-29")], [1, 1]);
  assert.equal(timeLabel(night, "2026-12-28", zone), "23:00–…");
  assert.equal(timeLabel(night, "2026-12-29", zone), "…–01:00");
  const evening = { ...night, end: "2026-12-28T21:00:00.000Z" };
  assert.equal(on(evening, "2026-12-29"), 0);
  assert.deepEqual(
    [duration(0), duration(60), duration(95)],
    ["0 dk", "1 sa", "1 sa 35 dk"],
  );
});
