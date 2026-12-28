import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { instantOf, wallClock } from "../../../packages/contracts";
import {
  appointmentRoutes,
  appointmentService,
  appointmentsOn,
  nextOccurrence,
  occurrences,
  type AppointmentRow,
} from "../src/modules/appointment";
import { planningRoutes } from "../src/modules/planning";
import { toDate } from "../src/modules/planning/days";
import { harness, withDatabase } from "./harness";

const at = (s: string) => new Date(s);
const series = (
  start: string,
  end: string,
  frequency: "DAILY" | "WEEKLY",
  daysOfWeek: number[] = [],
  endDate?: string,
) => ({
  start: at(start),
  end: at(end),
  recurrenceRule: {
    frequency,
    daysOfWeek,
    endDate: endDate ? toDate(endDate) : null,
  },
});

test("yerel saat ile UTC dönüşümü yaz saati geçişlerinde tutarlıdır", () => {
  assert.equal(
    instantOf("2026-12-28", "09:30:00.000", "Europe/Istanbul").toISOString(),
    "2026-12-28T06:30:00.000Z",
  );
  // 29 March 2026: 02:00–03:00 does not exist in Berlin, so the time moves forward.
  assert.deepEqual(
    wallClock(
      instantOf("2026-03-29", "02:30:00.000", "Europe/Berlin"),
      "Europe/Berlin",
    ),
    { day: "2026-03-29", time: "03:30:00.000" },
  );
  assert.equal(
    instantOf("2026-03-29", "03:30:00.000", "Europe/Berlin").toISOString(),
    "2026-03-29T01:30:00.000Z",
  );
});

test("tekrarlar yerel saati, seçilen günleri ve bitiş gününü korur", () => {
  // Every Monday and Wednesday at 09:00 in Berlin, across the change to summer time.
  const s = series(
    "2026-03-23T08:00:00.000Z",
    "2026-03-23T09:00:00.000Z",
    "WEEKLY",
    [1, 3],
    "2026-04-01",
  );
  const found = occurrences(
    s,
    at("2026-03-20T00:00:00Z"),
    at("2026-05-01T00:00:00Z"),
    "Europe/Berlin",
  );
  assert.deepEqual(
    found.map((o) => o.start.toISOString()),
    [
      "2026-03-23T08:00:00.000Z",
      "2026-03-25T08:00:00.000Z",
      "2026-03-30T07:00:00.000Z",
      "2026-04-01T07:00:00.000Z",
    ],
  );
  assert.equal(
    nextOccurrence(
      s,
      at("2026-03-25T08:00:00Z"),
      "Europe/Berlin",
    )?.start.toISOString(),
    "2026-03-30T07:00:00.000Z",
  );
  assert.equal(
    nextOccurrence(s, at("2026-04-01T07:00:00Z"), "Europe/Berlin"),
    null,
  );
  // A daily appointment over midnight belongs to both days.
  const night = series(
    "2026-12-01T20:00:00.000Z",
    "2026-12-01T22:00:00.000Z",
    "DAILY",
  );
  assert.deepEqual(
    occurrences(
      night,
      at("2026-12-27T21:00:00Z"),
      at("2026-12-28T21:00:00Z"),
      "Europe/Istanbul",
    ).map((o) => o.start.toISOString()),
    ["2026-12-27T20:00:00.000Z", "2026-12-28T20:00:00.000Z"],
  );
});

