import type { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  localDate,
  type Appointment,
  type ClockGateway,
  type DailyEntry,
  type DailyPlan,
  type Note,
} from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import {
  checkWrite,
  Failure,
  missing,
  nextVersion,
  type Scope,
} from "../../core/storage";
import { parseDay, toDate, toDay, addDays } from "./days";
import { ensurePlan } from "./rollover";

export { rollover } from "./rollover";

// Appointments are owned by AppointmentManagement (SS-8). The day view composes them at
// the API layer through this port, so DailyPlanning never reads calendar internals.
export type AppointmentsOn = (
  scope: Scope,
  day: string,
  timeZone: string,
) => Promise<Appointment[]>;
export type PlanningDeps = {
  clock: ClockGateway;
  cipher: FieldCipher;
  appointmentsOn?: AppointmentsOn;
};

const uuid = z.uuid();
const order = { A: 0, B: 1, C: 2 } as const;
const entryInclude = {
  task: {
    select: {
      updatedAt: true,
      title: true,
      status: true,
      archived: true,
      completedOn: true,
      dueDateTime: true,
      missionId: true,
    },
  },
} satisfies Prisma.DailyTaskEntryInclude;
type EntryRow = Prisma.DailyTaskEntryGetPayload<{
  include: typeof entryInclude;
}>;

export function entryView(e: EntryRow): DailyEntry {
  return {
    id: e.id,
    updatedAt: e.updatedAt.toISOString(),
    taskId: e.taskId,
    priorityClass: e.priorityClass,
    rank: e.rank,
    carriedOver: e.carriedOver,
    task: {
      updatedAt: e.task.updatedAt.toISOString(),
      title: e.task.title,
      status: e.task.status,
      archived: e.task.archived,
      completedOn: e.task.completedOn ? toDay(e.task.completedOn) : null,
      dueDateTime: e.task.dueDateTime?.toISOString() ?? null,
      missionId: e.task.missionId,
    },
  };
}
// FR-41: priority class first, then rank; unclassified and unranked entries last.
export function byPriority(a: EntryRow, b: EntryRow) {
  const cls = (e: EntryRow) => (e.priorityClass ? order[e.priorityClass] : 3);
  const rank = (e: EntryRow) => e.rank ?? Number.MAX_SAFE_INTEGER;
  return (
    cls(a) - cls(b) ||
    rank(a) - rank(b) ||
    a.createdAt.getTime() - b.createdAt.getTime()
  );
}

function closedDay(): never {
  throw new Failure(
    400,
    "PAST_DAY",
    "Geçmiş günlerin listesi ve öncelikleri değiştirilemez.",
  );
}

// PlanningService facade (SS-7). `today` is the owner's local date of the request.
export function planningService({ cipher }: Pick<PlanningDeps, "cipher">) {
  async function addTask(
    scope: Scope,
    day: string,
    taskId: string,
    today: string,
  ) {
    if (day < today) closedDay();
    const { tx, ownerId } = scope;
    const task = await tx.task.findFirst({ where: { id: taskId, ownerId } });
    if (!task) return missing();
    if (task.archived || task.status === "COMPLETED")
      throw new Failure(
        400,
        "TASK_CLOSED",
        "Tamamlanmış veya arşivlenmiş görev listeye eklenemez.",
      );
    if (task.deferredUntil && toDay(task.deferredUntil) > day)
      throw new Failure(
        400,
        "DEFERRED",
        "Görev " + toDay(task.deferredUntil) + " tarihine ertelenmiş.",
      );
    const plan = await ensurePlan(scope, day, today);
    return tx.dailyTaskEntry.create({
      data: { ownerId, dailyPlanId: plan.id, taskId },
      include: entryInclude,
    });
  }
  function noteView(n: {
    id: string;
    updatedAt: Date;
    createdAt: Date;
    ownerId: string;
    textEnc: Uint8Array;
  }): Note {
    return {
      id: n.id,
      updatedAt: n.updatedAt.toISOString(),
      createdAt: n.createdAt.toISOString(),
      text: cipher.open(n.ownerId, "DailyNote.textEnc", n.textEnc),
    };
  }
  return { addTask, noteView };
}

const priorityInput = z.strictObject({
  updatedAt: z.iso.datetime({ precision: 3 }),
  priorityClass: z.enum(["A", "B", "C"]),
  rank: z.int().min(1).max(999),
});
const noteInput = z.strictObject({
  updatedAt: z.iso.datetime({ precision: 3 }).nullable(),
  text: z.string().max(20000),
});
const taskRef = z.strictObject({ taskId: uuid });

