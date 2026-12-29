import type { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  instantOf,
  localDate,
  type ChecklistItem,
  type ClockGateway,
  type Context,
  type Note,
  type Task,
  type TaskListener,
  type TaskStatus,
  type TimeEntry,
} from "../../../../../packages/contracts";
import type { Register } from "../../app";
import type { FieldCipher } from "../../core/encryption";
import {
  checkWrite,
  conflict,
  Failure,
  missing,
  nextVersion,
  owned,
  type Scope,
} from "../../core/storage";
import { addDays, day, toDate, toDay } from "../planning/days";

export type TaskDeps = {
  clock: ClockGateway;
  cipher: FieldCipher;
  // Implemented by ReminderControl (SS-12); runs in the transaction that changes the task.
  listener?: (scope: Scope) => TaskListener;
};

const uuid = z.uuid();
const instant = z.iso.datetime({ precision: 3 });
const version = z.strictObject({ updatedAt: instant });
const confirm = version.extend({ confirmed: z.literal(true) });
const statuses = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "DEFERRED",
] as const;
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

// An omitted field keeps its stored value on update and takes the default on creation.
const fields = z.strictObject({
  missionId: uuid,
  title: z.string().trim().min(1).max(200),
  goalId: uuid.nullish(),
  parentTaskId: uuid.nullish(),
  appointmentId: uuid.nullish(),
  description: z.string().max(10000).optional(),
  location: z.string().max(300).optional(),
  dueDateTime: instant.nullish(),
  importance: z.boolean().optional(),
  urgency: z.boolean().optional(),
  estimatedEffortMin: z.int().min(0).max(100000).optional(),
  status: z.enum(statuses).optional(),
  isNextAction: z.boolean().optional(),
  deferredUntil: day.nullish(),
  contextIds: z.array(uuid).max(50).optional(),
});
export const taskInput = fields.extend({ id: uuid });
const taskEdit = fields.extend({ updatedAt: instant });
const taskFilter = z.strictObject({
  status: z.enum(statuses).optional(),
  missionId: uuid.optional(),
  goalId: uuid.optional(),
  parentTaskId: uuid.optional(),
  contextId: uuid.optional(),
  isNextAction: bool.optional(),
  dueFrom: day.optional(),
  dueTo: day.optional(),
  archived: bool.default(false),
  q: z.string().trim().max(200).optional(),
});
const completion = version.extend({ date: day });
const checklistInput = z.strictObject({
  updatedAt: instant.nullable(),
  text: z.string().trim().min(1).max(500),
  done: z.boolean(),
  position: z.int().min(0).max(10000),
});
const noteInput = z.strictObject({
  id: uuid,
  text: z.string().trim().min(1).max(20000),
});
const timeInput = z.strictObject({
  id: uuid,
  date: day,
  durationMin: z.int().min(1).max(1440),
});
const contextInput = z.strictObject({
  id: uuid,
  name: z.string().trim().min(1).max(60),
});

const include = {
  taskContextRows: { select: { contextId: true } },
} satisfies Prisma.TaskInclude;
type TaskRow = Prisma.TaskGetPayload<{ include: typeof include }>;

function taskView(row: TaskRow): Task {
  const {
    ownerId: _ownerId,
    createdAt: _createdAt,
    taskContextRows,
    ...task
  } = row;
  return {
    ...task,
    updatedAt: row.updatedAt.toISOString(),
    completedOn: row.completedOn && toDay(row.completedOn),
    deferredUntil: row.deferredUntil && toDay(row.deferredUntil),
    dueDateTime: row.dueDateTime?.toISOString() ?? null,
    contextIds: taskContextRows.map((c) => c.contextId),
  };
}

function invalid(code: string, message: string): never {
  throw new Failure(400, code, message);
}
// FR-19: name the missing mission instead of the general validation message.
function withMission(body: unknown) {
  if (!(body as { missionId?: unknown } | undefined)?.missionId)
    invalid(
      "MISSION_REQUIRED",
      "Görevi kaydetmek için bir misyon veya alt misyon seçin.",
    );
  return body;
}

