import type { Prisma, ReminderPurpose } from "@prisma/client";
import {
  instantOf,
  localDate,
  type ClockGateway,
  type Settings,
  type TaskListener,
} from "../../../../../packages/contracts";
import type { Scope } from "../../core/storage";
import { readSettings } from "../account/settings";
import { nextOccurrence, type AppointmentListener } from "../appointment";
import { weekday } from "../appointment/recurrence";
import { addDays, fromTime, toDay } from "../planning/days";

const minute = 60_000;
const before = (at: Date, minutes: number) =>
  new Date(at.getTime() - minutes * minute);

// ReminderControl (SS-12). Pending reminders are rows without `sentAt`; they are derived
// from the source and the settings, so replacing them is always safe.
export function reminderControl({ clock }: { clock: ClockGateway }) {
  // A lead time that has already begun reminds at once, unless that was already done.
  async function place(
    { tx, ownerId }: Scope,
    target: {
      purpose: ReminderPurpose;
      taskId?: string;
      appointmentId?: string;
    },
    due: Date,
    lead: number,
  ) {
    const now = clock.now();
    const ideal = before(due, lead);
    if (ideal <= now) {
      const reminded = await tx.reminder.findFirst({
        where: {
          ownerId,
          ...target,
          sentAt: { not: null },
          remindAt: { gte: ideal },
        },
      });
      if (reminded) return false;
    }
    await tx.reminder.create({
      data: { ownerId, ...target, remindAt: ideal > now ? ideal : now },
    });
    return true;
  }
  type Series = Parameters<typeof nextOccurrence>[0] & { id: string };
  async function planAppointment(scope: Scope, row: Series, s: Settings) {
    const { tx, ownerId } = scope;
    const target = { purpose: "APPOINTMENT" as const, appointmentId: row.id };
    await tx.reminder.deleteMany({
      where: { ownerId, ...target, sentAt: null },
    });
    let after = clock.now();
    if (!row.recurrenceRule && row.start <= after) return;
    // The next occurrence may already be reminded when the lead time exceeds the interval.
    for (;;) {
      const next = nextOccurrence(row, after, s.timeZone);
      if (!next || next.start <= after) return;
      if (await place(scope, target, next.start, s.appointmentLeadMinutes))
        return;
      after = next.start;
    }
  }
  async function planTask(
    scope: Scope,
    task: {
      id: string;
      status: string;
      archived: boolean;
      dueDateTime: Date | null;
    },
    s: Settings,
  ) {
    const { tx, ownerId } = scope;
    const target = { purpose: "TASK" as const, taskId: task.id };
    await tx.reminder.deleteMany({
      where: { ownerId, ...target, sentAt: null },
    });
    if (task.archived || task.status === "COMPLETED") return;
    if (!task.dueDateTime || task.dueDateTime <= clock.now()) return;
    await place(scope, target, task.dueDateTime, s.taskLeadMinutes);
  }

  function nextAt(
    time: string,
    zone: string,
    accept: (day: string) => boolean,
  ) {
    const now = clock.now();
    for (let day = localDate(now, zone); ; day = addDays(day, 1)) {
      const at = instantOf(day, time + ":00.000", zone);
      if (at > now && accept(day)) return at;
    }
  }
  // Morning, weekly and habit prompts always have exactly one pending row. A changed time
  // moves it; a row that is already due is left to dispatchDue.
  async function ensurePrompt(
    { tx, ownerId }: Scope,
    target: { purpose: ReminderPurpose; habitId?: string },
    at: Date,
  ) {
    const pending = await tx.reminder.findFirst({
      where: { ownerId, ...target, sentAt: null },
      orderBy: { remindAt: "asc" },
    });
    if (!pending)
      await tx.reminder.create({ data: { ownerId, ...target, remindAt: at } });
    else if (
      pending.remindAt > clock.now() &&
      pending.remindAt.getTime() !== at.getTime()
    )
      await tx.reminder.update({
        where: { id: pending.id },
        data: { remindAt: at },
      });
  }
  async function ensurePrompts(scope: Scope, s: Settings) {
    const { tx, ownerId } = scope;
    await ensurePrompt(
      scope,
      { purpose: "MORNING_PLAN" },
      nextAt(s.morningPlanningTime, s.timeZone, () => true),
    );
    await ensurePrompt(
      scope,
      { purpose: "WEEKLY_REVIEW" },
      nextAt(
        s.weeklyReviewTime,
        s.timeZone,
        (day) => weekday(day) === s.weeklyReviewDay,
      ),
    );
    const habits = s.habitReminders
      ? await tx.habit.findMany({
          where: { ownerId, reminderTime: { not: null } },
        })
      : [];
    await tx.reminder.deleteMany({
      where: {
        ownerId,
        purpose: "HABIT",
        sentAt: null,
        OR: [
          { habitId: null },
          { habitId: { notIn: habits.map((h) => h.id) } },
        ],
      },
    });
    for (const h of habits)
      await ensurePrompt(
        scope,
        { purpose: "HABIT", habitId: h.id },
        nextAt(
          fromTime(h.reminderTime!),
          s.timeZone,
          (day) => day >= toDay(h.startDate),
        ),
      );
  }

  const appointmentListener: AppointmentListener = async (scope, row, kind) => {
    if (kind === "DELETE")
      await scope.tx.reminder.deleteMany({
        where: { ownerId: scope.ownerId, appointmentId: row.id },
      });
    else await planAppointment(scope, row, await readSettings(scope));
  };
  return {
    planAppointment,
    ensurePrompts,
    appointmentListener,
    // Registered by TaskManagement (SS-6): called in the transaction that changes a task.
    // The stored row decides, so a completed, archived or moved task is handled alike.
    taskListener: (scope: Scope): TaskListener => ({
      async taskChanged({ id }) {
        const { tx, ownerId } = scope;
        const task = await tx.task.findFirst({ where: { id, ownerId } });
        if (task) await planTask(scope, task, await readSettings(scope));
        else await tx.reminder.deleteMany({ where: { ownerId, taskId: id } });
      },
    }),
    // FR-75: new lead times, prompt times or time zone replace every pending reminder.
    async reschedule(scope: Scope, s: Settings) {
      const { tx, ownerId } = scope;
      const now = clock.now();
      await tx.reminder.deleteMany({ where: { ownerId, sentAt: null } });
      const where: Prisma.TaskWhereInput = {
        ownerId,
        archived: false,
        status: { not: "COMPLETED" },
        dueDateTime: { gt: now },
      };
      const tasks = await tx.task.findMany({ where });
      const rows = await tx.appointment.findMany({
        where: {
          ownerId,
          OR: [{ start: { gt: now } }, { recurrenceRule: { isNot: null } }],
        },
        include: { recurrenceRule: true },
      });
      // Plain future reminders are inserted together: an import can hold hundreds of them.
      const plain: Prisma.ReminderCreateManyInput[] = [];
      for (const task of tasks) {
        const remindAt = before(task.dueDateTime!, s.taskLeadMinutes);
        if (remindAt > now)
          plain.push({ ownerId, purpose: "TASK", taskId: task.id, remindAt });
        else await planTask(scope, task, s);
      }
      for (const row of rows) {
        const remindAt = before(row.start, s.appointmentLeadMinutes);
        if (!row.recurrenceRule && remindAt > now)
          plain.push({
            ownerId,
            purpose: "APPOINTMENT",
            appointmentId: row.id,
            remindAt,
          });
        else await planAppointment(scope, row, s);
      }
      await tx.reminder.createMany({ data: plain });
      await ensurePrompts(scope, s);
    },
  };
}
export type ReminderControl = ReturnType<typeof reminderControl>;
