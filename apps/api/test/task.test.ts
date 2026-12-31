import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Task } from "../../../packages/contracts";
import { reminderControl } from "../src/modules/notification";
import { planningRoutes, rollover } from "../src/modules/planning";
import { toDate, toDay } from "../src/modules/planning/days";
import { taskRoutes, taskService } from "../src/modules/task";
import {
  arrange,
  emptyTask,
  formWithout,
  noFilters,
  parentChoices,
  quadrantOf,
  subtreeIds,
  taskFromForm,
  taskToForm,
  toFilter,
} from "../../../packages/client-core/tasks";
import { harness, withDatabase, type Base } from "./harness";

// Tuesday 29 December 2026, 11:00 in Istanbul.
const start = "2026-12-29T08:00:00Z";
const today = "2026-12-29";
const setup = ({ clock, cipher }: Base) => {
  const reminders = reminderControl({ clock });
  const tasks = taskService({
    clock,
    cipher,
    listener: reminders.taskListener,
  });
  return {
    modules: [
      taskRoutes(tasks),
      planningRoutes({ clock, cipher, appointmentsOn: async () => [] }),
    ],
  };
};
type Context = Parameters<
  Parameters<typeof harness<ReturnType<typeof setup>>>[2]
>[0];
// MissionManagement (SS-5) belongs to another module: missions and goals are stored rows.
async function fixtures({ db, cipher, owner, call }: Context) {
  const ownerId = owner.id;
  const mission = async (text: string) =>
    (
      await db.mission.create({
        data: {
          ownerId,
          statementEnc: cipher.seal(ownerId, "Mission.statementEnc", text),
          status: "ACTIVE",
          lastUpdated: new Date(start),
        },
      })
    ).id;
  const goal = async (missionId: string, extra = {}) =>
    (
      await db.goal.create({
        data: {
          ownerId,
          missionId,
          title: "Hedef",
          description: "",
          targetDate: toDate("2027-06-01"),
          status: "ACTIVE",
          ...extra,
        },
      })
    ).id;
  const missionId = await mission("Düzenli öğren");
  const create = async (title: string, extra = {}): Promise<Task> =>
    (
      await call("post", "tasks", {
        id: randomUUID(),
        missionId,
        title,
        ...extra,
      }).expect(200)
    ).body;
  const edit = (task: Task, extra: object) =>
    call("put", "tasks/" + task.id, {
      updatedAt: task.updatedAt,
      missionId: task.missionId,
      title: task.title,
      ...extra,
    });
  const find = async (query = ""): Promise<string[]> =>
    (await call("get", "tasks" + query).expect(200)).body.map(
      (t: Task) => t.title,
    );
  // Dates whose daily list holds the task.
  const listed = async (taskId: string) =>
    (
      await db.dailyTaskEntry.findMany({
        where: { taskId },
        include: { dailyPlan: true },
        orderBy: { dailyPlan: { date: "asc" } },
      })
    ).map((e) => toDay(e.dailyPlan.date));
  return { ownerId, mission, goal, missionId, create, edit, find, listed };
}
const code = (expected: string) => (res: { body: any }) =>
  assert.equal(res.body.error.code, expected);

