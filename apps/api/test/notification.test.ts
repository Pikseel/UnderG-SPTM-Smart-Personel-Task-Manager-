import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { DeviceData } from "../../../packages/contracts";
import { transaction } from "../src/core/storage";
import {
  appointmentRoutes,
  appointmentService,
} from "../src/modules/appointment";
import {
  fcmChannels,
  InvalidDevice,
  loadChannels,
  notificationRoutes,
  notificationService,
  reminderControl,
} from "../src/modules/notification";
import { toDate } from "../src/modules/planning/days";
import { harness, withDatabase } from "./harness";

test("FCM kanalı yalnızca başlık ve zaman gönderir, geçersiz cihazı ayırır", async () => {
  const sent: { url: string; body: any }[] = [];
  let reply = new Response("{}", { status: 200 });
  const channels = fcmChannels({
    projectId: "demo",
    origin: "http://localhost:5173",
    accessToken: async () => "access",
    request: async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(String(init!.body)) });
      return reply;
    },
  });
  const message = { title: "Randevu: Ders", body: "Başlangıç: 10:00" };
  const device = { token: "t".repeat(30), channel: "WEB_PUSH" } as const;
  await channels.WEB_PUSH!.send(device, message);
  assert.equal(
    sent[0].url,
    "https://fcm.googleapis.com/v1/projects/demo/messages:send",
  );
  assert.deepEqual(sent[0].body.message.notification, message);
  // FCM rejects a link that is not HTTPS.
  assert.equal(sent[0].body.message.webpush.fcm_options, undefined);
  const failure = (status: number, details: object[] = []) =>
    new Response(JSON.stringify({ error: { details } }), { status });
  for (const invalid of [
    failure(404),
    failure(400, [{ fieldViolations: [{ field: "message.token" }] }]),
    failure(403, [{ errorCode: "SENDER_ID_MISMATCH" }]),
  ]) {
    reply = invalid;
    await assert.rejects(channels.FCM!.send(device, message), InvalidDevice);
  }
  reply = failure(503);
  await assert.rejects(
    channels.FCM!.send(device, message),
    (e) => !(e instanceof InvalidDevice),
  );
  assert.deepEqual(loadChannels(undefined, "x"), {});
  assert.throws(() => loadChannels("{", "x"));
  assert.throws(() => loadChannels('{"project_id":"a"}', "x"));
});

