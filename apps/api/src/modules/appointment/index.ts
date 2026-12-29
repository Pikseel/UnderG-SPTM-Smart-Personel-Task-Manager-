import type { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type {
  Appointment,
  AppointmentSync,
  ChangeKind,
  ClockGateway,
  EventData,
  Note,
} from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import {
  checkWrite,
  Failure,
  missing,
  nextVersion,
  type Scope,
} from "../../core/storage";
import { instantOf, wallClock } from "../../../../../packages/contracts";
import { addDays, day, parseDay, toDate, toDay } from "../planning/days";
import type { Owner } from "../scheduler";
import { occurrences, weekday, type Occurrence } from "./recurrence";

export { nextOccurrence, occurrences } from "./recurrence";

const include = {
  recurrenceRule: true,
  appointmentNoteRows: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  calendarAccount: { select: { accountName: true } },
  syncRecord: { select: { pendingOperation: true, status: true } },
} satisfies Prisma.AppointmentInclude;
export type AppointmentRow = Prisma.AppointmentGetPayload<{
  include: typeof include;
}>;

// AppointmentListener (SS-9 and SS-12). Listeners run inside the change transaction, so a
// reminder or a queued calendar operation is stored together with its appointment.
// EXTERNAL marks an imported change, which must not be echoed to its calendar.
export type AppointmentListener = (
  scope: Scope,
  appointment: AppointmentRow,
  kind: ChangeKind,
  origin: "LOCAL" | "EXTERNAL",
) => Promise<void>;
export type AppointmentDeps = {
  clock: ClockGateway;
  cipher: FieldCipher;
  listeners?: AppointmentListener[];
};

const uuid = z.uuid();
const instant = z.iso.datetime({ precision: 3 });
const fields = {
  title: z.string().trim().min(1).max(200),
  start: instant,
  end: instant,
  location: z.string().trim().max(300),
  recurrence: z
    .strictObject({
      frequency: z.enum(["DAILY", "WEEKLY"]),
      daysOfWeek: z.array(z.int().min(1).max(7)).max(7),
      endDate: day.optional(),
    })
    .nullable()
    .optional(),
  missionId: uuid.nullable().optional(),
  calendarAccountId: uuid.nullable().optional(),
};
const createInput = z.strictObject({ id: uuid, ...fields });
const updateInput = z.strictObject({ updatedAt: instant, ...fields });
const versionInput = z.strictObject({ updatedAt: instant });
const noteInput = z.strictObject({
  id: uuid,
  text: z.string().trim().min(1).max(20000),
});
const rangeInput = z.strictObject({ from: day, to: day });
const maxDays = 370;

const invalid = (code: string, message: string) =>
  new Failure(400, code, message);

function checkTimes(data: EventData, zone: string) {
  if (Date.parse(data.start) >= Date.parse(data.end))
    throw invalid("TIMES", "Bitiş zamanı başlangıçtan sonra olmalı.");
  const rule = data.recurrence;
  if (!rule) return;
  const first = wallClock(new Date(data.start), zone).day;
  if (rule.endDate && rule.endDate < first)
    throw invalid("RECURRENCE", "Tekrar, başlangıç gününden önce bitemez.");
  if (rule.frequency === "WEEKLY" && !rule.daysOfWeek.includes(weekday(first)))
    throw invalid(
      "RECURRENCE",
      "Seçilen günler randevunun başladığı günü içermeli.",
    );
}
const rule = (recurrence: NonNullable<EventData["recurrence"]>) => ({
  frequency: recurrence.frequency,
  daysOfWeek:
    recurrence.frequency === "WEEKLY"
      ? [...new Set(recurrence.daysOfWeek)].sort()
      : [],
  endDate: recurrence.endDate ? toDate(recurrence.endDate) : null,
});

// AppointmentService facade (SS-8).
export function appointmentService(deps: AppointmentDeps) {
  const { clock, cipher, listeners = [] } = deps;

  const load = async ({ tx, ownerId }: Scope, id: string) =>
    (await tx.appointment.findFirst({ where: { id, ownerId }, include })) ??
    missing();
  async function notify(
    scope: Scope,
    row: AppointmentRow,
    kind: ChangeKind,
    origin: "LOCAL" | "EXTERNAL",
  ) {
    for (const listener of listeners) await listener(scope, row, kind, origin);
  }
  async function checkLinks(
    { tx, ownerId }: Scope,
    missionId?: string | null,
    calendarAccountId?: string | null,
  ) {
    if (
      missionId &&
      !(await tx.mission.findFirst({ where: { id: missionId, ownerId } }))
    )
      missing();
    if (
      calendarAccountId &&
      !(await tx.calendarAccount.findFirst({
        where: { id: calendarAccountId, ownerId },
      }))
    )
      missing();
  }
  function noteView(
    ownerId: string,
    n: AppointmentRow["appointmentNoteRows"][0],
  ): Note {
    return {
      id: n.id,
      updatedAt: n.updatedAt.toISOString(),
      createdAt: n.createdAt.toISOString(),
      text: cipher.open(ownerId, "AppointmentNote.textEnc", n.textEnc),
    };
  }
  function syncState(row: AppointmentRow): AppointmentSync {
    if (!row.syncRecord) return "NONE";
    if (row.syncRecord.pendingOperation === "NONE") return "SYNCED";
    return row.syncRecord.status === "FAILED" ? "FAILED" : "PENDING";
  }
  function view(row: AppointmentRow, at: Occurrence = row): Appointment {
    const r = row.recurrenceRule;
    return {
      id: row.id,
      updatedAt: row.updatedAt.toISOString(),
      title: row.title,
      start: at.start.toISOString(),
      end: at.end.toISOString(),
      seriesStart: row.start.toISOString(),
      seriesEnd: row.end.toISOString(),
      location: row.location,
      missionId: row.missionId,
      calendarAccountId: row.calendarAccountId,
      calendarName: row.calendarAccount?.accountName ?? null,
      syncState: syncState(row),
      recurrence: r && {
        frequency: r.frequency,
        daysOfWeek: r.daysOfWeek,
        ...(r.endDate ? { endDate: toDay(r.endDate) } : {}),
      },
      notes: row.appointmentNoteRows.map((n) => noteView(row.ownerId, n)),
    };
  }

  async function store(
    scope: Scope,
    id: string,
    data: EventData,
    links: { missionId?: string | null; calendarAccountId?: string | null },
    origin: "LOCAL" | "EXTERNAL",
  ) {
    const { tx, ownerId } = scope;
    await tx.appointment.create({
      data: {
        id,
        ownerId,
        title: data.title,
        start: new Date(data.start),
        end: new Date(data.end),
        location: data.location,
        missionId: links.missionId ?? null,
        calendarAccountId: links.calendarAccountId ?? null,
        ...(data.recurrence
          ? {
              recurrenceRule: { create: { ownerId, ...rule(data.recurrence) } },
            }
          : {}),
      },
    });
    await notify(scope, await load(scope, id), "CREATE", origin);
    // Listeners may have queued a calendar operation.
    return load(scope, id);
  }
  // An absent `recurrence` keeps the stored rule; null removes it.
  async function replaceRule(
    { tx, ownerId }: Scope,
    appointmentId: string,
    recurrence: EventData["recurrence"],
  ) {
    if (recurrence === undefined) return;
    await tx.recurrenceRule.deleteMany({ where: { appointmentId, ownerId } });
    if (recurrence)
      await tx.recurrenceRule.create({
        data: { appointmentId, ownerId, ...rule(recurrence) },
      });
  }

  return {
    load,
    view,
    async create(
      scope: Scope,
      input: z.infer<typeof createInput>,
      zone: string,
    ) {
      checkTimes(input, zone);
      await checkLinks(scope, input.missionId, input.calendarAccountId);
      return store(scope, input.id, input, input, "LOCAL");
    },
    async update(
      scope: Scope,
      id: string,
      input: z.infer<typeof updateInput>,
      zone: string,
    ) {
      const { tx, ownerId } = scope;
      checkTimes(input, zone);
      await checkLinks(scope, input.missionId, input.calendarAccountId);
      const current = await load(scope, id);
      if (
        input.calendarAccountId !== undefined &&
        input.calendarAccountId !== current.calendarAccountId &&
        current.syncRecord
      )
        throw invalid(
          "CALENDAR_LINK",
          "Bir takvime bağlı randevunun takvimi değiştirilemez.",
        );
      const previous = new Date(input.updatedAt);
      const result = await tx.appointment.updateMany({
        where: { id, ownerId, updatedAt: previous },
        data: {
          title: input.title,
          start: new Date(input.start),
          end: new Date(input.end),
          location: input.location,
          missionId: input.missionId,
          calendarAccountId: input.calendarAccountId,
          updatedAt: nextVersion(previous, clock.now()),
        },
      });
      await checkWrite(result, async () => current);
      await replaceRule(scope, id, input.recurrence);
      await notify(scope, await load(scope, id), "UPDATE", "LOCAL");
      return load(scope, id);
    },
    // Listeners run before removal: they cancel reminders and queue the external DELETE.
    async remove(scope: Scope, id: string, updatedAt: string) {
      const { tx, ownerId } = scope;
      const row = await load(scope, id);
      await notify(scope, row, "DELETE", "LOCAL");
      const result = await tx.appointment.deleteMany({
        where: { id, ownerId, updatedAt: new Date(updatedAt) },
      });
      await checkWrite(result, async () => row);
      return row.calendarAccountId;
    },
    // Days are inclusive and belong to the owner's time zone (FR-51).
    async list(scope: Scope, from: string, to: string, zone: string) {
      const { tx, ownerId } = scope;
      const start = instantOf(from, "00:00:00.000", zone);
      const end = instantOf(addDays(to, 1), "00:00:00.000", zone);
      const rows = await tx.appointment.findMany({
        where: {
          ownerId,
          start: { lt: end },
          OR: [{ end: { gt: start } }, { recurrenceRule: { isNot: null } }],
        },
        include,
      });
      return rows
        .flatMap((row) =>
          occurrences(row, start, end, zone).map((o) => view(row, o)),
        )
        .sort(
          (a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id),
        );
    },
    async addNote(scope: Scope, id: string, input: z.infer<typeof noteInput>) {
      const { tx, ownerId } = scope;
      await load(scope, id);
      const note = await tx.appointmentNote.create({
        data: {
          id: input.id,
          ownerId,
          appointmentId: id,
          textEnc: cipher.seal(ownerId, "AppointmentNote.textEnc", input.text),
        },
      });
      return noteView(ownerId, note);
    },
    // applyExternalChange (FR-52, FR-55): the caller has already resolved conflicts.
    applyExternal: {
      create: (
        scope: Scope,
        id: string,
        data: EventData,
        calendarAccountId: string,
      ) => store(scope, id, data, { calendarAccountId }, "EXTERNAL"),
      async update(scope: Scope, id: string, data: EventData) {
        const { tx } = scope;
        const current = await load(scope, id);
        await tx.appointment.update({
          where: { id },
          data: {
            title: data.title,
            start: new Date(data.start),
            end: new Date(data.end),
            location: data.location,
            updatedAt: nextVersion(current.updatedAt, clock.now()),
          },
        });
        await replaceRule(scope, id, data.recurrence);
        const row = await load(scope, id);
        await notify(scope, row, "UPDATE", "EXTERNAL");
        return row;
      },
      async remove(scope: Scope, id: string) {
        const row = await load(scope, id);
        await notify(scope, row, "DELETE", "EXTERNAL");
        await scope.tx.appointment.delete({ where: { id } });
      },
    },
  };
}
export type AppointmentService = ReturnType<typeof appointmentService>;

export function appointmentRoutes(
  service: AppointmentService,
  afterCalendarWrite?: (owner: Owner) => void,
) {
  return (api: Router) => {
    api.post("/appointments", async (req, res) => {
      const input = createInput.parse(req.body);
      const zone = res.locals.session.timeZone;
      const row = await res.locals.run((scope) =>
        service.create(scope, input, zone),
      );
      if (row.calendarAccountId) afterCalendarWrite?.(res.locals.session);
      res.json(service.view(row));
    });
    api.get("/appointments", async (req, res) => {
      const { from, to } = rangeInput.parse(req.query);
      if (to < from || to > addDays(from, maxDays))
        throw invalid("RANGE", "Geçerli bir tarih aralığı seçin.");
      const zone = res.locals.session.timeZone;
      res.json(
        await res.locals.run((scope) => service.list(scope, from, to, zone)),
      );
    });
    api.put("/appointments/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = updateInput.parse(req.body);
      const zone = res.locals.session.timeZone;
      const row = await res.locals.run((scope) =>
        service.update(scope, id, input, zone),
      );
      if (row.calendarAccountId) afterCalendarWrite?.(res.locals.session);
      res.json(service.view(row));
    });
    api.delete("/appointments/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = versionInput.parse(req.body);
      const calendarId = await res.locals.run((scope) =>
        service.remove(scope, id, updatedAt),
      );
      if (calendarId) afterCalendarWrite?.(res.locals.session);
      res.sendStatus(204);
    });
    api.post("/appointments/:id/notes", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = noteInput.parse(req.body);
      res.json(
        await res.locals.run((scope) => service.addNote(scope, id, input)),
      );
    });
  };
}
// Used by the day response (FR-36, FR-46) through PlanningDeps.appointmentsOn.
export const appointmentsOn =
  (service: AppointmentService) => (scope: Scope, date: string, zone: string) =>
    service.list(scope, parseDay(date), date, zone);
