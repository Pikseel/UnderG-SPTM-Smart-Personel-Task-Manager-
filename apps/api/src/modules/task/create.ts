import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Task, TaskListener } from "../../../../../packages/contracts";
import type { Register } from "../../app";
import { missing, owned, type Scope } from "../../core/storage";
import { toDay } from "../planning/days";

const id = z.uuid();
export const taskInput = z.strictObject({
  id,
  title: z.string().trim().min(1).max(200),
  missionId: id,
  goalId: id.nullish(),
  appointmentId: id.nullish(),
  description: z.string().max(10000).default(""),
  location: z.string().max(300).default(""),
  importance: z.boolean().default(false),
  urgency: z.boolean().default(false),
  dueDateTime: z.iso.datetime({ precision: 3 }).nullish(),
  estimatedEffortMin: z.int().nonnegative().default(0),
  isNextAction: z.boolean().default(false),
  status: z.literal("NOT_STARTED").optional(),
});
const include = { taskContextRows: { select: { contextId: true } } } as const;
function taskView(
  row: Prisma.TaskGetPayload<{ include: typeof include }>,
): Task {
  const {
    ownerId,
    createdAt,
    updatedAt,
    completedOn,
    deferredUntil,
    dueDateTime,
    taskContextRows,
    ...task
  } = row;
  return {
    ...task,
    updatedAt: updatedAt.toISOString(),
    completedOn: completedOn && toDay(completedOn),
    deferredUntil: deferredUntil && toDay(deferredUntil),
    dueDateTime: dueDateTime?.toISOString() ?? null,
    contextIds: taskContextRows.map((c) => c.contextId),
  };
}
// Shared by quick task creation, SS-8 follow-ups and Inbox conversion. Never open
// a second transaction here: the caller owns the transaction and the Inbox row.
export function taskService(listener: (scope: Scope) => TaskListener) {
  return {
    async createTask(scope: Scope, input: z.infer<typeof taskInput>) {
      const { tx, ownerId } = scope;
      const { missionId, goalId, appointmentId } = input;
      if (!(await tx.mission.findFirst({ where: owned(ownerId, missionId) })))
        missing();
      if (
        goalId &&
        !(await tx.goal.findFirst({
          where: { ...owned(ownerId, goalId), missionId, archivedOn: null },
        }))
      )
        missing();
      if (
        appointmentId &&
        !(await tx.appointment.findFirst({
          where: owned(ownerId, appointmentId),
        }))
      )
        missing();
      const task = taskView(
        await tx.task.create({
          data: { ...input, ownerId, status: "NOT_STARTED" },
          include,
        }),
      );
      await listener(scope).taskChanged(task);
      return task;
    },
    async activeTasks({ tx, ownerId }: Scope) {
      return (
        await tx.task.findMany({
          where: { ownerId, archived: false, status: { not: "COMPLETED" } },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          include,
        })
      ).map(taskView);
    },
  };
}
export type TaskService = ReturnType<typeof taskService>;
export function taskEntryRoutes(service: TaskService): Register {
  return (api) => {
    api.post("/tasks", async (req, res) => {
      const data = taskInput.parse(req.body);
      res.json(
        await res.locals.run((scope) => service.createTask(scope, data)),
      );
    });
    api.get("/tasks", async (req, res) => {
      z.strictObject({ archived: z.literal("false").optional() }).parse(
        req.query,
      );
      res.json(await res.locals.run(service.activeTasks));
    });
  };
}