test("PostgreSQL ile hatırlatma planı ve gönderimi", withDatabase, () =>
  harness(
    "2026-12-28T04:00:00Z", // 07:00 in Istanbul, a Monday.
    ({ db, clock, cipher }) => {
      const outbox: string[] = [];
      const state = { mode: "ok" as "ok" | "down" | "invalid" };
      const send = async (
        d: DeviceData,
        m: { title: string; body: string },
      ) => {
        if (state.mode === "down") throw new Error("503");
        if (state.mode === "invalid" && d.channel === "FCM")
          throw new InvalidDevice();
        outbox.push(d.channel + " " + m.title + " | " + m.body);
      };
      const reminders = reminderControl({ clock });
      return {
        outbox,
        state,
        reminders,
        service: notificationService({
          db,
          clock,
          reminders,
          channels: { FCM: { send }, WEB_PUSH: { send } },
        }),
        modules: [
          appointmentRoutes(
            appointmentService({
              clock,
              cipher,
              listeners: [reminders.appointmentListener],
            }),
          ),
          notificationRoutes({ clock }),
        ],
        config: {
          reschedule: reminders.reschedule,
          supportedFeatures: ["habitReminders"] as const,
        },
      };
    },
    async ({
      call,
      signIn,
      db,
      clock,
      owner,
      outbox,
      state,
      reminders,
      service,
    }) => {
      const tick = async (at: string) => {
        clock.set(at);
        await service.dispatchDue(owner, clock.now());
        return outbox.splice(0);
      };
      const phone = { token: "phone-".repeat(5), channel: "FCM" };
      await call("post", "devices", { ...phone, token: "x" }).expect(400);
      await call("post", "devices", phone).expect(204);
      await call("post", "devices", phone).expect(204); // Registering again is harmless.
      assert.equal(await db.deviceRegistration.count(), 1);

      // FR-72: the morning prompt is sent once, at the configured time.
      assert.deepEqual(await tick("2026-12-28T04:59:00Z"), []);
      assert.deepEqual(await tick("2026-12-28T05:00:30Z"), [
        "FCM Gününü planla | Bugünün görevlerine öncelik ver.",
      ]);
      assert.deepEqual(await tick("2026-12-28T05:01:30Z"), []);

      // FR-80: 15 minutes before the start; changing or deleting replaces the reminder.
      const id = randomUUID();
      const data = {
        title: "Ders",
        start: "2026-12-28T10:00:00.000Z",
        end: "2026-12-28T11:00:00.000Z",
        location: "",
      };
      let { body: a } = await call("post", "appointments", { id, ...data });
      ({ body: a } = await call("put", "appointments/" + id, {
        ...data,
        start: "2026-12-28T10:30:00.000Z",
        updatedAt: a.updatedAt,
      }).expect(200));
      assert.deepEqual(await tick("2026-12-28T09:45:00Z"), []);
      // An outage keeps the reminder for the next tick.
      state.mode = "down";
      assert.deepEqual(await tick("2026-12-28T10:15:00Z"), []);
      state.mode = "ok";
      assert.deepEqual(await tick("2026-12-28T10:16:00Z"), [
        "FCM Randevu: Ders | Başlangıç: 28 Aralık 13:30",
      ]);
      // Editing the title inside the lead time does not remind a second time.
      ({ body: a } = await call("put", "appointments/" + id, {
        ...data,
        title: "Ders 2",
        start: "2026-12-28T10:30:00.000Z",
        updatedAt: a.updatedAt,
      }).expect(200));
      assert.deepEqual(await tick("2026-12-28T10:17:00Z"), []);
      await call("delete", "appointments/" + id, { updatedAt: a.updatedAt });
      assert.equal(
        await db.reminder.count({ where: { purpose: "APPOINTMENT" } }),
        0,
      );

      // A recurring appointment reminds before every occurrence.
      const daily = randomUUID();
      await call("post", "appointments", {
        id: daily,
        ...data,
        title: "Kısa toplantı",
        start: "2026-12-28T12:00:00.000Z",
        end: "2026-12-28T12:15:00.000Z",
        recurrence: {
          frequency: "DAILY",
          daysOfWeek: [],
          endDate: "2026-12-29",
        },
      }).expect(200);
      assert.equal((await tick("2026-12-28T11:45:00Z")).length, 1);
      // The server was down: the morning prompt is stale, the appointment is not.
      assert.deepEqual(await tick("2026-12-29T11:50:00Z"), [
        "FCM Randevu: Kısa toplantı | Başlangıç: 29 Aralık 15:00",
      ]);
      assert.equal(
        await db.reminder.count({
          where: { purpose: "APPOINTMENT", sentAt: null },
        }),
        0,
      );

      // FR-73 through TaskListener; completion cancels the pending reminder.
      const mission = await db.mission.create({
        data: {
          ownerId: owner.id,
          isMain: true,
          statementEnc: Buffer.from("x"),
          status: "ACTIVE",
          lastUpdated: clock.now(),
        },
      });
      const task = await db.task.create({
        data: {
          ownerId: owner.id,
          missionId: mission.id,
          title: "Rapor",
          description: "gizli",
          location: "",
          estimatedEffortMin: 30,
          status: "NOT_STARTED",
          dueDateTime: new Date("2026-12-29T14:00:00Z"),
        },
      });
      const changed = () =>
        transaction(db, owner.id, (scope) =>
          reminders.taskListener(scope).taskChanged({ id: task.id } as never),
        );
      await changed();
      // FR-75: a new lead time moves the pending reminder.
      await signIn();
      const { body: settings } = await call("get", "settings").expect(200);
      const { supportedFeatures: _, ...input } = settings;
      await call("put", "settings", {
        ...input,
        taskLeadMinutes: 60,
        habitReminders: true,
      }).expect(200);
      assert.deepEqual(await tick("2026-12-29T13:00:00Z"), [
        "FCM Görev: Rapor | Son tarih: 29 Aralık 17:00",
      ]);
      await db.task.update({
        where: { id: task.id },
        data: { dueDateTime: new Date("2026-12-29T18:00:00Z") },
      });
      await changed();
      await db.task.update({
        where: { id: task.id },
        data: { status: "COMPLETED" },
      });
      await changed();
      assert.equal(
        await db.reminder.count({ where: { purpose: "TASK", sentAt: null } }),
        0,
      );

      // FR-63: a habit that is already checked today is not announced.
      const habit = (name: string) =>
        db.habit.create({
          data: {
            ownerId: owner.id,
            name,
            type: "BUILD",
            targetDaysPerWeek: 7,
            startDate: toDate("2026-12-29"),
            reminderTime: new Date("1970-01-01T18:00:00Z"),
          },
        });
      const [read] = [await habit("Oku"), await habit("Yürü")];
      await tick("2026-12-29T14:00:00Z");
      await db.habitCheck.create({
        data: {
          ownerId: owner.id,
          habitId: read.id,
          date: toDate("2026-12-29"),
          done: true,
        },
      });
      assert.deepEqual(await tick("2026-12-29T15:00:00Z"), [
        "FCM Alışkanlık: Yürü | Bugünkü işaretini ekle.",
      ]);

      // An invalid device is removed; the other channel still delivers (FR-66, NFR-IF4).
      await call("post", "devices", {
        token: "browser-".repeat(4),
        channel: "WEB_PUSH",
      }).expect(204);
      state.mode = "invalid";
      assert.deepEqual(
        (await tick("2027-01-03T15:00:00Z")).filter((m) => m.includes("Hafta")),
        [
          "WEB_PUSH Haftalık değerlendirme | Haftanı değerlendir ve yeni haftayı planla.",
        ],
      );
      assert.equal(await db.deviceRegistration.count(), 1);
      await signIn();
      await call("delete", "devices", { token: "browser-".repeat(4) }).expect(
        204,
      );
      assert.equal(await db.deviceRegistration.count(), 0);
    },
  ),
);
