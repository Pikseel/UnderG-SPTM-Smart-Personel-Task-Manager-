import type { Router } from "express";
import type { Habit as HabitRow, HabitCheck as CheckRow } from "@prisma/client";
import { z } from "zod";
import {
  localDate,
  type ClockGateway,
  type Habit,
  type HabitGrid,
} from "../../../../../packages/contracts";
import {
  checkWrite,
  Failure,
  missing,
  nextVersion,
  type Scope,
} from "../../core/storage";
import {
  addDays,
  day,
  fromTime,
  month,
  parseDay,
  timeOfDay,
  toDate,
  toDay,
  toTime,
} from "../planning/days";

const uuid = z.uuid();
const version = z.iso.datetime({ precision: 3 });
const habitInput = z.strictObject({
  updatedAt: version.nullable(),
  name: z.string().trim().min(1).max(120),
  type: z.enum(["BUILD", "QUIT"]),
  // FR-59: daily is 7 days per week, otherwise a number of days per week.
  targetDaysPerWeek: z.int().min(1).max(7),
  startDate: day,
  reminderTime: timeOfDay.nullable().optional(),
});
const checkInput = z.strictObject({
  updatedAt: version.nullable(),
  done: z.boolean(),
});
const deleteInput = z.strictObject({ updatedAt: version });

export function habitView(h: HabitRow): Habit {
  return {
    id: h.id,
    updatedAt: h.updatedAt.toISOString(),
    name: h.name,
    type: h.type,
    targetDaysPerWeek: h.targetDaysPerWeek,
    startDate: toDay(h.startDate),
    reminderTime: h.reminderTime ? fromTime(h.reminderTime) : null,
  };
}
export function checkView(c: CheckRow) {
  return {
    habitId: c.habitId,
    date: toDay(c.date),
    done: c.done,
    updatedAt: c.updatedAt.toISOString(),
  };
}

// HabitService.getMonth / ReviewService: habits active in [from, to] and their checks.
export async function habitGrid(
  { tx, ownerId }: Scope,
  from: string,
  to: string,
): Promise<HabitGrid> {
  const habits = await tx.habit.findMany({
    where: { ownerId, startDate: { lte: toDate(to) } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const checks = await tx.habitCheck.findMany({
    where: { ownerId, date: { gte: toDate(from), lte: toDate(to) } },
    orderBy: [{ date: "asc" }],
  });
  return { habits: habits.map(habitView), checks: checks.map(checkView) };
}

export function habitRoutes({ clock }: { clock: ClockGateway }) {
  return (api: Router) => {
    api.put("/habits/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt, startDate, reminderTime, ...data } = habitInput.parse(
        req.body,
      );
      const fields = {
        ...data,
        startDate: toDate(startDate),
        reminderTime: reminderTime ? toTime(reminderTime) : null,
      };
      const habit = await res.locals.run(async ({ tx, ownerId }) => {
        if (updatedAt === null)
          return tx.habit.create({ data: { id, ownerId, ...fields } });
        const previous = new Date(updatedAt);
        const result = await tx.habit.updateMany({
          where: { id, ownerId, updatedAt: previous },
          data: { ...fields, updatedAt: nextVersion(previous, clock.now()) },
        });
        await checkWrite(result, () =>
          tx.habit.findFirst({ where: { id, ownerId } }),
        );
        return tx.habit.findUniqueOrThrow({ where: { id } });
      });
      res.json(habitView(habit));
    });
    api.delete("/habits/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const previous = new Date(deleteInput.parse(req.body).updatedAt);
      await res.locals.run(async ({ tx, ownerId }) => {
        // Checks are removed with the habit (ON DELETE CASCADE).
        const result = await tx.habit.deleteMany({
          where: { id, ownerId, updatedAt: previous },
        });
        await checkWrite(result, () =>
          tx.habit.findFirst({ where: { id, ownerId } }),
        );
      });
      res.sendStatus(204);
    });
    // FR-61: the client sends the target state, so a retried request never toggles twice.
    api.put("/habits/:id/checks/:date", async (req, res) => {
      const habitId = uuid.parse(req.params.id);
      const date = parseDay(req.params.date);
      const input = checkInput.parse(req.body);
      const today = localDate(clock.now(), res.locals.session.timeZone);
      const check = await res.locals.run(async ({ tx, ownerId }) => {
        const habit = await tx.habit.findFirst({
          where: { id: habitId, ownerId },
        });
        if (!habit) return missing();
        if (date > today || date < toDay(habit.startDate))
          throw new Failure(
            400,
            "OUT_OF_RANGE",
            "Yalnızca başlangıç tarihi ile bugün arasındaki günler işaretlenebilir.",
          );
        const key = { habitId_date: { habitId, date: toDate(date) } };
        if (input.updatedAt === null)
          return tx.habitCheck.create({
            data: { habitId, ownerId, date: toDate(date), done: input.done },
          });
        const previous = new Date(input.updatedAt);
        const result = await tx.habitCheck.updateMany({
          where: { habitId, ownerId, date: toDate(date), updatedAt: previous },
          data: {
            done: input.done,
            updatedAt: nextVersion(previous, clock.now()),
          },
        });
        await checkWrite(result, () =>
          tx.habitCheck.findUnique({ where: key }),
        );
        return tx.habitCheck.findUniqueOrThrow({ where: key });
      });
      const { habitId: _, date: __, ...view } = checkView(check);
      res.json(view);
    });
    api.get("/habits/month/:month", async (req, res) => {
      const parsed = month.safeParse(req.params.month);
      if (!parsed.success)
        throw new Failure(400, "INVALID", "Ayı YYYY-AA biçiminde girin.");
      const from = parsed.data + "-01";
      const to = addDays(
        toDay(new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7), 1))),
        -1,
      );
      res.json(await res.locals.run((scope) => habitGrid(scope, from, to)));
    });
  };
}
