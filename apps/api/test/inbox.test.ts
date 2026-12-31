import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { harness, withDatabase, type Base } from "./harness";
import { missionRoutes } from "../src/modules/mission";
import { achievementRoutes } from "../src/modules/mission/achievements";
import { inboxRoutes } from "../src/modules/inbox";
import { taskEntryRoutes, taskService } from "../src/modules/task/create";
import { appointmentService } from "../src/modules/appointment";
import { planningRoutes } from "../src/modules/planning";
import { reminderControl } from "../src/modules/notification";

const start = "2026-12-29T09:00:00.000Z";
function setup({ clock, cipher }: Base) {
  const reminders = reminderControl({ clock });
  const tasks = taskService(reminders.taskListener);
  const appointments = appointmentService({
    clock,
    cipher,
    listeners: [reminders.appointmentListener],
  });
  return {
    modules: [
      missionRoutes({ clock, cipher }),
      achievementRoutes(clock),
      taskEntryRoutes(tasks),
      inboxRoutes({ clock, cipher, tasks, appointments }),
      planningRoutes({ clock, cipher, appointmentsOn: async () => [] }),
    ],
  };
}
test(
  "FR-12,13,14,15,17,82: görev oluşturma, canlı ilerleme ve başarı günlüğü",
  withDatabase,
  () =>
    harness(start, setup, async ({ db, call, clock }) => {
      const { body: mission } = await call("put", "missions/main", {
        text: "Ana misyon",
        updatedAt: null,
      }).expect(200);
      const missionId = mission.id;
      const { body: goal } = await call("post", "goals", {
        id: randomUUID(),
        missionId,
        title: "Kitap",
        description: "Bir kitap yaz",
        targetDate: "2027-01-01",
      }).expect(200);
      const g = "goals/" + goal.id,
        m = "missions/" + missionId;
      const updatedAt = goal.updatedAt;
      await call("post", g + "/archive", { updatedAt, confirmed: true }).expect(
        409,
      );
      assert.equal((await call("get", g + "/progress").expect(200)).body, 0);
      const { body: item } = await call("post", "inbox", {
        id: randomUUID(),
        text: "İlk bölüm",
      }).expect(200);
      const path = "inbox/" + item.id + "/process";
      const task = { title: item.text, missionId, goalId: goal.id };
      await call("post", path, {
        task: { ...task, id: randomUUID(), goalId: randomUUID() },
        updatedAt: item.updatedAt,
      }).expect(404);
      assert.equal(await db.inboxItem.count(), 1);
      const responses = await Promise.all(
        [1, 2].map(() =>
          call("post", path, {
            updatedAt: item.updatedAt,
            task: { ...task, id: randomUUID() },
          }),
        ),
      );
      assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
      assert.equal(await db.task.count(), 1);
      assert.deepEqual((await call("get", "inbox")).body, []);
      const first = await db.task.findFirstOrThrow();
      await call("post", "tasks", {
        ...task,
        title: "İkinci bölüm",
        id: randomUUID(),
      }).expect(200);
      assert.equal((await call("get", "tasks?archived=false")).body.length, 2);
      await db.task.update({
        where: { id: first.id },
        data: { status: "COMPLETED", completedOn: new Date(start) },
      });
      for (const p of [m, g])
        assert.equal((await call("get", p + "/progress").expect(200)).body, 50);
      const { body: board } = await call("get", "vision-board").expect(200);
      assert.equal(board.progress.goals[goal.id], 50);
      assert.equal(board.progress.missions[missionId], 50);
      assert.equal(board.missions[0].text, "Ana misyon");
      assert.equal(board.goals[0].completedOn, null);
      await db.task.update({
        where: { id: first.id },
        data: { status: "NOT_STARTED", completedOn: null },
      });
      assert.equal((await call("get", g + "/progress")).body, 0);
      await call("post", g + "/complete", {
        updatedAt,
        date: "2026-12-31",
      }).expect(400);
      const { body: done } = await call("post", g + "/complete", {
        updatedAt,
        date: "2026-12-29",
      }).expect(200);
      const { body: active } = await call("post", g + "/reopen", {
        updatedAt: done.updatedAt,
      }).expect(200);
      assert.equal(active.completedOn, null);
      const { body: completed } = await call("post", g + "/complete", {
        updatedAt: active.updatedAt,
        date: "2026-12-29",
      }).expect(200);
      clock.set("2026-12-29T22:01:00.000Z");
      const repeat = await call("post", g + "/complete", {
        updatedAt: completed.updatedAt,
        date: "2026-12-30",
      }).expect(200);
      assert.equal(repeat.body.completedOn, "2026-12-29");
      await call("post", g + "/archive", {
        updatedAt: completed.updatedAt,
        confirmed: false,
      }).expect(400);
      await call("post", g + "/archive", { updatedAt, confirmed: true }).expect(
        409,
      );
      const { body: record } = await call("post", g + "/archive", {
        updatedAt: completed.updatedAt,
        confirmed: true,
      }).expect(200);
      assert.equal(record.completedOn, "2026-12-29");
      assert.equal(record.archivedOn, "2026-12-30");
      assert.deepEqual((await call("get", "achievements")).body, [record]);
      assert.deepEqual((await call("get", "vision-board")).body.goals, []);
      await call("post", g + "/reopen", { updatedAt: record.updatedAt }).expect(
        409,
      );
    }),
);