// TaskService facade (SS-6). Every method runs in the caller's transaction, so Inbox
// conversion and appointment follow-ups can create a task together with their own change.
export function taskService({ clock, cipher, listener }: TaskDeps) {
  const read = ({ tx, ownerId }: Scope, id: string) =>
    tx.task.findFirst({ where: owned(ownerId, id), include });
  async function get(scope: Scope, id: string) {
    return (await read(scope, id)) ?? missing();
  }
  async function getOpen(scope: Scope, id: string) {
    const row = await get(scope, id);
    if (row.archived)
      invalid("TASK_ARCHIVED", "Arşivlenmiş görev değiştirilemez.");
    return row;
  }
  async function changed(scope: Scope, id: string) {
    const task = taskView(await get(scope, id));
    await listener?.(scope).taskChanged(task);
    return task;
  }
  // Serializes changes of the task tree, so two concurrent moves cannot build a cycle and
  // a subtask cannot be added below a task that is being deleted.
  async function lockTree({ tx, ownerId }: Scope) {
    await tx.$queryRaw`
      SELECT id FROM "User" WHERE id = ${ownerId}::uuid FOR NO KEY UPDATE`;
  }
  async function subtree({ tx, ownerId }: Scope, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE tree AS (
        SELECT id FROM "Task"
        WHERE id = ${id}::uuid AND "ownerId" = ${ownerId}::uuid
        UNION
        SELECT t.id FROM "Task" t JOIN tree ON t."parentTaskId" = tree.id
        WHERE t."ownerId" = ${ownerId}::uuid
      ) SELECT id FROM tree`;
    return rows.map((r) => r.id);
  }

  async function checkGoal(scope: Scope, goalId: string, missionId: string) {
    const goal = await scope.tx.goal.findFirst({
      where: { ...owned(scope.ownerId, goalId), archivedOn: null },
    });
    if (!goal) missing();
    if (goal!.missionId !== missionId)
      invalid("GOAL_MISSION", "Hedef, görevin misyonuna ait olmalı.");
  }
  async function checkMission({ tx, ownerId }: Scope, id: string) {
    if (!(await tx.mission.findFirst({ where: owned(ownerId, id) }))) missing();
  }
  async function checkAppointment({ tx, ownerId }: Scope, id: string) {
    if (!(await tx.appointment.findFirst({ where: owned(ownerId, id) })))
      missing();
  }
  async function setContexts(scope: Scope, taskId: string, ids: string[]) {
    const { tx, ownerId } = scope;
    const contextIds = [...new Set(ids)];
    const known = await tx.context.count({
      where: { ownerId, id: { in: contextIds } },
    });
    if (known !== contextIds.length) missing();
    await tx.taskContext.deleteMany({ where: { ownerId, taskId } });
    await tx.taskContext.createMany({
      data: contextIds.map((contextId) => ({ ownerId, taskId, contextId })),
    });
  }

  // FR-29, FR-31: only a Deferred task has a deferral date, and it lies in the future.
  // Sending just the date defers the task.
  function statusOf(
    input: { status?: TaskStatus; deferredUntil?: string | null },
    today: string,
    current?: TaskRow,
  ) {
    const status =
      input.status ??
      (input.deferredUntil ? "DEFERRED" : (current?.status ?? "NOT_STARTED"));
    if (status !== "DEFERRED") return { status, deferredUntil: null };
    const stored = current?.deferredUntil ? toDay(current.deferredUntil) : null;
    const until =
      input.deferredUntil === undefined ? stored : input.deferredUntil;
    if (!until || (until <= today && until !== stored))
      invalid("DEFER_DATE", "Erteleme için bugünden sonraki bir tarih seçin.");
    return { status, deferredUntil: toDate(until!) };
  }
  // FR-31: a deferred task leaves the lists of today and later days before its new date.
  async function leaveLists({ tx, ownerId }: Scope, id: string, date: object) {
    await tx.dailyTaskEntry.deleteMany({
      where: { ownerId, taskId: id, dailyPlan: { date } },
    });
  }
  // FR-30: exactly one entry on the list of the completion date. SS-6 writes it through
  // Storage and does not call back into DailyPlanning (SDD 4, completeTask).
  async function listOn(
    { tx, ownerId }: Scope,
    taskId: string,
    date: string,
    today: string,
  ) {
    await tx.dailyPlan.createMany({
      data: [{ ownerId, date: toDate(date), rolledOver: date < today }],
      skipDuplicates: true,
    });
    const plan = await tx.dailyPlan.findUniqueOrThrow({
      where: { ownerId_date: { ownerId, date: toDate(date) } },
    });
    await tx.dailyTaskEntry.createMany({
      data: [{ ownerId, dailyPlanId: plan.id, taskId }],
      skipDuplicates: true,
    });
  }

  async function createTask(
    scope: Scope,
    input: z.infer<typeof taskInput>,
    zone: string,
  ) {
    const { tx, ownerId } = scope;
    const today = localDate(clock.now(), zone);
    const { contextIds, status: _s, deferredUntil: _d, ...data } = input;
    await checkMission(scope, input.missionId);
    if (input.goalId) await checkGoal(scope, input.goalId, input.missionId);
    if (input.appointmentId) await checkAppointment(scope, input.appointmentId);
    if (input.parentTaskId) {
      await lockTree(scope);
      await getOpen(scope, input.parentTaskId);
    }
    const state = statusOf(input, today);
    const done = state.status === "COMPLETED";
    await tx.task.create({
      data: {
        ...data,
        ...state,
        ownerId,
        description: input.description ?? "",
        location: input.location ?? "",
        estimatedEffortMin: input.estimatedEffortMin ?? 0,
        completedOn: done ? toDate(today) : null,
        createdAt: clock.now(),
        updatedAt: clock.now(),
      },
    });
    if (contextIds?.length) await setContexts(scope, input.id, contextIds);
    if (done) await listOn(scope, input.id, today, today);
    return changed(scope, input.id);
  }

  async function updateTask(
    scope: Scope,
    id: string,
    input: z.infer<typeof taskEdit>,
    zone: string,
  ) {
    const { tx, ownerId } = scope;
    const today = localDate(clock.now(), zone);
    const { contextIds, updatedAt, ...data } = input;
    if (input.parentTaskId) await lockTree(scope);
    const row = await getOpen(scope, id);
    const moved = input.missionId !== row.missionId;
    if (moved) await checkMission(scope, input.missionId);
    // A goal belongs to one mission: moving the task without naming a goal clears it.
    const goalId =
      input.goalId === undefined ? (moved ? null : row.goalId) : input.goalId;
    if (goalId && (moved || goalId !== row.goalId))
      await checkGoal(scope, goalId, input.missionId);
    if (input.appointmentId && input.appointmentId !== row.appointmentId)
      await checkAppointment(scope, input.appointmentId);
    if (input.parentTaskId && input.parentTaskId !== row.parentTaskId) {
      await getOpen(scope, input.parentTaskId);
      if ((await subtree(scope, id)).includes(input.parentTaskId))
        invalid(
          "TASK_CYCLE",
          "Görev kendisinin veya alt görevlerinden birinin altına taşınamaz.",
        );
    }
    const state = statusOf(input, today, row);
    const done = state.status === "COMPLETED";
    const newlyDone = done && row.status !== "COMPLETED";
    const expected = new Date(updatedAt);
    await checkWrite(
      await tx.task.updateMany({
        where: { ...owned(ownerId, id), updatedAt: expected },
        data: {
          ...data,
          ...state,
          goalId,
          // Repeating the completion keeps the first date; reopening clears it.
          completedOn: done ? (row.completedOn ?? toDate(today)) : null,
          updatedAt: nextVersion(expected, clock.now()),
        },
      }),
      async () => true,
    );
    if (contextIds) await setContexts(scope, id, contextIds);
    if (newlyDone) await listOn(scope, id, today, today);
    if (state.deferredUntil)
      await leaveLists(scope, id, {
        gte: toDate(today),
        lt: state.deferredUntil,
      });
    return changed(scope, id);
  }

  async function completeTask(
    scope: Scope,
    id: string,
    input: z.infer<typeof completion>,
    zone: string,
  ) {
    const { tx, ownerId } = scope;
    const today = localDate(clock.now(), zone);
    if (input.date > today)
      invalid("FUTURE_DAY", "Görev gelecek bir tarihte tamamlanamaz.");
    const row = await getOpen(scope, id);
    // A repeated request, even with the old version, returns the first completion.
    if (row.status === "COMPLETED") return taskView(row);
    const expected = new Date(input.updatedAt);
    await checkWrite(
      await tx.task.updateMany({
        where: { ...owned(ownerId, id), updatedAt: expected },
        data: {
          status: "COMPLETED",
          completedOn: toDate(input.date),
          deferredUntil: null,
          updatedAt: nextVersion(expected, clock.now()),
        },
      }),
      async () => true,
    );
    await listOn(scope, id, input.date, today);
    return changed(scope, id);
  }

  async function findTasks(
    { tx, ownerId }: Scope,
    filter: z.infer<typeof taskFilter>,
    zone: string,
  ) {
    const { contextId, dueFrom, dueTo, q, status, ...exact } = filter;
    const startOf = (d: string) => instantOf(d, "00:00:00.000", zone);
    const everyStatus = filter.archived || filter.parentTaskId;
    const rows = await tx.task.findMany({
      where: {
        ownerId,
        ...exact,
        status: status ?? (everyStatus ? undefined : { not: "COMPLETED" }),
        ...(contextId && { taskContextRows: { some: { contextId } } }),
        ...((dueFrom || dueTo) && {
          dueDateTime: {
            ...(dueFrom && { gte: startOf(dueFrom) }),
            ...(dueTo && { lt: startOf(addDays(dueTo, 1)) }),
          },
        }),
        ...(q && {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
          ],
        }),
      },
      orderBy: [
        { dueDateTime: { sort: "asc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "asc" },
      ],
      include,
    });
    return rows.map(taskView);
  }

  // FR-34, FR-35: the whole subtree leaves today's and later lists. Past days and the day
  // of completion stay as history for reports.
  async function archiveTask(
    scope: Scope,
    id: string,
    updatedAt: string,
    zone: string,
  ) {
    const { tx, ownerId } = scope;
    await lockTree(scope);
    const row = await get(scope, id);
    if (row.archived) return taskView(row);
    if (row.updatedAt.toISOString() !== updatedAt) conflict();
    const today = toDate(localDate(clock.now(), zone));
    const tasks = await tx.task.findMany({
      where: {
        ownerId,
        id: { in: await subtree(scope, id) },
        archived: false,
      },
      select: { id: true },
    });
    for (const task of tasks) {
      // The row lock taken here makes a concurrent completion visible to the read below.
      await tx.$queryRaw`
        SELECT id FROM "Task" WHERE id = ${task.id}::uuid FOR UPDATE`;
      const { completedOn, updatedAt: previous } = await get(scope, task.id);
      if (task.id === id && previous.toISOString() !== updatedAt) conflict();
      await tx.task.update({
        where: { id: task.id },
        data: {
          archived: true,
          updatedAt: nextVersion(previous, clock.now()),
        },
      });
      await leaveLists(scope, task.id, {
        gte: today,
        ...(completedOn && { not: completedOn }),
      });
      await changed(scope, task.id);
    }
    return taskView(await get(scope, id));
  }

  // FR-78, FR-35. Dependent rows go with their task; a reminder would only lose its link.
  async function deleteTask(scope: Scope, id: string, updatedAt: string) {
    const { tx, ownerId } = scope;
    await lockTree(scope);
    await get(scope, id);
    const ids = await subtree(scope, id);
    const where = { ownerId, taskId: { in: ids } };
    await tx.reminder.deleteMany({ where });
    // The root goes first with its version check, then its former subtasks.
    await checkWrite(
      await tx.task.deleteMany({
        where: { ...owned(ownerId, id), updatedAt: new Date(updatedAt) },
      }),
      async () => true,
    );
    await tx.task.deleteMany({ where: { ownerId, id: { in: ids } } });
  }

  const checklistView = (
    c: Prisma.ChecklistItemGetPayload<object>,
  ): ChecklistItem => ({
    id: c.id,
    updatedAt: c.updatedAt.toISOString(),
    taskId: c.taskId,
    text: c.text,
    done: c.done,
    position: c.position,
  });
  async function checklist(scope: Scope, taskId: string) {
    await get(scope, taskId);
    const rows = await scope.tx.checklistItem.findMany({
      where: { ownerId: scope.ownerId, taskId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map(checklistView);
  }
  async function saveChecklistItem(
    scope: Scope,
    taskId: string,
    id: string,
    input: z.infer<typeof checklistInput>,
  ) {
    const { tx, ownerId } = scope;
    await getOpen(scope, taskId);
    const { updatedAt, ...data } = input;
    if (updatedAt === null)
      return checklistView(
        await tx.checklistItem.create({
          data: { ...data, id, ownerId, taskId },
        }),
      );
    const where = { ...owned(ownerId, id), taskId };
    const expected = new Date(updatedAt);
    await checkWrite(
      await tx.checklistItem.updateMany({
        where: { ...where, updatedAt: expected },
        data: { ...data, updatedAt: nextVersion(expected, clock.now()) },
      }),
      () => tx.checklistItem.findFirst({ where }),
    );
    return checklistView(await tx.checklistItem.findFirstOrThrow({ where }));
  }
  async function deleteChecklistItem(
    scope: Scope,
    taskId: string,
    id: string,
    updatedAt: string,
  ) {
    const { tx, ownerId } = scope;
    await getOpen(scope, taskId);
    const where = { ...owned(ownerId, id), taskId };
    await checkWrite(
      await tx.checklistItem.deleteMany({
        where: { ...where, updatedAt: new Date(updatedAt) },
      }),
      () => tx.checklistItem.findFirst({ where }),
    );
  }

  const noteView = (n: Prisma.TaskNoteGetPayload<object>): Note => ({
    id: n.id,
    updatedAt: n.updatedAt.toISOString(),
    createdAt: n.createdAt.toISOString(),
    text: cipher.open(n.ownerId, "TaskNote.textEnc", n.textEnc),
  });
  async function notes(scope: Scope, taskId: string) {
    await get(scope, taskId);
    const rows = await scope.tx.taskNote.findMany({
      where: { ownerId: scope.ownerId, taskId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map(noteView);
  }
  async function addNote(
    scope: Scope,
    taskId: string,
    { id, text }: z.infer<typeof noteInput>,
  ) {
    const { tx, ownerId } = scope;
    await getOpen(scope, taskId);
    const row = await tx.taskNote.create({
      data: {
        id,
        ownerId,
        taskId,
        textEnc: cipher.seal(ownerId, "TaskNote.textEnc", text),
        createdAt: clock.now(),
      },
    });
    return noteView(row);
  }

  const timeView = (t: Prisma.TimeEntryGetPayload<object>): TimeEntry => ({
    id: t.id,
    updatedAt: t.updatedAt.toISOString(),
    taskId: t.taskId,
    date: toDay(t.date),
    durationMin: t.durationMin,
  });
  async function timeEntries(scope: Scope, taskId: string) {
    await get(scope, taskId);
    const rows = await scope.tx.timeEntry.findMany({
      where: { ownerId: scope.ownerId, taskId },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map(timeView);
  }
  async function recordTime(
    scope: Scope,
    taskId: string,
    input: z.infer<typeof timeInput>,
    zone: string,
  ) {
    if (input.date > localDate(clock.now(), zone))
      invalid("FUTURE_DAY", "Gelecek bir tarihe süre kaydedilemez.");
    await getOpen(scope, taskId);
    const row = await scope.tx.timeEntry.create({
      data: {
        ...input,
        date: toDate(input.date),
        ownerId: scope.ownerId,
        taskId,
      },
    });
    return timeView(row);
  }

  const contextView = (c: Prisma.ContextGetPayload<object>): Context => ({
    id: c.id,
    updatedAt: c.updatedAt.toISOString(),
    name: c.name,
  });
  async function contexts({ tx, ownerId }: Scope) {
    const rows = await tx.context.findMany({
      where: { ownerId },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    return rows.map(contextView);
  }
  async function createContext(
    { tx, ownerId }: Scope,
    data: z.infer<typeof contextInput>,
  ) {
    const same = await tx.context.findFirst({
      where: { ownerId, name: { equals: data.name, mode: "insensitive" } },
    });
    if (same)
      throw new Failure(409, "CONTEXT_EXISTS", "Bu bağlam zaten kayıtlı.");
    return contextView(await tx.context.create({ data: { ...data, ownerId } }));
  }

  return {
    createTask,
    updateTask,
    completeTask,
    findTasks,
    archiveTask,
    deleteTask,
    checklist,
    saveChecklistItem,
    deleteChecklistItem,
    notes,
    addNote,
    timeEntries,
    recordTime,
    contexts,
    createContext,
  };
}
export type TaskService = ReturnType<typeof taskService>;

export function taskRoutes(service: TaskService): Register {
  return (api) => {
    api.get("/tasks", async (req, res) => {
      const filter = taskFilter.parse(req.query);
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) => service.findTasks(scope, filter, zone)),
      );
    });
    api.post("/tasks", async (req, res) => {
      const input = taskInput.parse(withMission(req.body));
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) => service.createTask(scope, input, zone)),
      );
    });
    api.put("/tasks/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = taskEdit.parse(withMission(req.body));
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) =>
          service.updateTask(scope, id, input, zone),
        ),
      );
    });
    api.delete("/tasks/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = confirm.parse(req.body);
      await res.locals.run((scope) => service.deleteTask(scope, id, updatedAt));
      res.sendStatus(204);
    });
    api.post("/tasks/:id/complete", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = completion.parse(req.body);
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) =>
          service.completeTask(scope, id, input, zone),
        ),
      );
    });
    api.post("/tasks/:id/archive", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = confirm.parse(req.body);
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) =>
          service.archiveTask(scope, id, updatedAt, zone),
        ),
      );
    });
    api.get("/tasks/:id/checklist", async (req, res) => {
      const id = uuid.parse(req.params.id);
      res.json(await res.locals.run((scope) => service.checklist(scope, id)));
    });
    api.put("/tasks/:id/checklist/:itemId", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const itemId = uuid.parse(req.params.itemId);
      const input = checklistInput.parse(req.body);
      res.json(
        await res.locals.run((scope) =>
          service.saveChecklistItem(scope, id, itemId, input),
        ),
      );
    });
    api.delete("/tasks/:id/checklist/:itemId", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const itemId = uuid.parse(req.params.itemId);
      const { updatedAt } = version.parse(req.body);
      await res.locals.run((scope) =>
        service.deleteChecklistItem(scope, id, itemId, updatedAt),
      );
      res.sendStatus(204);
    });
    api.get("/tasks/:id/notes", async (req, res) => {
      const id = uuid.parse(req.params.id);
      res.json(await res.locals.run((scope) => service.notes(scope, id)));
    });
    api.post("/tasks/:id/notes", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = noteInput.parse(req.body);
      res.json(
        await res.locals.run((scope) => service.addNote(scope, id, input)),
      );
    });
    api.get("/tasks/:id/time", async (req, res) => {
      const id = uuid.parse(req.params.id);
      res.json(await res.locals.run((scope) => service.timeEntries(scope, id)));
    });
    api.post("/tasks/:id/time", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = timeInput.parse(req.body);
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) =>
          service.recordTime(scope, id, input, zone),
        ),
      );
    });
    api.get("/contexts", async (_req, res) => {
      res.json(await res.locals.run(service.contexts));
    });
    api.post("/contexts", async (req, res) => {
      const input = contextInput.parse(req.body);
      res.json(
        await res.locals.run((scope) => service.createContext(scope, input)),
      );
    });
  };
}
