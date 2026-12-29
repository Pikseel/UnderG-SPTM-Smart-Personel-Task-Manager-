import type { InboxItem as Row } from "@prisma/client";
import { z } from "zod";
import {
  localDate,
  type InboxItem,
  type ClockGateway,
} from "../../../../../packages/contracts";
import type { Register } from "../../app";
import type { FieldCipher } from "../../core/encryption";
import { type Scope, conflict, owned } from "../../core/storage";
import type { AppointmentService } from "../appointment";
import { planningService, saveDailyNote } from "../planning";
import { day } from "../planning/days";
import { taskInput, type TaskService } from "../task/create";

const uuid = z.uuid();
const instant = z.iso.datetime({ precision: 3 });
const version = z.strictObject({ updatedAt: instant });
const capture = z.strictObject({
  id: uuid,
  text: z.string().trim().min(1).max(200),
});
const appointment = capture
  .extend({
    start: instant,
    end: instant,
    location: z.string().trim().max(300),
  })
  .omit({ text: true })
  .extend({ title: capture.shape.text });
function itemView({ id, text, capturedAt, updatedAt }: Row): InboxItem {
  return {
    id,
    text,
    capturedAt: capturedAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}
// Serialize all conversion types on the same source. Any failure rolls back both writes.
function consume<T>(
  id: string,
  updatedAt: string,
  convert: (scope: Scope, item: Row) => Promise<T>,
) {
  return async (scope: Scope) => {
    const { tx, ownerId } = scope;
    await tx.$queryRaw`SELECT id FROM "InboxItem" WHERE id=${id}::uuid AND "ownerId"=${ownerId}::uuid FOR UPDATE`;
    const where = owned(ownerId, id);
    const item = await tx.inboxItem.findFirst({ where });
    if (!item || item.updatedAt.toISOString() !== updatedAt) return conflict();
    const result = await convert(scope, item);
    await tx.inboxItem.delete({ where });
    return result;
  };
}
export function inboxRoutes(deps: {
  clock: ClockGateway;
  cipher: FieldCipher;
  tasks: Pick<TaskService, "createTask">;
  appointments: AppointmentService;
}): Register {
  const { tasks, appointments, clock } = deps;
  return (api) => {
    api.get("/inbox", async (_req, res) => {
      res.json(
        await res.locals.run(async ({ tx, ownerId }) =>
          (
            await tx.inboxItem.findMany({
              where: { ownerId },
              orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
            })
          ).map(itemView),
        ),
      );
    });
    api.post("/inbox", async (req, res) => {
      const data = capture.parse(req.body);
      res.json(
        await res.locals.run(async ({ tx, ownerId }) =>
          itemView(
            await tx.inboxItem.create({
              data: { ...data, ownerId, capturedAt: clock.now() },
            }),
          ),
        ),
      );
    });
    api.delete("/inbox/:id", async (req, res) => {
      const { updatedAt } = version
        .extend({ confirmed: z.literal(true) })
        .parse(req.body);
      await res.locals.run(
        consume(uuid.parse(req.params.id), updatedAt, async () => undefined),
      );
      res.sendStatus(204);
    });
    api.post("/inbox/:id/process", async (req, res) => {
      const { updatedAt, task } = version
        .extend({ task: taskInput })
        .parse(req.body);
      res.json(
        await res.locals.run(
          consume(uuid.parse(req.params.id), updatedAt, (scope) =>
            tasks.createTask(scope, task),
          ),
        ),
      );
    });
    api.post("/inbox/:id/appointment", async (req, res) => {
      const input = version.extend({ appointment }).parse(req.body);
      const zone = res.locals.session.timeZone;
      const row = await res.locals.run(
        consume(uuid.parse(req.params.id), input.updatedAt, (scope) =>
          appointments.create(scope, input.appointment, zone),
        ),
      );
      res.json(appointments.view(row));
    });
    api.post("/inbox/:id/note", async (req, res) => {
      const input = version
        .extend({
          date: day,
          noteVersion: instant.nullable(),
          confirmed: z.boolean(),
        })
        .parse(req.body);
      const today = localDate(clock.now(), res.locals.session.timeZone);
      if (input.noteVersion !== null && !input.confirmed) conflict();
      const note = await res.locals.run(
        consume(uuid.parse(req.params.id), input.updatedAt, (scope, item) =>
          saveDailyNote(
            scope,
            input.date,
            today,
            { text: item.text, updatedAt: input.noteVersion },
            deps,
          ),
        ),
      );
      res.json(planningService(deps).noteView(note));
    });
  };
}
