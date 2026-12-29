import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient, type TaskStatus } from "@prisma/client";
import request from "supertest";
import { createApp } from "../src/app";
import { FieldCipher } from "../src/core/encryption";
import { byPriority, planningRoutes, rollover } from "../src/modules/planning";
import { addDays, parseWeek, toDate } from "../src/modules/planning/days";
import { habitRoutes } from "../src/modules/habit";
import { missionTitle, reviewRoutes } from "../src/modules/review";
import { appointmentService, appointmentsOn } from "../src/modules/appointment";
import { instantOf } from "../../../packages/contracts";

const startOfDay = (day: string, zone: string) =>
  instantOf(day, "00:00:00.000", zone);

test("öncelik sırası, gün aritmetiği ve yerel gün başlangıcı", () => {
  const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, n));
  const rows = [
    { priorityClass: null, rank: null, createdAt: at(1) },
    { priorityClass: "B", rank: 1, createdAt: at(2) },
    { priorityClass: "A", rank: 2, createdAt: at(3) },
    { priorityClass: "A", rank: null, createdAt: at(4) },
    { priorityClass: "A", rank: 1, createdAt: at(5) },
    { priorityClass: "C", rank: 1, createdAt: at(6) },
  ] as Parameters<typeof byPriority>[0][];
  assert.deepEqual(
    rows.sort(byPriority).map((r) => (r.priorityClass ?? "-") + (r.rank ?? "")),
    ["A1", "A2", "A", "B1", "C1", "-"],
  );
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(parseWeek("2026-12-21"), "2026-12-21");
  assert.throws(() => parseWeek("2026-12-22"), { status: 400 });
  assert.throws(() => parseWeek("2026-02-30"), { status: 400 });
  assert.equal(
    startOfDay("2026-12-21", "Europe/Istanbul").toISOString(),
    "2026-12-20T21:00:00.000Z",
  );
  assert.equal(
    startOfDay("2026-03-29", "Europe/Berlin").toISOString(),
    "2026-03-28T23:00:00.000Z",
  );
  assert.equal(
    startOfDay("2026-03-30", "Europe/Berlin").toISOString(),
    "2026-03-29T22:00:00.000Z",
  );
  assert.equal(
    startOfDay("2026-11-02", "America/New_York").toISOString(),
    "2026-11-02T05:00:00.000Z",
  );
});

test("misyon başlığı ilk satırdır ve kelime sınırında kısalır", () => {
  assert.equal(
    missionTitle("  Düzenli öğren \nHer gün ilerle."),
    "Düzenli öğren",
  );
  assert.equal(missionTitle("a".repeat(80)), "a".repeat(80));
  // Cut inside a word: the whole word is dropped.
  assert.equal(
    missionTitle("a".repeat(70) + " " + "b".repeat(20)),
    "a".repeat(70) + "…",
  );
  // Cut exactly between two words: the last word stays.
  assert.equal(
    missionTitle("a".repeat(70) + " " + "b".repeat(8) + " son"),
    "a".repeat(70) + " " + "b".repeat(8) + "…",
  );
  // One long word has no boundary, and an emoji is never split.
  assert.equal(missionTitle("a".repeat(90)), "a".repeat(79) + "…");
  assert.equal(missionTitle("🌱".repeat(90)), "🌱".repeat(79) + "…");
});

