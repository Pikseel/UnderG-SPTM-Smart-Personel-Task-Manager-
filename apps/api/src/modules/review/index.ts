import type { Router } from "express";
import { z } from "zod";
import {
  localDate,
  type ClockGateway,
  type WeeklyPlan,
  type WeeklyReview,
  type WeekSummary,
} from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import {
  checkWrite,
  Failure,
  missing,
  nextVersion,
  type Scope,
} from "../../core/storage";
import { habitGrid } from "../habit";
import { planningService } from "../planning";
import { addDays, day, parseWeek, toDate, toDay } from "../planning/days";

const version = z.iso.datetime({ precision: 3 });
const planInput = z.strictObject({
  updatedAt: version.nullable(),
  keyTasks: z
    .array(
      z.strictObject({
        taskId: z.uuid(),
        roleId: z.uuid(),
        plannedDate: day.optional(),
      }),
    )
    .max(100)
    .refine((k) => new Set(k.map((t) => t.taskId)).size === k.length, {
      message: "Bir görev haftada bir kez anahtar görev olabilir.",
    }),
});
const text = z.string().max(20000);
const retroInput = z.strictObject({
  updatedAt: version.nullable(),
  wentWell: text,
  wentBadly: text,
  proudOf: text,
});

// A mission has no separate name: the first line of its text stands for it,
// cut at a word and marked with "…" when it is longer than 80 characters.
export function missionTitle(statement: string): string {
  const line = [...statement.trim().split("\n")[0].trimEnd()];
  if (line.length <= 80) return line.join("");
  const head = line.slice(0, 79).join("");
  // The cut already falls between two words when a space comes next.
  const words = /\s/.test(line[79]) ? head : head.replace(/\s+\S*$/, "");
  return words.trimEnd() + "…";
}

async function ensureWeek({ tx, ownerId }: Scope, week: string) {
  await tx.weeklyPlan.createMany({
    data: [{ ownerId, weekStart: toDate(week) }],
    skipDuplicates: true,
  });
  return tx.weeklyPlan.findUniqueOrThrow({
    where: { ownerId_weekStart: { ownerId, weekStart: toDate(week) } },
  });
}

async function planView(scope: Scope, week: string): Promise<WeeklyPlan> {
  const plan = await ensureWeek(scope, week);
  const keys = await scope.tx.keyTask.findMany({
    where: { ownerId: scope.ownerId, weeklyPlanId: plan.id },
    include: {
      task: { select: { title: true, status: true } },
      role: { select: { name: true } },
    },
    orderBy: [{ createdAt: "asc" }, { taskId: "asc" }],
  });
  return {
    id: plan.id,
    updatedAt: plan.updatedAt.toISOString(),
    weekStart: week,
    keyTasks: keys.map((k) => ({
      taskId: k.taskId,
      roleId: k.roleId,
      ...(k.plannedDate ? { plannedDate: toDay(k.plannedDate) } : {}),
      title: k.task.title,
      status: k.task.status,
      roleName: k.role.name,
    })),
  };
}

