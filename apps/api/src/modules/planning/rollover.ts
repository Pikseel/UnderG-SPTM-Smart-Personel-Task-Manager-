import type { PrismaClient, PriorityClass } from "@prisma/client";
import { transaction, type Scope } from "../../core/storage";
import type { Owner } from "../scheduler";
import { addDays, toDate, toDay } from "./days";

// DayRolloverControl (FR-31, FR-37, NFR-R2, SDD 3.6). The Scheduler only triggers it.
// Every day from the oldest plan that was not rolled over up to today runs in its own
// transaction and in date order. Repeating a day has no further effect because the
// previous plan is marked rolled over and DailyTaskEntry is unique per (plan, task).
export async function rollover(db: PrismaClient, owner: Owner, today: string) {
  const oldest = await db.dailyPlan.findFirst({
    where: {
      ownerId: owner.id,
      rolledOver: false,
      date: { lt: toDate(today) },
    },
    orderBy: { date: "asc" },
    select: { date: true },
  });
  let day = oldest ? addDays(toDay(oldest.date), 1) : today;
  for (; day <= today; day = addDays(day, 1)) {
    const current = day;
    // A failure rolls back this day and stops the catch-up; the next tick retries.
    await transaction(db, owner.id, (scope) => rollDay(scope, current, today));
  }
}

// A past day opened only for browsing has nothing to carry, so it is created closed and
// never restarts the catch-up from an old date. The rollover creates its days open.
export async function ensurePlan(
  { tx, ownerId }: Scope,
  day: string,
  today: string,
  rolling = false,
) {
  await tx.dailyPlan.createMany({
    data: [{ ownerId, date: toDate(day), rolledOver: !rolling && day < today }],
    skipDuplicates: true,
  });
  return tx.dailyPlan.findUniqueOrThrow({
    where: { ownerId_date: { ownerId, date: toDate(day) } },
  });
}

async function rollDay(scope: Scope, day: string, today: string) {
  const { tx, ownerId } = scope;
  const current = await ensurePlan(scope, day, today, true);
  const [previous] = await tx.$queryRaw<{ id: string; rolledOver: boolean }[]>`
    SELECT id, "rolledOver" FROM "DailyPlan"
    WHERE "ownerId" = ${ownerId}::uuid AND date = ${addDays(day, -1)}::date
    FOR UPDATE`;
  const open = previous && !previous.rolledOver;
  const prior = new Map<
    string,
    { priorityClass: PriorityClass | null; rank: number | null }
  >();
  if (open) {
    const entries = await tx.dailyTaskEntry.findMany({
      where: { ownerId, dailyPlanId: previous.id },
      select: { taskId: true, priorityClass: true, rank: true },
    });
    for (const { taskId, ...priority } of entries) prior.set(taskId, priority);
  }
  const deferred = await tx.task.findMany({
    where: {
      ownerId,
      status: "DEFERRED",
      archived: false,
      deferredUntil: { lte: toDate(day) },
    },
    select: { id: true },
  });
  const ids = [...new Set([...prior.keys(), ...deferred.map((t) => t.id)])];
  if (ids.length) {
    // Lock, then re-read: a completion or archive committed meanwhile wins.
    await tx.$queryRaw`
      SELECT id FROM "Task"
      WHERE "ownerId" = ${ownerId}::uuid AND id = ANY(${ids}::uuid[])
      FOR UPDATE`;
    const tasks = await tx.task.findMany({
      where: {
        ownerId,
        id: { in: ids },
        archived: false,
        status: { not: "COMPLETED" },
      },
      select: { id: true, status: true, deferredUntil: true },
    });
    const limit = toDate(day).getTime();
    const due = tasks.filter(
      (t) =>
        t.status === "DEFERRED" &&
        t.deferredUntil &&
        t.deferredUntil.getTime() <= limit,
    );
    const carried = tasks.filter(
      (t) =>
        prior.has(t.id) &&
        !(t.deferredUntil && t.deferredUntil.getTime() > limit),
    );
    if (due.length)
      await tx.task.updateMany({
        where: {
          ownerId,
          id: { in: due.map((t) => t.id) },
          status: "DEFERRED",
        },
        data: { status: "NOT_STARTED", deferredUntil: null },
      });
    const selected = new Set([...carried, ...due].map((t) => t.id));
    if (selected.size)
      await tx.dailyTaskEntry.createMany({
        // Existing entries of the day keep the user's own class and rank.
        data: [...selected].map((taskId) => ({
          ownerId,
          dailyPlanId: current.id,
          taskId,
          carriedOver: prior.has(taskId),
          priorityClass: prior.get(taskId)?.priorityClass ?? null,
          rank: prior.get(taskId)?.rank ?? null,
        })),
        skipDuplicates: true,
      });
    if (selected.size && current.rolledOver)
      // A past plan created empty while browsing now holds tasks: the next day carries them.
      await tx.dailyPlan.update({
        where: { id: current.id },
        data: { rolledOver: false },
      });
  }
  if (open)
    await tx.dailyPlan.update({
      where: { id: previous.id },
      data: { rolledOver: true },
    });
}