test("görev formu, matris, ağaç sırası ve filtre sorgusu", () => {
  const zone = "Europe/Istanbul";
  const form = { ...emptyTask("m1"), title: " Oku ", dueDay: "2026-12-31" };
  const data = taskFromForm(form, zone);
  assert.ok(typeof data !== "string");
  assert.equal(data.title, "Oku");
  // Without a time the task is due at the end of the local day.
  assert.equal(data.dueDateTime, "2026-12-31T20:59:00.000Z");
  const stored = {
    ...data,
    id: form.id,
    updatedAt: start,
    archived: false,
    completedOn: null,
  } as Task;
  const reopened = taskToForm(stored, zone);
  assert.equal(reopened.dueDay, "2026-12-31");
  assert.equal(reopened.dueTime, "23:59");
  assert.deepEqual(taskFromForm(reopened, zone), data);
  for (const patch of [
    { title: " " },
    { missionId: "" },
    { dueDay: "2026-02-30" },
    { dueDay: "", dueTime: "10:00" },
    { dueTime: "9:00" },
    { effort: "1.5" },
    { status: "DEFERRED" as const },
  ])
    assert.equal(typeof taskFromForm({ ...form, ...patch }, zone), "string");

  // FR-25: importance and urgency decide the quadrant.
  const cell = (importance: boolean, urgency: boolean) =>
    quadrantOf({ importance, urgency });
  assert.deepEqual(
    [
      cell(true, true),
      cell(true, false),
      cell(false, true),
      cell(false, false),
    ],
    [1, 2, 3, 4],
  );
  const t = (id: string, parentTaskId: string | null = null) =>
    ({ ...stored, id, parentTaskId }) as Task;
  const tree = [t("c", "b"), t("a"), t("b", "a"), t("x", "gizli")];
  assert.deepEqual(
    arrange(tree).map((r) => r.task.id + r.depth),
    ["a0", "b1", "c2", "x0"],
  );
  assert.deepEqual(
    parentChoices(tree, "b").map((p) => p.id),
    ["a", "x"],
  );
  // Removing a task closes its own form but keeps the unsaved form of another task.
  const gone = subtreeIds(tree, "b");
  assert.deepEqual([...gone].sort(), ["b", "c"]);
  assert.equal(formWithout({ ...form, id: "c" }, gone), null);
  const draft = { ...form, id: "a" };
  assert.equal(formWithout(draft, gone), draft);
  assert.deepEqual(formWithout({ ...draft, parentTaskId: "b" }, gone), draft);
  assert.deepEqual(toFilter(noFilters, today), {});
  assert.deepEqual(
    toFilter({ ...noFilters, status: "ARCHIVED", due: "overdue" }, today),
    { archived: true, dueTo: "2026-12-28" },
  );
});