// ReviewService facade (SS-11).
export function reviewRoutes({
  clock,
  cipher,
}: {
  clock: ClockGateway;
  cipher: FieldCipher;
}) {
  const planning = planningService({ cipher });
  return (api: Router) => {
    // FR-67: completed and remaining tasks, carried-over entries, habits and time per mission.
    api.get("/weeks/:week/summary", async (req, res) => {
      const week = parseWeek(req.params.week);
      const from = toDate(week);
      const to = toDate(addDays(week, 6));
      const summary: WeekSummary = await res.locals.run(async (scope) => {
        const { tx, ownerId } = scope;
        const completed = await tx.task.count({
          where: { ownerId, completedOn: { gte: from, lte: to } },
        });
        const remaining = await tx.task.count({
          where: {
            ownerId,
            archived: false,
            status: { not: "COMPLETED" },
            dailyTaskEntryRows: {
              some: { dailyPlan: { date: { gte: from, lte: to } } },
            },
          },
        });
        const carriedOver = await tx.dailyTaskEntry.count({
          where: {
            ownerId,
            carriedOver: true,
            dailyPlan: { date: { gte: from, lte: to } },
          },
        });
        // Optional time entries: a week without them still has a summary.
        const time = await tx.timeEntry.findMany({
          where: { ownerId, date: { gte: from, lte: to } },
          select: {
            durationMin: true,
            task: {
              select: {
                missionId: true,
                mission: { select: { statementEnc: true } },
              },
            },
          },
        });
        const missions = new Map<string, WeekSummary["timeByMission"][0]>();
        for (const { durationMin, task } of time) {
          const known = missions.get(task.missionId);
          if (known) known.minutes += durationMin;
          else
            missions.set(task.missionId, {
              missionId: task.missionId,
              title: missionTitle(
                cipher.open(
                  ownerId,
                  "Mission.statementEnc",
                  task.mission.statementEnc,
                ),
              ),
              minutes: durationMin,
            });
        }
        return {
          weekStart: week,
          completed,
          remaining,
          carriedOver,
          timeByMission: [...missions.values()].sort(
            (a, b) => b.minutes - a.minutes,
          ),
          habits: await habitGrid(scope, week, addDays(week, 6)),
        };
      });
      res.json(summary);
    });
    api.get("/weeks/:week", async (req, res) => {
      const week = parseWeek(req.params.week);
      res.json(await res.locals.run((scope) => planView(scope, week)));
    });
    // FR-64, FR-65: replace the week's key tasks; dated ones join that day's list once.
    api.put("/weeks/:week", async (req, res) => {
      const week = parseWeek(req.params.week);
      const input = planInput.parse(req.body);
      const today = localDate(clock.now(), res.locals.session.timeZone);
      const end = addDays(week, 6);
      for (const k of input.keyTasks)
        if (k.plannedDate && (k.plannedDate < week || k.plannedDate > end))
          throw new Failure(
            400,
            "INVALID",
            "Planlanan gün bu haftanın içinde olmalı.",
          );
      const plan = await res.locals.run(async (scope) => {
        const { tx, ownerId } = scope;
        const existing = await tx.weeklyPlan.findUnique({
          where: { ownerId_weekStart: { ownerId, weekStart: toDate(week) } },
        });
        let id: string;
        if (input.updatedAt === null) {
          if (existing)
            throw new Failure(
              409,
              "CONFLICT",
              "Plan başka bir yerde değişti. Yenileyip yeniden deneyin.",
            );
          id = (
            await tx.weeklyPlan.create({
              data: { ownerId, weekStart: toDate(week) },
            })
          ).id;
        } else {
          if (!existing) return missing();
          const previous = new Date(input.updatedAt);
          const result = await tx.weeklyPlan.updateMany({
            where: { id: existing.id, ownerId, updatedAt: previous },
            data: { updatedAt: nextVersion(previous, clock.now()) },
          });
          await checkWrite(result, async () => true);
          id = existing.id;
        }
        const taskIds = input.keyTasks.map((k) => k.taskId);
        const roleIds = [...new Set(input.keyTasks.map((k) => k.roleId))];
        const [tasks, roles] = await Promise.all([
          tx.task.count({ where: { ownerId, id: { in: taskIds } } }),
          tx.role.count({ where: { ownerId, id: { in: roleIds } } }),
        ]);
        if (tasks !== taskIds.length || roles !== roleIds.length)
          return missing();
        await tx.keyTask.deleteMany({ where: { ownerId, weeklyPlanId: id } });
        await tx.keyTask.createMany({
          data: input.keyTasks.map((k) => ({
            ownerId,
            weeklyPlanId: id,
            taskId: k.taskId,
            roleId: k.roleId,
            plannedDate: k.plannedDate ? toDate(k.plannedDate) : null,
          })),
        });
        for (const k of input.keyTasks) {
          if (!k.plannedDate || k.plannedDate < today) continue;
          const already = await tx.dailyTaskEntry.findFirst({
            where: {
              ownerId,
              taskId: k.taskId,
              dailyPlan: { date: toDate(k.plannedDate) },
            },
          });
          if (!already)
            await planning.addTask(scope, k.plannedDate, k.taskId, today);
        }
        return planView(scope, week);
      });
      res.json(plan);
    });
    api.get("/weeks/:week/review", async (req, res) => {
      const week = parseWeek(req.params.week);
      const review = await res.locals.run(({ tx, ownerId }) =>
        tx.weeklyReview.findFirst({
          where: { ownerId, weeklyPlan: { weekStart: toDate(week) } },
        }),
      );
      if (!review) return missing();
      res.json(reviewView(review, week));
    });
    // FR-68: the three retrospective answers, encrypted at rest.
    api.put("/weeks/:week/review", async (req, res) => {
      const week = parseWeek(req.params.week);
      const { updatedAt, ...answers } = retroInput.parse(req.body);
      const review = await res.locals.run(async (scope) => {
        const { tx, ownerId } = scope;
        const plan = await ensureWeek(scope, week);
        const data = {
          wentWellEnc: cipher.seal(
            ownerId,
            "WeeklyReview.wentWellEnc",
            answers.wentWell,
          ),
          wentBadlyEnc: cipher.seal(
            ownerId,
            "WeeklyReview.wentBadlyEnc",
            answers.wentBadly,
          ),
          proudOfEnc: cipher.seal(
            ownerId,
            "WeeklyReview.proudOfEnc",
            answers.proudOf,
          ),
        };
        if (updatedAt === null)
          return tx.weeklyReview.create({
            data: { ownerId, weeklyPlanId: plan.id, ...data },
          });
        const previous = new Date(updatedAt);
        const result = await tx.weeklyReview.updateMany({
          where: { ownerId, weeklyPlanId: plan.id, updatedAt: previous },
          data: { ...data, updatedAt: nextVersion(previous, clock.now()) },
        });
        await checkWrite(result, () =>
          tx.weeklyReview.findUnique({ where: { weeklyPlanId: plan.id } }),
        );
        return tx.weeklyReview.findUniqueOrThrow({
          where: { weeklyPlanId: plan.id },
        });
      });
      res.json(reviewView(review, week));
    });
  };
  function reviewView(
    r: {
      ownerId: string;
      updatedAt: Date;
      wentWellEnc: Uint8Array;
      wentBadlyEnc: Uint8Array;
      proudOfEnc: Uint8Array;
    },
    week: string,
  ): WeeklyReview {
    return {
      updatedAt: r.updatedAt.toISOString(),
      weekStart: week,
      wentWell: cipher.open(
        r.ownerId,
        "WeeklyReview.wentWellEnc",
        r.wentWellEnc,
      ),
      wentBadly: cipher.open(
        r.ownerId,
        "WeeklyReview.wentBadlyEnc",
        r.wentBadlyEnc,
      ),
      proudOf: cipher.open(r.ownerId, "WeeklyReview.proudOfEnc", r.proudOfEnc),
    };
  }
}