test("FR-15–17: not onayı, çakışma, randevu ve vazgeçme", withDatabase, () =>
  harness(start, setup, async ({ db, call }) => {
    const date = "2026-12-29";
    const capture = async (text: string) =>
      (await call("post", "inbox", { id: randomUUID(), text }).expect(200))
        .body;
    await call("post", "inbox", { id: randomUUID(), text: "  " }).expect(400);
    await call("post", "inbox", {
      ownerId: randomUUID(),
      id: randomUUID(),
      text: "X",
    }).expect(400);
    const item = await capture("Sesli not");
    await call("post", "inbox", { id: item.id, text: item.text }).expect(409);
    const data = {
      updatedAt: item.updatedAt,
      date,
      noteVersion: null,
      confirmed: false,
    };
    const { body: old } = await call(
      "post",
      "inbox/" + item.id + "/note",
      data,
    ).expect(200);
    assert.equal(old.text, item.text);
    const next = await capture("Yeni not");
    const path = "inbox/" + next.id + "/note";
    const edit = {
      ...data,
      updatedAt: next.updatedAt,
      noteVersion: old.updatedAt,
    };
    await call("post", path, edit).expect(409);
    await call("post", path, { ...edit, noteVersion: null }).expect(409);
    const { body: changed } = await call("put", "days/" + date + "/note", {
      text: "Eşzamanlı",
      updatedAt: old.updatedAt,
    }).expect(200);
    await call("post", path, { ...edit, confirmed: true }).expect(409);
    assert.equal(await db.inboxItem.count(), 1);
    assert.equal(
      (await call("get", "days/" + date)).body.note.text,
      "Eşzamanlı",
    );
    await call("post", path, {
      ...edit,
      confirmed: true,
      noteVersion: changed.updatedAt,
    }).expect(200);
    assert.equal((await call("get", "days/" + date)).body.note.text, next.text);
    const meet = await capture("Görüşme");
    const url = "inbox/" + meet.id + "/appointment";
    const appointment = {
      id: randomUUID(),
      title: meet.text,
      location: "Salon",
      start,
      end: start,
    };
    await call("post", url, { updatedAt: meet.updatedAt, appointment }).expect(
      400,
    );
    assert.equal(await db.inboxItem.count(), 1);
    appointment.end = "2026-12-29T10:00:00.000Z";
    await call("post", url, { updatedAt: meet.updatedAt, appointment }).expect(
      200,
    );
    assert.equal(await db.appointment.count(), 1);
    const last = await capture("Geçici");
    await call("delete", "inbox/" + last.id, {
      updatedAt: last.updatedAt,
      confirmed: false,
    }).expect(400);
    await call("delete", "inbox/" + last.id, {
      updatedAt: last.updatedAt,
      confirmed: true,
    }).expect(204);
    assert.equal(await db.inboxItem.count(), 0);
  }),
);
