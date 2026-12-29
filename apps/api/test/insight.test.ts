import assert from "node:assert/strict";
import test from "node:test";
import { insightRoutes } from "../src/modules/insight";
import { toDate } from "../src/modules/planning/days";
import { harness, withDatabase } from "./harness";

test("PostgreSQL ile rapor ve öneriler", withDatabase, () =>
  harness(
    "2026-12-28T08:00:00Z",
    ({ clock, cipher }) => ({
      modules: [insightRoutes({ clock, cipher })],
      config: {
        supportedFeatures: ["prioritySuggestions", "weeklySuggestions"],
      },
    }),
    async ({ call, db, owner, cipher }) => {
      const ownerId = owner.id;
      const mission = await db.mission.create({
        data: {
          ownerId,
          isMain: true,
          statementEnc: cipher.seal(
            ownerId,
            "Mission.statementEnc",
            "Sağlıklı yaşa\nAyrıntılar",
          ),
          status: "ACTIVE",
          lastUpdated: new Date(),
        },
      });
      const goal = await db.goal.create({
        data: {
          ownerId,
          missionId: mission.id,
          title: "Maraton",
          description: "",
          targetDate: toDate("2027-05-01"),
          status: "ACTIVE",
        },
      });
      const task = (title: string, extra = {}) =>
        db.task.create({
          data: {
            ownerId,
            missionId: mission.id,
            title,
            description: "",
            location: "",
            estimatedEffortMin: 0,
            status: "NOT_STARTED",
            ...extra,
          },
        });
      const done = (on: string) => ({
        status: "COMPLETED",
        completedOn: toDate(on),
        goalId: goal.id,
      });
      const a = await task("Koş", done("2026-12-28"));
      await task("Yüz", done("2026-12-28"));
      await task("Eski", done("2026-11-01"));
      const due = await task("Yarına yetişecek", {
        goalId: goal.id,
        importance: true,
        dueDateTime: new Date("2026-12-28T15:00:00Z"),
      });
      const plain = await task("Sıradan");
      const key = await task("Ana görev");
      for (const [date, minutes] of [
        ["2026-12-28", 40],
        ["2026-12-29", 20],
        ["2026-11-01", 500],
      ] as const)
        await db.timeEntry.create({
          data: {
            ownerId,
            taskId: a.id,
            date: toDate(date),
            durationMin: minutes,
          },
        });
      const plan = await db.dailyPlan.create({
        data: { ownerId, date: toDate("2026-12-28") },
      });
      for (const t of [a, due, plain, key])
        await db.dailyTaskEntry.create({
          data: { ownerId, dailyPlanId: plan.id, taskId: t.id },
        });
      const role = await db.role.create({
        data: { ownerId, name: "Sporcu", description: "" },
      });
      const week = (start: string) =>
        db.weeklyPlan.create({ data: { ownerId, weekStart: toDate(start) } });
      const thisWeek = await week("2026-12-28");
      await db.keyTask.create({
        data: {
          ownerId,
          weeklyPlanId: thisWeek.id,
          taskId: key.id,
          roleId: role.id,
          plannedDate: toDate("2026-12-28"),
        },
      });

      // FR-74: the report equals the source rows of the period.
      const { body: report } = await call(
        "get",
        "reports?from=2026-12-28&to=2027-01-03",
      ).expect(200);
      assert.deepEqual(report.metrics, {
        planned: 4,
        completed: 2,
        trackedMinutes: 60,
      });
      assert.deepEqual(report.completedByDay, [
        { date: "2026-12-28", count: 2 },
      ]);
      assert.deepEqual(report.goals, [
        { goalId: goal.id, title: "Maraton", progress: 75 },
      ]);
      assert.deepEqual(report.timeByMission, [
        { missionId: mission.id, title: "Sağlıklı yaşa", minutes: 60 },
      ]);
      await call("get", "reports?from=2027-01-03&to=2026-12-28").expect(400);

      // FR-43, FR-70: off by default; reading a suggestion changes nothing.
      const day = "days/2026-12-28/suggestions";
      const next = "weeks/2027-01-04/suggestions";
      assert.deepEqual((await call("get", day).expect(200)).body, []);
      assert.deepEqual((await call("get", next).expect(200)).body, []);
      const { supportedFeatures: _, ...settings } = (
        await call("get", "settings").expect(200)
      ).body;
      await call("put", "settings", {
        ...settings,
        prioritySuggestions: true,
        weeklySuggestions: true,
      }).expect(200);
      const ids = async (path: string) =>
        (await call("get", path).expect(200)).body.map(
          (s: { taskId: string }) => s.taskId,
        );
      assert.deepEqual(await ids(day), [due.id, key.id]);
      assert.deepEqual(await ids(next), [due.id, key.id]);
      assert.deepEqual(await ids("weeks/2026-12-21/suggestions"), []);
      assert.deepEqual(await ids("days/2026-12-27/suggestions"), []);
      await call("get", "weeks/2026-12-29/suggestions").expect(400);
      assert.equal(
        await db.dailyTaskEntry.count({ where: { priorityClass: "A" } }),
        0,
      );
    },
  ),
);
