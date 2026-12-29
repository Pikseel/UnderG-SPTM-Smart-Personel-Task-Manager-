import type { Router } from "express";
import { z } from "zod";
import {
  localDate,
  type ClockGateway,
  type Report,
  type Suggestion,
} from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import { Failure, type Scope } from "../../core/storage";
import { readSettings } from "../account/settings";
import {
  addDays,
  day,
  parseDay,
  parseWeek,
  toDate,
  toDay,
} from "../planning/days";

const rangeInput = z.strictObject({ from: day, to: day });
const maxDays = 370;
const maxSuggestions = 5;

type Candidate = {
  id: string;
  dueDateTime: Date | null;
  importance: boolean;
  urgency: boolean;
};
type Reasons = { score: number; reasons: string[] };
// The rules are additive and shown to the owner, so every suggestion can be explained.
function rate(
  task: Candidate,
  lastDay: string,
  zone: string,
  extra: [boolean, number, string][],
): Reasons {
  const due = task.dueDateTime && localDate(task.dueDateTime, zone);
  const rules: [boolean, number, string][] = [
    [!!due && due < lastDay, 5, "son tarihi yaklaştı veya geçti"],
    [due === lastDay, 4, "son tarihi bu dönemin son günü"],
    [task.importance, 2, "önemli"],
    [task.urgency, 2, "acil"],
    ...extra,
  ];
  const hit = rules.filter(([applies]) => applies);
  return {
    score: hit.reduce((sum, [, points]) => sum + points, 0),
    reasons: hit.map(([, , reason]) => reason),
  };
}
function best(rated: (Reasons & { taskId: string })[]): Suggestion[] {
  return rated
    .filter((r) => r.score >= 3)
    .sort((a, b) => b.score - a.score || a.taskId.localeCompare(b.taskId))
    .slice(0, maxSuggestions)
    .map(({ taskId, reasons }) => {
      const text = reasons.join(", ");
      return {
        taskId,
        reason: text[0].toLocaleUpperCase("tr") + text.slice(1),
      };
    });
}
const open = {
  archived: false,
  status: { not: "COMPLETED" as const },
};