test(
  "PostgreSQL ile günlük plan, gün devri, alışkanlık ve haftalık inceleme",
  { skip: process.env.SPTM_TEST_DB !== "1" },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(["db", "127.0.0.1", "localhost"].includes(url.hostname));
    const schema = "sptm_test_" + randomUUID().replaceAll("-", "");
    url.searchParams.set("schema", schema);
    const address = url.toString();
    execFileSync(
      process.execPath,
      [process.env.npm_execpath!, "run", "db:migrate"],
      {
        env: { ...process.env, DATABASE_URL: address, DIRECT_URL: address },
      },
    );
    const db = new PrismaClient({ datasourceUrl: address });
    let now = Date.parse("2026-12-21T13:00:00Z");
    const clock = { now: () => new Date(now) };
    const cipher = new FieldCipher("ab".repeat(32));
    const api = request(
      createApp(
        db,
        {
          origin: "http://localhost:5173",
          timeZone: "Europe/Istanbul",
          secret: randomUUID(),
          cipher,
          clock,
          verify: async (subject) => ({
            subject,
            name: "Sahip",
            email: subject + "@example.invalid",
          }),
        },
        [
          planningRoutes({
            clock,
            cipher,
            appointmentsOn: appointmentsOn(
              appointmentService({ clock, cipher }),
            ),
          }),
          habitRoutes({ clock }),
          reviewRoutes({ clock, cipher }),
        ],
      ),
    );
    try {
      const { body } = await api
        .post("/api/auth/google")
        .send({ client: "android", googleIdToken: "owner" })
        .expect(200);
      const auth = "Bearer " + body.token;
      const owner = {
        id: body.session.id as string,
        timeZone: "Europe/Istanbul",
      };
      const call = (
        method: "get" | "post" | "put" | "delete",
        path: string,
        data?: object,
      ) => {
        const r = api[method]("/api/" + path).set("Authorization", auth);
        return data ? r.send(data) : r;
      };
      // TaskService (SS-6) is not merged yet: tasks are stored rows, as the plan allows.
      const mission = await db.mission.create({
        data: {
          ownerId: owner.id,
          isMain: true,
          statementEnc: cipher.seal(
            owner.id,
            "Mission.statementEnc",
            "Düzenli öğren\nHer gün biraz ilerle.",
          ),
          status: "ACTIVE",
          lastUpdated: new Date(now),
        },
      });
      const task = (
        title: string,
        status: TaskStatus = "NOT_STARTED",
        extra = {},
      ) =>
        db.task.create({
          data: {
            ownerId: owner.id,
            missionId: mission.id,
            title,
            description: "",
            location: "",
            estimatedEffortMin: 30,
            status,
            ...extra,
          },
        });

      // --- Rollover: three missed days, in order, idempotent (FR-31, FR-37, FR-46, NFR-R2).
      const open = await task("Açık A2");
      const done = await task("Tamamlandı", "COMPLETED", {
        completedOn: toDate("2026-12-17"),
      });
      const archived = await task("Arşivlendi", "NOT_STARTED", {
        archived: true,
      });
      const later = await task("İleri erteleme", "DEFERRED", {
        deferredUntil: toDate("2026-12-25"),
      });
      const due = await task("Vadesi gelen erteleme", "DEFERRED", {
        deferredUntil: toDate("2026-12-19"),
      });
      const mine = await task("Bugün B1");
      const start = await db.dailyPlan.create({
        data: { ownerId: owner.id, date: toDate("2026-12-17") },
      });
      for (const [t, priorityClass, rank] of [
        [open, "A", 2],
        [done, "A", 1],
        [archived, "B", 1],
        [later, "C", 1],
        [mine, "C", 3],
      ] as const)
        await db.dailyTaskEntry.create({
          data: {
            ownerId: owner.id,
            dailyPlanId: start.id,
            taskId: t.id,
            priorityClass,
            rank,
          },
        });
      // The user already ordered the current day before the rollover ran.
      const today = await db.dailyPlan.create({
        data: { ownerId: owner.id, date: toDate("2026-12-20") },
      });
      await db.dailyTaskEntry.create({
        data: {
          ownerId: owner.id,
          dailyPlanId: today.id,
          taskId: mine.id,
          priorityClass: "B",
          rank: 1,
        },
      });
      await rollover(db, owner, "2026-12-20");
      const snapshot = async () =>
        (
          await db.dailyPlan.findMany({
            where: { ownerId: owner.id },
            orderBy: { date: "asc" },
            include: { dailyTaskEntryRows: { include: { task: true } } },
          })
        ).map((p) => ({
          date: p.date.toISOString().slice(0, 10),
          rolledOver: p.rolledOver,
          entries: p.dailyTaskEntryRows
            .map((e) =>
              [e.task.title, e.priorityClass, e.rank, e.carriedOver].join("|"),
            )
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
        }));
      const first = await snapshot();
      assert.deepEqual(first, [
        {
          date: "2026-12-17",
          rolledOver: true,
          entries: [
            "Arşivlendi|B|1|false",
            "Açık A2|A|2|false",
            "Bugün B1|C|3|false",
            "Tamamlandı|A|1|false",
            "İleri erteleme|C|1|false",
          ],
        },
        {
          date: "2026-12-18",
          rolledOver: true,
          entries: ["Açık A2|A|2|true", "Bugün B1|C|3|true"],
        },
        {
          date: "2026-12-19",
          rolledOver: true,
          entries: [
            "Açık A2|A|2|true",
            "Bugün B1|C|3|true",
            "Vadesi gelen erteleme|||false",
          ],
        },
        {
          date: "2026-12-20",
          rolledOver: false,
          entries: [
            "Açık A2|A|2|true",
            "Bugün B1|B|1|false",
            "Vadesi gelen erteleme|||true",
          ],
        },
      ]);
      const reactivated = await db.task.findUniqueOrThrow({
        where: { id: due.id },
      });
      assert.equal(reactivated.status, "NOT_STARTED");
      assert.equal(reactivated.deferredUntil, null);
      assert.equal(
        (await db.task.findUniqueOrThrow({ where: { id: later.id } })).status,
        "DEFERRED",
      );
      await rollover(db, owner, "2026-12-20");
      await Promise.all([
        rollover(db, owner, "2026-12-20"),
        rollover(db, owner, "2026-12-20"),
      ]);
      assert.deepEqual(await snapshot(), first);

      // Next day: a task completed in the meantime is not carried.
      await db.task.update({
        where: { id: mine.id },
        data: { status: "COMPLETED", completedOn: toDate("2026-12-20") },
      });
      await rollover(db, owner, "2026-12-21");
      const day = await call("get", "days/2026-12-21").expect(200);
      assert.deepEqual(
        day.body.entries.map((e: { task: { title: string } }) => e.task.title),
        ["Açık A2", "Vadesi gelen erteleme"],
      );
      assert.equal(day.body.note, null);
      assert.deepEqual(day.body.appointments, []);

      // --- Daily list operations (FR-36, FR-38–FR-42, FR-44, FR-45).
      const fresh = await task("Yeni görev");
      const added = await call("post", "days/2026-12-21/tasks", {
        taskId: fresh.id,
      }).expect(200);
      assert.equal(added.body.carriedOver, false);
      assert.equal(added.body.priorityClass, null);
      await call("post", "days/2026-12-21/tasks", { taskId: fresh.id }).expect(
        409,
      );
      await call("post", "days/2026-12-20/tasks", { taskId: fresh.id }).expect(
        400,
      );
      await call("post", "days/2026-12-24/tasks", { taskId: later.id }).expect(
        400,
      );
      await call("post", "days/2026-12-21/tasks", {
        taskId: archived.id,
      }).expect(400);
      await call("post", "days/2026-12-21/tasks", {
        taskId: randomUUID(),
      }).expect(404);
      await call("post", "days/2026-12-21/tasks", { taskId: "x" }).expect(400);
      await call("get", "days/2026-13-01").expect(400);
      const priority = {
        updatedAt: added.body.updatedAt,
        priorityClass: "A",
        rank: 1,
      };
      const ranked = await call(
        "put",
        `entries/${added.body.id}/priority`,
        priority,
      ).expect(200);
      await call("put", `entries/${added.body.id}/priority`, priority).expect(
        409,
      );
      await call("put", `entries/${randomUUID()}/priority`, priority).expect(
        404,
      );
      await call("put", `entries/${added.body.id}/priority`, {
        ...priority,
        priorityClass: "D",
      }).expect(400);
      assert.equal(ranked.body.rank, 1);
      const yesterday = (await call("get", "days/2026-12-20").expect(200)).body;
      await call("put", `entries/${yesterday.entries[0].id}/priority`, {
        updatedAt: yesterday.entries[0].updatedAt,
        priorityClass: "C",
        rank: 9,
      }).expect(400);
      const ordered = (await call("get", "days/2026-12-21").expect(200)).body
        .entries;
      assert.deepEqual(
        ordered.map((e: { task: { title: string } }) => e.task.title),
        ["Yeni görev", "Açık A2", "Vadesi gelen erteleme"],
      );
      assert.equal(
        (await call("get", "days/2026-12-21/unfinished-a").expect(200)).body,
        true,
      );
      assert.equal(
        (await call("get", "days/2026-11-15/unfinished-a").expect(200)).body,
        false,
      );

      const note = await call("put", "days/2026-12-21/note", {
        updatedAt: null,
        text: "Gizli not",
      }).expect(200);
      await call("put", "days/2026-12-21/note", {
        updatedAt: null,
        text: "Tekrar",
      }).expect(409);
      const edited = await call("put", "days/2026-12-21/note", {
        updatedAt: note.body.updatedAt,
        text: "Düzenlendi",
      }).expect(200);
      await call("put", "days/2026-12-21/note", {
        updatedAt: note.body.updatedAt,
        text: "Eski",
      }).expect(409);
      assert.equal(edited.body.text, "Düzenlendi");
      const stored = await db.dailyNote.findFirstOrThrow({
        where: { ownerId: owner.id },
      });
      assert.ok(
        !Buffer.from(stored.textEnc).toString("utf8").includes("Düzenlendi"),
      );
      assert.equal(
        (await call("get", "days/2026-12-21").expect(200)).body.note.text,
        "Düzenlendi",
      );

      // Browsing an old empty day does not restart the catch-up from that date.
      await call("get", "days/2026-11-01").expect(200);
      const before = await db.dailyTaskEntry.count();
      await rollover(db, owner, "2026-12-21");
      assert.equal(await db.dailyTaskEntry.count(), before);

      // --- Habits (FR-59–FR-62): create, retried check, month grid and deletion.
      const habitId = randomUUID();
      const habit = {
        updatedAt: null,
        name: "Kitap oku",
        type: "BUILD",
        targetDaysPerWeek: 5,
        startDate: "2026-12-01",
        reminderTime: "21:30",
      };
      const created = await call("put", `habits/${habitId}`, habit).expect(200);
      assert.equal(created.body.reminderTime, "21:30");
      await call("put", `habits/${habitId}`, habit).expect(409);
      await call("put", `habits/${habitId}`, {
        ...habit,
        targetDaysPerWeek: 8,
      }).expect(400);
      const renamed = await call("put", `habits/${habitId}`, {
        ...habit,
        updatedAt: created.body.updatedAt,
        name: "Kitap oku (30 dk)",
        reminderTime: null,
      }).expect(200);
      assert.equal(renamed.body.reminderTime, null);
      const check = await call("put", `habits/${habitId}/checks/2026-12-21`, {
        updatedAt: null,
        done: true,
      }).expect(200);
      // A retried request with the same version is rejected instead of toggling back.
      await call("put", `habits/${habitId}/checks/2026-12-21`, {
        updatedAt: null,
        done: true,
      }).expect(409);
      const undone = await call("put", `habits/${habitId}/checks/2026-12-21`, {
        updatedAt: check.body.updatedAt,
        done: false,
      }).expect(200);
      assert.equal(undone.body.done, false);
      await call("put", `habits/${habitId}/checks/2026-12-21`, {
        updatedAt: check.body.updatedAt,
        done: false,
      }).expect(409);
      await call("put", `habits/${habitId}/checks/2026-12-22`, {
        updatedAt: null,
        done: true,
      }).expect(400);
      await call("put", `habits/${habitId}/checks/2026-11-30`, {
        updatedAt: null,
        done: true,
      }).expect(400);
      await call("put", `habits/${habitId}/checks/2026-12-20`, {
        updatedAt: null,
        done: true,
      }).expect(200);
      const grid = (await call("get", "habits/month/2026-12").expect(200)).body;
      assert.equal(grid.habits.length, 1);
      assert.deepEqual(
        grid.checks.map((c: { date: string; done: boolean }) => [
          c.date,
          c.done,
        ]),
        [
          ["2026-12-20", true],
          ["2026-12-21", false],
        ],
      );
      assert.deepEqual(
        (await call("get", "habits/month/2026-11").expect(200)).body,
        { habits: [], checks: [] },
      );
      await call("get", "habits/month/2026-13").expect(400);

      // --- Weekly plan and review (FR-64, FR-65, FR-67, FR-68, FR-71).
      const role = await db.role.create({
        data: { ownerId: owner.id, name: "Öğrenci", description: "" },
      });
      const keyTask = await task("Proje raporu");
      const week = (await call("get", "weeks/2026-12-21").expect(200)).body;
      assert.deepEqual(week.keyTasks, []);
      await call("get", "weeks/2026-12-22").expect(400);
      const plan = {
        updatedAt: week.updatedAt,
        keyTasks: [
          { taskId: keyTask.id, roleId: role.id, plannedDate: "2026-12-23" },
        ],
      };
      const saved = await call("put", "weeks/2026-12-21", plan).expect(200);
      assert.equal(saved.body.keyTasks[0].roleName, "Öğrenci");
      await call("put", "weeks/2026-12-21", plan).expect(409);
      await call("put", "weeks/2026-12-21", {
        ...plan,
        updatedAt: null,
      }).expect(409);
      const again = await call("put", "weeks/2026-12-21", {
        ...plan,
        updatedAt: saved.body.updatedAt,
      }).expect(200);
      assert.equal(again.body.keyTasks.length, 1);
      const planned = (await call("get", "days/2026-12-23").expect(200)).body
        .entries;
      assert.deepEqual(
        planned.map((e: { taskId: string }) => e.taskId),
        [keyTask.id],
      );
      await call("put", "weeks/2026-12-21", {
        updatedAt: again.body.updatedAt,
        keyTasks: [
          { taskId: keyTask.id, roleId: role.id, plannedDate: "2026-12-29" },
        ],
      }).expect(400);
      await call("put", "weeks/2026-12-21", {
        updatedAt: again.body.updatedAt,
        keyTasks: [{ taskId: keyTask.id, roleId: randomUUID() }],
      }).expect(404);

      await call("get", "weeks/2026-12-21/review").expect(404);
      const answers = {
        wentWell: "Rapor",
        wentBadly: "Uyku",
        proudOf: "Düzen",
      };
      const review = await call("put", "weeks/2026-12-21/review", {
        updatedAt: null,
        ...answers,
      }).expect(200);
      await call("put", "weeks/2026-12-21/review", {
        updatedAt: null,
        ...answers,
      }).expect(409);
      await call("put", "weeks/2026-12-21/review", {
        updatedAt: review.body.updatedAt,
        ...answers,
        proudOf: "Düzenli çalıştım",
      }).expect(200);
      const read = (await call("get", "weeks/2026-12-21/review").expect(200))
        .body;
      assert.equal(read.proudOf, "Düzenli çalıştım");
      assert.equal(read.weekStart, "2026-12-21");
      const retro = await db.weeklyReview.findFirstOrThrow({
        where: { ownerId: owner.id },
      });
      assert.ok(
        !Buffer.from(retro.proudOfEnc).toString("utf8").includes("Düzenli"),
      );

      const summary = (
        await call("get", "weeks/2026-12-14/summary").expect(200)
      ).body;
      assert.equal(summary.completed, 2);
      assert.equal(summary.carriedOver, 6);
      assert.equal(summary.habits.checks.length, 1);
      assert.deepEqual(summary.timeByMission, []);
      // Time entries are grouped by mission, longest first; other weeks are left out.
      const second = await db.mission.create({
        data: {
          ownerId: owner.id,
          parentMissionId: mission.id,
          statementEnc: cipher.seal(
            owner.id,
            "Mission.statementEnc",
            "Sağlıklı kal",
          ),
          status: "ACTIVE",
          lastUpdated: new Date(now),
        },
      });
      const run = await task("Koşu", "NOT_STARTED", { missionId: second.id });
      for (const [taskId, date, durationMin] of [
        [open.id, "2026-12-14", 30],
        [open.id, "2026-12-20", 45],
        [run.id, "2026-12-16", 90],
        [run.id, "2026-12-21", 500],
      ] as const)
        await db.timeEntry.create({
          data: { ownerId: owner.id, taskId, date: toDate(date), durationMin },
        });
      const timed = (await call("get", "weeks/2026-12-14/summary").expect(200))
        .body;
      assert.deepEqual(timed.timeByMission, [
        { missionId: second.id, title: "Sağlıklı kal", minutes: 90 },
        { missionId: mission.id, title: "Düzenli öğren", minutes: 75 },
      ]);

      // Deleting a habit removes its checks; a stale version is rejected.
      await call("delete", `habits/${habitId}`, {
        updatedAt: created.body.updatedAt,
      }).expect(409);
      await call("delete", `habits/${habitId}`, {
        updatedAt: renamed.body.updatedAt,
      }).expect(204);
      assert.equal(await db.habitCheck.count({ where: { habitId } }), 0);
      await call("delete", `habits/${habitId}`, {
        updatedAt: renamed.body.updatedAt,
      }).expect(404);
      now += 1;
    } finally {
      await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
      await db.$disconnect();
    }
  },
);