export function planningRoutes(deps: PlanningDeps) {
  const { clock, cipher } = deps;
  const service = planningService(deps);
  const appointmentsOn = deps.appointmentsOn ?? storedAppointments;
  return (api: Router) => {
    const today = (zone: string) => localDate(clock.now(), zone);
    api.get("/days/:date", async (req, res) => {
      const day = parseDay(req.params.date);
      const zone = res.locals.session.timeZone;
      const plan: DailyPlan = await res.locals.run(async (scope) => {
        const row = await ensurePlan(scope, day, today(zone));
        const entries = await scope.tx.dailyTaskEntry.findMany({
          where: { ownerId: scope.ownerId, dailyPlanId: row.id },
          include: entryInclude,
        });
        const note = await scope.tx.dailyNote.findUnique({
          where: { dailyPlanId: row.id },
        });
        return {
          id: row.id,
          updatedAt: row.updatedAt.toISOString(),
          date: day,
          entries: entries.sort(byPriority).map(entryView),
          note: note ? service.noteView(note) : null,
          appointments: await appointmentsOn(scope, day, zone),
        };
      });
      res.json(plan);
    });
    api.post("/days/:date/tasks", async (req, res) => {
      const day = parseDay(req.params.date);
      const { taskId } = taskRef.parse(req.body);
      const zone = res.locals.session.timeZone;
      const entry = await res.locals.run((scope) =>
        service.addTask(scope, day, taskId, today(zone)),
      );
      res.json(entryView(entry));
    });
    api.put("/entries/:id/priority", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = priorityInput.parse(req.body);
      const zone = res.locals.session.timeZone;
      const entry = await res.locals.run(async ({ tx, ownerId }) => {
        const found = await tx.dailyTaskEntry.findFirst({
          where: { id, ownerId },
          include: { dailyPlan: { select: { date: true } } },
        });
        if (!found) return missing();
        if (toDay(found.dailyPlan.date) < today(zone)) closedDay();
        const version = new Date(input.updatedAt);
        const result = await tx.dailyTaskEntry.updateMany({
          where: { id, ownerId, updatedAt: version },
          data: {
            priorityClass: input.priorityClass,
            rank: input.rank,
            updatedAt: nextVersion(version, clock.now()),
          },
        });
        await checkWrite(result, async () => true);
        return tx.dailyTaskEntry.findUniqueOrThrow({
          where: { id },
          include: entryInclude,
        });
      });
      res.json(entryView(entry));
    });
    api.put("/days/:date/note", async (req, res) => {
      const day = parseDay(req.params.date);
      const input = noteInput.parse(req.body);
      const zone = res.locals.session.timeZone;
      const note = await res.locals.run(async (scope) => {
        const { tx, ownerId } = scope;
        const plan = await ensurePlan(scope, day, today(zone));
        const textEnc = cipher.seal(ownerId, "DailyNote.textEnc", input.text);
        // FR-45: one note per date; the first save sends updatedAt null.
        if (input.updatedAt === null)
          return tx.dailyNote.create({
            data: { ownerId, dailyPlanId: plan.id, textEnc },
          });
        const version = new Date(input.updatedAt);
        const result = await tx.dailyNote.updateMany({
          where: { ownerId, dailyPlanId: plan.id, updatedAt: version },
          data: { textEnc, updatedAt: nextVersion(version, clock.now()) },
        });
        await checkWrite(result, () =>
          tx.dailyNote.findUnique({ where: { dailyPlanId: plan.id } }),
        );
        return tx.dailyNote.findUniqueOrThrow({
          where: { dailyPlanId: plan.id },
        });
      });
      res.json(service.noteView(note));
    });
    api.get("/days/:date/unfinished-a", async (req, res) => {
      const day = parseDay(req.params.date);
      const count = await res.locals.run(({ tx, ownerId }) =>
        tx.dailyTaskEntry.count({
          where: {
            ownerId,
            priorityClass: "A",
            dailyPlan: { date: toDate(day) },
            task: { status: { not: "COMPLETED" }, archived: false },
          },
        }),
      );
      res.json(count > 0);
    });
  };
}

// Offset of a time zone at an instant, in milliseconds.
function offset(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return (
    Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    ) -
    Math.floor(at / 1000) * 1000
  );
}
// UTC instant of local midnight at the start of `day` in `timeZone`.
export function startOfDay(day: string, timeZone: string) {
  const guess = toDate(day).getTime();
  let at = guess - offset(guess, timeZone);
  at = guess - offset(at, timeZone);
  return new Date(at);
}

// Read-only default until AppointmentService (SS-8) is registered: single appointments
// that overlap the owner's local day. Recurrence expansion belongs to SS-8.
const storedAppointments: AppointmentsOn = async (
  { tx, ownerId },
  day,
  zone,
) => {
  const from = startOfDay(day, zone);
  const to = startOfDay(addDays(day, 1), zone);
  const rows = await tx.appointment.findMany({
    where: { ownerId, start: { lt: to }, end: { gt: from } },
    include: { recurrenceRule: true },
    orderBy: { start: "asc" },
  });
  return rows.map((a) => ({
    id: a.id,
    updatedAt: a.updatedAt.toISOString(),
    title: a.title,
    start: a.start.toISOString(),
    end: a.end.toISOString(),
    location: a.location,
    missionId: a.missionId,
    calendarAccountId: a.calendarAccountId,
    recurrence: a.recurrenceRule
      ? {
          frequency: a.recurrenceRule.frequency,
          daysOfWeek: a.recurrenceRule.daysOfWeek,
          ...(a.recurrenceRule.endDate
            ? { endDate: toDay(a.recurrenceRule.endDate) }
            : {}),
        }
      : null,
  }));
};