test("PostgreSQL ile randevu, not, tekrar ve günlük plan", withDatabase, () =>
  harness(
    "2026-12-28T09:00:00Z",
    ({ clock, cipher }) => {
      const heard: string[] = [];
      let fail = false;
      const service = appointmentService({
        clock,
        cipher,
        listeners: [
          async (_scope, row: AppointmentRow, kind, origin) => {
            heard.push([kind, origin, row.title].join(" "));
            if (fail) throw new Error("listener");
          },
        ],
      });
      return {
        heard,
        failNext: (value: boolean) => {
          fail = value;
        },
        modules: [
          appointmentRoutes(service),
          planningRoutes({
            clock,
            cipher,
            appointmentsOn: appointmentsOn(service),
          }),
        ],
      };
    },
    async ({ call, db, heard, failNext, clock, owner }) => {
      const id = randomUUID();
      const data = {
        title: "  Proje toplantısı ğüşıöç ",
        start: "2026-12-28T11:00:00.000Z",
        end: "2026-12-28T12:00:00.000Z",
        location: "Z23",
      };
      const { body: created } = await call("post", "appointments", {
        id,
        ...data,
      }).expect(200);
      assert.equal(created.title, "Proje toplantısı ğüşıöç");
      assert.equal(created.syncState, "NONE");
      assert.equal(created.calendarName, null);
      // A retried create does not store a second appointment.
      await call("post", "appointments", { id, ...data }).expect(409);
      assert.equal(await db.appointment.count(), 1);

      // Validation: order of times, unknown mission or calendar, extra fields.
      for (const [patch, status] of [
        [{ end: data.start }, 400],
        [{ title: " " }, 400],
        [{ start: "yarın" }, 400],
        [{ ownerId: randomUUID() }, 400],
        [{ missionId: randomUUID() }, 404],
        [{ calendarAccountId: randomUUID() }, 404],
        [
          { recurrence: { frequency: "WEEKLY", daysOfWeek: [2] } }, // Starts on Monday.
          400,
        ],
        [
          {
            recurrence: {
              frequency: "DAILY",
              daysOfWeek: [],
              endDate: "2026-12-27",
            },
          },
          400,
        ],
      ] as const)
        await call("post", "appointments", {
          id: randomUUID(),
          ...data,
          ...patch,
        }).expect(status);

      // Notes are stored encrypted and returned with the appointment (FR-49).
      const note = { id: randomUUID(), text: "Gündem: sprint" };
      await call("post", `appointments/${id}/notes`, note).expect(200);
      const stored = await db.appointmentNote.findFirstOrThrow();
      assert.ok(!Buffer.from(stored.textEnc).includes("sprint"));
      await call("post", `appointments/${randomUUID()}/notes`, {
        ...note,
        id: randomUUID(),
      }).expect(404);

      // Editing needs the last version (FR-47). An absent rule is kept, null removes it.
      clock.set("2026-12-28T09:01:00Z");
      const weekly = {
        ...data,
        title: "Ders",
        recurrence: {
          frequency: "WEEKLY",
          daysOfWeek: [3, 1],
          endDate: "2027-01-06",
        },
      };
      const { body: edited } = await call("put", "appointments/" + id, {
        ...weekly,
        updatedAt: created.updatedAt,
      }).expect(200);
      await call("put", "appointments/" + id, {
        ...weekly,
        updatedAt: created.updatedAt,
      }).expect(409);
      const range = async (from: string, to: string) =>
        (await call("get", `appointments?from=${from}&to=${to}`).expect(200))
          .body;
      const all = await range("2026-12-28", "2027-01-31");
      assert.deepEqual(
        all.map((a: { start: string }) => a.start.slice(0, 10)),
        ["2026-12-28", "2026-12-30", "2027-01-04", "2027-01-06"],
      );
      assert.equal(all[3].seriesStart, data.start);
      assert.equal(all[0].notes[0].text, note.text);
      assert.deepEqual(all[0].recurrence.daysOfWeek, [1, 3]);
      await call("get", "appointments?from=2026-12-28&to=2026-12-27").expect(
        400,
      );
      await call("get", "appointments?from=2026-01-01&to=2027-12-27").expect(
        400,
      );

      // The day response contains the occurrence of that day (FR-36, FR-46, FR-48).
      const { body: plan } = await call("get", "days/2026-12-30").expect(200);
      assert.equal(plan.appointments[0].start, "2026-12-30T11:00:00.000Z");
      assert.deepEqual(
        (await call("get", "days/2026-12-29").expect(200)).body.appointments,
        [],
      );

      const { body: kept } = await call("put", "appointments/" + id, {
        ...data,
        updatedAt: edited.updatedAt,
      }).expect(200);
      assert.equal(kept.recurrence.frequency, "WEEKLY");
      const { body: single } = await call("put", "appointments/" + id, {
        ...data,
        recurrence: null,
        updatedAt: kept.updatedAt,
      }).expect(200);
      assert.equal(single.recurrence, null);
      assert.equal((await range("2026-12-28", "2027-01-31")).length, 1);

      // A failing listener rolls the change back (reminder and sync state stay consistent).
      failNext(true);
      await call("delete", "appointments/" + id, {
        updatedAt: single.updatedAt,
      }).expect(500);
      failNext(false);
      assert.equal(
        await db.appointment.count({ where: { ownerId: owner.id } }),
        1,
      );

      // FR-83: removal with the last version clears every view and the notes.
      await call("delete", "appointments/" + id, {
        updatedAt: created.updatedAt,
      }).expect(409);
      await call("delete", "appointments/" + id, {
        updatedAt: single.updatedAt,
      }).expect(204);
      await call("delete", "appointments/" + id, {
        updatedAt: single.updatedAt,
      }).expect(404);
      assert.equal((await range("2026-12-28", "2027-01-31")).length, 0);
      assert.equal(await db.appointmentNote.count(), 0);
      assert.equal(heard[0], "CREATE LOCAL Proje toplantısı ğüşıöç");
      assert.equal(heard.at(-1), "DELETE LOCAL Proje toplantısı ğüşıöç");
    },
  ),
);