// InsightService facade (SS-13). It only reads: accepting a suggestion is a separate
// request to DailyPlanning or WeeklyReview (FR-43, FR-70).
export function insightService({ cipher }: { cipher: FieldCipher }) {
  return {
    async report(
      { tx, ownerId }: Scope,
      from: string,
      to: string,
    ): Promise<Report> {
      const range = { gte: toDate(from), lte: toDate(to) };
      const completed = await tx.task.groupBy({
        by: ["completedOn"],
        where: { ownerId, status: "COMPLETED", completedOn: range },
        _count: { _all: true },
        orderBy: { completedOn: "asc" },
      });
      const planned = await tx.dailyTaskEntry.findMany({
        where: { ownerId, dailyPlan: { is: { date: range } } },
        distinct: ["taskId"],
        select: { taskId: true },
      });
      const goals = await tx.goal.findMany({
        where: { ownerId, archivedOn: null },
        orderBy: [{ targetDate: "asc" }, { id: "asc" }],
        select: {
          id: true,
          title: true,
          completedOn: true,
          taskRows: { select: { status: true } },
        },
      });
      const entries = await tx.timeEntry.findMany({
        where: { ownerId, date: range },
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
      const missions = new Map<string, Report["timeByMission"][0]>();
      for (const { durationMin, task } of entries) {
        const known = missions.get(task.missionId);
        if (known) known.minutes += durationMin;
        else
          missions.set(task.missionId, {
            missionId: task.missionId,
            minutes: durationMin,
            title: cipher
              .open(ownerId, "Mission.statementEnc", task.mission.statementEnc)
              .trim()
              .split("\n")[0]
              .slice(0, 80),
          });
      }
      const counts = completed.map((c) => ({
        date: toDay(c.completedOn!),
        count: c._count._all,
      }));
      return {
        from,
        to,
        metrics: {
          planned: planned.length,
          completed: counts.reduce((sum, c) => sum + c.count, 0),
          trackedMinutes: entries.reduce((sum, e) => sum + e.durationMin, 0),
        },
        completedByDay: counts,
        goals: goals.map((g) => {
          const done = g.taskRows.filter(
            (t) => t.status === "COMPLETED",
          ).length;
          return {
            goalId: g.id,
            title: g.title,
            progress: g.completedOn
              ? 100
              : g.taskRows.length
                ? Math.round((done / g.taskRows.length) * 100)
                : 0,
          };
        }),
        timeByMission: [...missions.values()].sort(
          (a, b) => b.minutes - a.minutes,
        ),
      };
    },
    // FR-43: tasks of the day that are not class A yet.
    async suggestPriorities(scope: Scope, date: string): Promise<Suggestion[]> {
      const { tx, ownerId } = scope;
      const settings = await readSettings(scope);
      if (!settings.prioritySuggestions) return [];
      const entries = await tx.dailyTaskEntry.findMany({
        where: {
          ownerId,
          dailyPlan: { is: { date: toDate(date) } },
          task: { is: open },
        },
        include: { task: true },
      });
      const keyTasks = new Set(
        (
          await tx.keyTask.findMany({
            where: { ownerId, plannedDate: toDate(date) },
            select: { taskId: true },
          })
        ).map((k) => k.taskId),
      );
      return best(
        entries
          .filter((e) => e.priorityClass !== "A")
          .map((e) => ({
            taskId: e.taskId,
            ...rate(e.task, date, settings.timeZone, [
              [keyTasks.has(e.taskId), 3, "haftanın ana görevi"],
              [e.carriedOver, 1, "önceki günden devretti"],
            ]),
          })),
      );
    },
    // FR-70: tasks that are not in the plan of the given week yet.
    async suggestWeek(scope: Scope, week: string): Promise<Suggestion[]> {
      const { tx, ownerId } = scope;
      const settings = await readSettings(scope);
      if (!settings.weeklySuggestions) return [];
      const planned = async (start: string) =>
        (
          await tx.keyTask.findMany({
            where: {
              ownerId,
              weeklyPlan: { is: { weekStart: toDate(start) } },
            },
            select: { taskId: true },
          })
        ).map((k) => k.taskId);
      const lastDay = addDays(week, 6);
      const previous = new Set(await planned(addDays(week, -7)));
      const tasks = await tx.task.findMany({
        where: {
          ownerId,
          ...open,
          id: { notIn: await planned(week) },
          OR: [
            { deferredUntil: null },
            { deferredUntil: { lte: toDate(lastDay) } },
          ],
        },
      });
      return best(
        tasks.map((t) => ({
          taskId: t.id,
          ...rate(t, lastDay, settings.timeZone, [
            [previous.has(t.id), 3, "geçen haftadan kaldı"],
          ]),
        })),
      );
    },
  };
}

export function insightRoutes(deps: {
  clock: ClockGateway;
  cipher: FieldCipher;
}) {
  const service = insightService(deps);
  return (api: Router) => {
    api.get("/reports", async (req, res) => {
      const { from, to } = rangeInput.parse(req.query);
      if (to < from || to > addDays(from, maxDays))
        throw new Failure(400, "RANGE", "Geçerli bir tarih aralığı seçin.");
      res.json(
        await res.locals.run((scope) => service.report(scope, from, to)),
      );
    });
    api.get("/days/:date/suggestions", async (req, res) => {
      const date = parseDay(req.params.date);
      const past =
        date < localDate(deps.clock.now(), res.locals.session.timeZone);
      res.json(
        past
          ? []
          : await res.locals.run((scope) =>
              service.suggestPriorities(scope, date),
            ),
      );
    });
    api.get("/weeks/:week/suggestions", async (req, res) => {
      const week = parseWeek(req.params.week);
      const past =
        addDays(week, 6) <
        localDate(deps.clock.now(), res.locals.session.timeZone);
      res.json(
        past
          ? []
          : await res.locals.run((scope) => service.suggestWeek(scope, week)),
      );
    });
  };
}