test("PostgreSQL ile görev kaydı, düzenleme ve ilişkiler", withDatabase, () =>
  harness(start, setup, async (context) => {
    const { call, db } = context;
    const { mission, goal, missionId, create, edit } = await fixtures(context);

    // FR-18, FR-24: every attribute is stored and returned.
    const { body: home } = await call("post", "contexts", {
      id: randomUUID(),
      name: "@ev",
    }).expect(200);
    await call("post", "contexts", { id: randomUUID(), name: "@EV" })
      .expect(409)
      .expect(code("CONTEXT_EXISTS"));
    const goalId = await goal(missionId);
    const full = {
      goalId,
      description: "Üçüncü bölümü özetle",
      location: "Kütüphane",
      dueDateTime: "2026-12-30T12:00:00.000Z",
      importance: true,
      urgency: false,
      estimatedEffortMin: 90,
      isNextAction: true,
      contextIds: [home.id, home.id],
    };
    const task = await create("  Şığöüç İçerik  ", full);
    assert.deepEqual(
      { ...task, id: "", updatedAt: "" },
      {
        ...full,
        id: "",
        updatedAt: "",
        missionId,
        title: "Şığöüç İçerik",
        parentTaskId: null,
        appointmentId: null,
        status: "NOT_STARTED",
        deferredUntil: null,
        archived: false,
        completedOn: null,
        contextIds: [home.id],
      },
    );
    await call("post", "tasks", {
      id: task.id,
      missionId,
      title: "Aynı kimlik",
    }).expect(409);

    // FR-19: no task without a mission, neither on creation nor on update.
    await call("post", "tasks", { id: randomUUID(), title: "Misyonsuz" })
      .expect(400)
      .expect(code("MISSION_REQUIRED"));
    await edit(task, { missionId: null })
      .expect(400)
      .expect(code("MISSION_REQUIRED"));
    await call("post", "tasks", {
      id: randomUUID(),
      title: "Bilinmeyen misyon",
      missionId: randomUUID(),
    }).expect(404);
    assert.equal(await db.task.count(), 1);

    // FR-20: only a current goal of the task's own mission.
    const other = await mission("Sağlıklı yaşa");
    const foreign = await goal(other);
    await edit(task, { goalId: foreign })
      .expect(400)
      .expect(code("GOAL_MISSION"));
    const closed = await goal(missionId, { archivedOn: toDate(today) });
    await edit(task, { goalId: closed }).expect(404);

    // FR-23: omitted fields stay; a stale version is rejected.
    const { body: renamed } = await edit(task, { title: "Yeni ad" }).expect(
      200,
    );
    assert.equal(renamed.goalId, goalId);
    assert.equal(renamed.location, "Kütüphane");
    assert.deepEqual(renamed.contextIds, [home.id]);
    await edit(task, { title: "Eski sürüm" }).expect(409);
    const { body: moved } = await edit(renamed, {
      missionId: other,
      contextIds: [],
    }).expect(200);
    assert.equal(moved.goalId, null);
    assert.deepEqual(moved.contextIds, []);
    await edit(moved, { contextIds: [randomUUID()] }).expect(404);

    // FR-21: subtasks; a task cannot move below itself or its own subtasks.
    const parent = await create("Rapor");
    const child = await create("Taslak", { parentTaskId: parent.id });
    const leaf = await create("Kaynakça", { parentTaskId: child.id });
    for (const parentTaskId of [parent.id, child.id, leaf.id])
      await edit(parent, { parentTaskId })
        .expect(400)
        .expect(code("TASK_CYCLE"));
    const { body: freed } = await edit(leaf, { parentTaskId: null }).expect(
      200,
    );
    assert.equal(freed.parentTaskId, null);
    // Two opposite moves at once: exactly one of them may win.
    const [a, b] = [await create("A"), await create("B")];
    const results = await Promise.all([
      edit(a, { parentTaskId: b.id }),
      edit(b, { parentTaskId: a.id }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);

    // Unknown fields and a foreign or missing task.
    await edit(moved, { archived: true }).expect(400);
    await call("get", "tasks/" + randomUUID() + "/notes").expect(404);
  }),
);

test(
  "PostgreSQL ile görev durumu, erteleme ve günlük liste",
  withDatabase,
  () =>
    harness(start, setup, async (context) => {
      const { call, db, clock, owner, signIn } = context;
      const { create, edit, listed } = await fixtures(context);
      const complete = (task: Task, date = today) =>
        call("post", `tasks/${task.id}/complete`, {
          updatedAt: task.updatedAt,
          date,
        });
      const pending = (taskId: string) =>
        db.reminder.count({ where: { taskId, sentAt: null } });

      // FR-30: completion from the master list creates the entry of that day, once.
      const task = await create("Ödev", {
        dueDateTime: "2026-12-31T12:00:00.000Z",
      });
      assert.equal(await pending(task.id), 1);
      const { body: done } = await complete(task).expect(200);
      assert.equal(done.status, "COMPLETED");
      assert.equal(done.completedOn, today);
      assert.deepEqual(await listed(task.id), [today]);
      assert.equal(await pending(task.id), 0);
      clock.set("2026-12-30T08:00:00Z");
      await signIn();
      // Repeated with the old version on the next day: the first date stays.
      const { body: again } = await complete(task, "2026-12-30").expect(200);
      assert.equal(again.completedOn, today);
      const { body: same } = await edit(done, { status: "COMPLETED" }).expect(
        200,
      );
      assert.equal(same.completedOn, today);
      assert.deepEqual(await listed(task.id), [today]);

      // FR-29: every status can be selected; reopening clears the completion date.
      const { body: open } = await edit(same, { status: "IN_PROGRESS" }).expect(
        200,
      );
      assert.equal(open.completedOn, null);
      assert.equal(await pending(task.id), 1);
      const { body: closed } = await edit(open, { status: "COMPLETED" }).expect(
        200,
      );
      assert.equal(closed.completedOn, "2026-12-30");
      assert.deepEqual(await listed(task.id), [today, "2026-12-30"]);
      const direct = await create("Zaten bitti", { status: "COMPLETED" });
      assert.equal(direct.completedOn, "2026-12-30");
      assert.deepEqual(await listed(direct.id), ["2026-12-30"]);

      // A listed task keeps its entry and its priority when it is completed.
      const planned = await create("Planlı");
      const { body: entry } = await call("post", "days/2026-12-30/tasks", {
        taskId: planned.id,
      }).expect(200);
      await call("put", `entries/${entry.id}/priority`, {
        updatedAt: entry.updatedAt,
        priorityClass: "A",
        rank: 1,
      }).expect(200);
      await complete(planned, "2026-12-31")
        .expect(400)
        .expect(code("FUTURE_DAY"));
      await complete(planned, "2026-12-30").expect(200);
      const { body: day } = await call("get", "days/2026-12-30").expect(200);
      const kept = day.entries.filter((e: any) => e.taskId === planned.id);
      assert.equal(kept.length, 1);
      assert.equal(kept[0].priorityClass, "A");
      assert.equal(kept[0].task.status, "COMPLETED");
      const stale = await create("Eski");
      await edit(stale, { title: "Yeni" }).expect(200);
      await complete(stale, "2026-12-30").expect(409);

      // FR-31: a deferred task leaves the lists until its date, then the rollover returns it.
      const later = await create("Sonra");
      for (const d of ["2026-12-30", "2026-12-31", "2027-01-02"])
        await call("post", `days/${d}/tasks`, { taskId: later.id }).expect(200);
      await edit(later, { status: "DEFERRED" })
        .expect(400)
        .expect(code("DEFER_DATE"));
      await edit(later, { deferredUntil: "2026-12-30" })
        .expect(400)
        .expect(code("DEFER_DATE"));
      const { body: deferred } = await edit(later, {
        deferredUntil: "2027-01-02",
      }).expect(200);
      assert.equal(deferred.status, "DEFERRED");
      assert.deepEqual(await listed(later.id), ["2027-01-02"]);
      await call("post", "days/2026-12-31/tasks", { taskId: later.id }).expect(
        400,
      );
      const { body: retitled } = await edit(deferred, { title: "Son" }).expect(
        200,
      );
      assert.equal(retitled.deferredUntil, "2027-01-02");
      const { body: started } = await edit(retitled, {
        status: "IN_PROGRESS",
      }).expect(200);
      assert.equal(started.deferredUntil, null);
      await edit(started, { deferredUntil: "2027-01-01" }).expect(200);
      await rollover(db, owner, "2027-01-01");
      const back = await db.task.findUniqueOrThrow({ where: { id: later.id } });
      assert.equal(back.status, "NOT_STARTED");
      assert.ok((await listed(later.id)).includes("2027-01-01"));
      assert.ok(!(await listed(later.id)).includes("2026-12-31"));
    }),
);

test("PostgreSQL ile görev filtreleri ve ayrıntıları", withDatabase, () =>
  harness(start, setup, async (context) => {
    const { call, db } = context;
    const { mission, goal, missionId, create, edit, find } =
      await fixtures(context);
    const other = await mission("Sağlıklı yaşa");
    const goalId = await goal(missionId);
    const { body: phone } = await call("post", "contexts", {
      id: randomUUID(),
      name: "@telefon",
    }).expect(200);
    const first = await create("Rapor yaz", {
      goalId,
      // 23:30 on 30 December in Istanbul.
      dueDateTime: "2026-12-30T20:30:00.000Z",
      description: "Bütçe tablosu",
    });
    // 00:30 on 31 December in Istanbul.
    await create("Ara", {
      contextIds: [phone.id],
      dueDateTime: "2026-12-30T21:30:00.000Z",
      isNextAction: true,
    });
    await create("Koş", { missionId: other, status: "IN_PROGRESS" });
    await create("Bölüm", { parentTaskId: first.id });
    const bitti = await create("Kapak", {
      parentTaskId: first.id,
      status: "COMPLETED",
    });
    const old = await create("Eski iş");
    await call("post", `tasks/${old.id}/archive`, {
      updatedAt: old.updatedAt,
      confirmed: true,
    }).expect(200);

    // FR-28: the master list has every task that is neither completed nor archived.
    const sorted = async (q?: string) => (await find(q)).sort();
    assert.deepEqual(await sorted(), ["Ara", "Bölüm", "Koş", "Rapor yaz"]);
    assert.deepEqual(await find("?archived=false").then((t) => t.length), 4);
    // Due tasks come first, by date.
    assert.deepEqual((await find()).slice(0, 2), ["Rapor yaz", "Ara"]);
    // FR-27, FR-79 and subtasks (FR-21).
    assert.deepEqual(await find("?missionId=" + other), ["Koş"]);
    assert.deepEqual(await find("?goalId=" + goalId), ["Rapor yaz"]);
    assert.deepEqual(await find("?contextId=" + phone.id), ["Ara"]);
    assert.deepEqual(await find("?isNextAction=true"), ["Ara"]);
    assert.deepEqual(await find("?status=IN_PROGRESS"), ["Koş"]);
    assert.deepEqual(await find("?status=COMPLETED"), ["Kapak"]);
    assert.deepEqual(await find("?archived=true"), ["Eski iş"]);
    assert.deepEqual(await find("?q=" + encodeURIComponent("bütçe")), [
      "Rapor yaz",
    ]);
    assert.deepEqual(await sorted("?parentTaskId=" + first.id), [
      "Bölüm",
      "Kapak",
    ]);
    assert.deepEqual(await find("?dueFrom=2026-12-30&dueTo=2026-12-30"), [
      "Rapor yaz",
    ]);
    assert.deepEqual(await find("?dueFrom=2026-12-31"), ["Ara"]);
    await call("get", "tasks?status=YOK").expect(400);
    await call("get", "tasks?owner=1").expect(400);

    // FR-22: steps are ordered, ticked and removed on their own.
    const steps = `tasks/${first.id}/checklist`;
    const [one, two] = [randomUUID(), randomUUID()];
    await call("put", `${steps}/${one}`, {
      updatedAt: null,
      text: "İkinci",
      done: false,
      position: 1,
    }).expect(200);
    const { body: step } = await call("put", `${steps}/${two}`, {
      updatedAt: null,
      text: "Birinci",
      done: false,
      position: 0,
    }).expect(200);
    const tick = { updatedAt: step.updatedAt, text: "Birinci", position: 0 };
    await call("put", `${steps}/${two}`, { ...tick, done: true }).expect(200);
    await call("put", `${steps}/${two}`, { ...tick, done: false }).expect(409);
    // A step is reachable only through its own task.
    await call("put", `tasks/${bitti.id}/checklist/${two}`, {
      ...tick,
      done: false,
    }).expect(404);
    const { body: list } = await call("get", steps).expect(200);
    assert.deepEqual(
      list.map((c: any) => [c.text, c.done]),
      [
        ["Birinci", true],
        ["İkinci", false],
      ],
    );
    await call("delete", `${steps}/${one}`, {
      updatedAt: list[1].updatedAt,
    }).expect(204);
    assert.equal((await call("get", steps).expect(200)).body.length, 1);

    // FR-32: dated notes, stored encrypted and separate from the description.
    const notes = `tasks/${first.id}/notes`;
    const { body: note } = await call("post", notes, {
      id: randomUUID(),
      text: "Giriş bölümü bitti",
    }).expect(200);
    assert.equal(note.createdAt, new Date(start).toISOString());
    const stored = await db.taskNote.findUniqueOrThrow({
      where: { id: note.id },
    });
    assert.ok(!Buffer.from(stored.textEnc).includes("Giriş"));
    assert.deepEqual((await call("get", notes).expect(200)).body, [note]);

    // FR-33: time entries have their own date and a positive duration.
    const time = `tasks/${first.id}/time`;
    const entry = { id: randomUUID(), date: "2026-12-28", durationMin: 45 };
    await call("post", time, entry).expect(200);
    await call("post", time, entry).expect(409);
    await call("post", time, {
      ...entry,
      id: randomUUID(),
      durationMin: 0,
    }).expect(400);
    await call("post", time, {
      ...entry,
      id: randomUUID(),
      date: "2026-12-30",
    })
      .expect(400)
      .expect(code("FUTURE_DAY"));
    const { body: spent } = await call("get", time).expect(200);
    assert.deepEqual(
      spent.map((t: any) => [t.date, t.durationMin]),
      [["2026-12-28", 45]],
    );
    const { body: current } = await call("get", "tasks").expect(200);
    const unchanged = current.find((t: Task) => t.id === first.id);
    assert.equal(unchanged.description, "Bütçe tablosu");
    await edit(unchanged, { title: "Rapor" }).expect(200);
  }),
);

test("PostgreSQL ile onaylı arşivleme ve kalıcı silme", withDatabase, () =>
  harness(start, setup, async (context) => {
    const { call, db } = context;
    const { create, edit, find, listed } = await fixtures(context);
    const due = { dueDateTime: "2027-01-05T12:00:00.000Z" };
    const root = await create("Kök", due);
    const child = await create("Alt", { parentTaskId: root.id, ...due });
    const leaf = await create("Alt alt", {
      parentTaskId: child.id,
      status: "COMPLETED",
    });
    const outside = await create("Dışarıda", due);
    for (const d of [today, "2026-12-31"])
      await call("post", `days/${d}/tasks`, { taskId: child.id }).expect(200);
    const past = await db.dailyPlan.create({
      data: {
        ownerId: context.owner.id,
        date: toDate("2026-12-28"),
        rolledOver: true,
      },
    });
    await db.dailyTaskEntry.create({
      data: {
        ownerId: context.owner.id,
        dailyPlanId: past.id,
        taskId: child.id,
      },
    });
    await call("post", `tasks/${child.id}/time`, {
      id: randomUUID(),
      date: today,
      durationMin: 30,
    }).expect(200);

    // FR-35: nothing happens without the confirmation or with an old version.
    const path = "tasks/" + root.id;
    const ok = { updatedAt: root.updatedAt, confirmed: true };
    await call("post", path + "/archive", { updatedAt: root.updatedAt }).expect(
      400,
    );
    await call("delete", path, { ...ok, confirmed: false }).expect(400);
    const old = { ...ok, updatedAt: "2026-01-01T00:00:00.000Z" };
    await call("post", path + "/archive", old).expect(409);
    await call("delete", path, old).expect(409);
    assert.equal(await db.task.count({ where: { archived: true } }), 0);

    // FR-34: the subtree leaves active lists; history, notes and time stay for reports.
    const { body: archived } = await call("post", path + "/archive", ok).expect(
      200,
    );
    assert.equal(archived.archived, true);
    assert.deepEqual(await find(), ["Dışarıda"]);
    assert.deepEqual((await find("?archived=true")).sort(), [
      "Alt",
      "Alt alt",
      "Kök",
    ]);
    assert.deepEqual(await listed(child.id), ["2026-12-28"]);
    assert.deepEqual(await listed(leaf.id), [today]);
    assert.equal(await db.timeEntry.count(), 1);
    const reminded = async () =>
      (await db.reminder.findMany({ where: { purpose: "TASK" } })).map(
        (r) => r.taskId,
      );
    assert.deepEqual(await reminded(), [outside.id]);
    await edit(archived, { title: "Olmaz" })
      .expect(400)
      .expect(code("TASK_ARCHIVED"));
    await call("post", path + "/notes", { id: randomUUID(), text: "x" }).expect(
      400,
    );
    await call("post", "tasks", {
      id: randomUUID(),
      missionId: root.missionId,
      title: "Arşiv altı",
      parentTaskId: root.id,
    }).expect(400);
    await call("post", path + "/archive", ok).expect(200);

    // FR-78: deleting removes the subtree with everything that depends on it.
    await call("delete", path, {
      updatedAt: archived.updatedAt,
      confirmed: true,
    }).expect(204);
    assert.deepEqual(
      (await db.task.findMany()).map((t) => t.title),
      ["Dışarıda"],
    );
    assert.equal(await db.dailyTaskEntry.count(), 0);
    assert.equal(await db.timeEntry.count(), 0);
    await call("delete", path, {
      updatedAt: archived.updatedAt,
      confirmed: true,
    }).expect(404);
    // Deleting an active task also removes its pending reminder.
    await call("delete", "tasks/" + outside.id, {
      updatedAt: outside.updatedAt,
      confirmed: true,
    }).expect(204);
    assert.deepEqual(await reminded(), []);
    assert.equal(await db.reminder.count({ where: { taskId: null } }), 0);
  }),
);
