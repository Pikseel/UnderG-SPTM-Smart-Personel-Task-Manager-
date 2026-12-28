import type { Router } from "express";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  localDate,
  type ClockGateway,
  type NotificationMessage,
  type Settings,
} from "../../../../../packages/contracts";
import { transaction, type Scope } from "../../core/storage";
import { readSettings } from "../account/settings";
import { nextOccurrence } from "../appointment";
import { toDate } from "../planning/days";
import type { Owner } from "../scheduler";
import { InvalidDevice, type Channels } from "./fcm";
import type { ReminderControl } from "./reminders";

export { reminderControl, type ReminderControl } from "./reminders";
export { InvalidDevice, fcmChannels, loadChannels } from "./fcm";

// Older reminders are closed without sending (SDD Table 3.7-1).
const staleAfter = 30 * 60_000;
const include = {
  task: {
    select: { title: true, dueDateTime: true, archived: true, status: true },
  },
  appointment: { include: { recurrenceRule: true } },
  habit: { select: { id: true, name: true } },
} satisfies Prisma.ReminderInclude;
type ReminderRow = Prisma.ReminderGetPayload<{ include: typeof include }>;

// With a long lead time several occurrences lie ahead: prefer the one this reminder was
// planned for. A reminder placed inside the lead time announces the next occurrence.
function announced(
  series: Parameters<typeof nextOccurrence>[0],
  remindAt: Date,
  s: Settings,
) {
  const planned = remindAt.getTime() + s.appointmentLeadMinutes * 60_000;
  const exact = nextOccurrence(series, new Date(planned - 1), s.timeZone);
  return exact?.start.getTime() === planned
    ? exact
    : nextOccurrence(series, new Date(remindAt.getTime() - 1), s.timeZone);
}

export type NotificationDeps = {
  db: PrismaClient;
  clock: ClockGateway;
  reminders: ReminderControl;
  channels: Channels;
};

// NotificationService facade (SS-12).
export function notificationService(deps: NotificationDeps) {
  const { db, clock, reminders, channels } = deps;

  // Null: the source was completed or removed, so there is nothing to announce.
  async function compose(
    { tx, ownerId }: Scope,
    r: ReminderRow,
    s: Settings,
  ): Promise<NotificationMessage | null> {
    const when = (at: Date) =>
      new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: s.timeZone,
      }).format(at);
    switch (r.purpose) {
      case "TASK":
        if (!r.task?.dueDateTime) return null;
        if (r.task.archived || r.task.status === "COMPLETED") return null;
        return {
          title: "Görev: " + r.task.title,
          body: "Son tarih: " + when(r.task.dueDateTime),
        };
      case "APPOINTMENT": {
        const next = r.appointment && announced(r.appointment, r.remindAt, s);
        return next
          ? {
              title: "Randevu: " + r.appointment!.title,
              body: "Başlangıç: " + when(next.start),
            }
          : null;
      }
      case "HABIT": {
        if (!r.habit || !s.habitReminders) return null;
        const date = toDate(localDate(r.remindAt, s.timeZone));
        const check = await tx.habitCheck.findFirst({
          where: { ownerId, habitId: r.habit.id, date, done: true },
        });
        return check
          ? null
          : {
              title: "Alışkanlık: " + r.habit.name,
              body: "Bugünkü işaretini ekle.",
            };
      }
      case "MORNING_PLAN":
        return {
          title: "Gününü planla",
          body: "Bugünün görevlerine öncelik ver.",
        };
      case "WEEKLY_REVIEW":
        return {
          title: "Haftalık değerlendirme",
          body: "Haftanı değerlendir ve yeni haftayı planla.",
        };
    }
  }
  // Commit `sentAt` before sending: a crash loses one reminder instead of repeating it.
  async function claim(scope: Scope, id: string, s: Settings) {
    const { tx } = scope;
    const now = clock.now();
    const { count } = await tx.reminder.updateMany({
      where: { id, sentAt: null },
      data: { sentAt: now },
    });
    if (!count) return null;
    const r = await tx.reminder.findUniqueOrThrow({ where: { id }, include });
    const message = await compose(scope, r, s);
    if (!message) {
      await tx.reminder.delete({ where: { id } });
      return null;
    }
    if (r.appointment?.recurrenceRule)
      await reminders.planAppointment(scope, r.appointment, s);
    return now.getTime() - r.remindAt.getTime() > staleAfter
      ? null
      : { message, sentAt: now };
  }
  async function deliver(ownerId: string, message: NotificationMessage) {
    const devices = await db.deviceRegistration.findMany({
      where: { ownerId },
    });
    const results = await Promise.all(
      devices.map(async (device) => {
        const channel = channels[device.channel];
        if (!channel) return "skipped" as const;
        try {
          await channel.send(device, message);
          return "sent" as const;
        } catch (e) {
          if (!(e instanceof InvalidDevice)) return "failed" as const;
          await db.deviceRegistration.deleteMany({ where: { id: device.id } });
          return "skipped" as const;
        }
      }),
    );
    return results.includes("sent") || !results.includes("failed");
  }
  return {
    async dispatchDue(owner: Owner, now: Date) {
      const run = <T>(work: (scope: Scope) => Promise<T>) =>
        transaction(db, owner.id, work);
      const settings = await run(async (scope) => {
        const s = await readSettings(scope);
        await reminders.ensurePrompts(scope, s);
        return s;
      });
      const due = await db.reminder.findMany({
        where: { ownerId: owner.id, sentAt: null, remindAt: { lte: now } },
        orderBy: { remindAt: "asc" },
        select: { id: true },
      });
      for (const { id } of due) {
        const claimed = await run((scope) => claim(scope, id, settings));
        if (!claimed) continue;
        if (!(await deliver(owner.id, claimed.message)))
          // Retried by the next ticks until it is stale.
          await db.reminder.updateMany({
            where: { id, sentAt: claimed.sentAt },
            data: { sentAt: null },
          });
      }
    },
  };
}

const deviceInput = z.strictObject({
  token: z.string().trim().min(20).max(4096),
  channel: z.enum(["FCM", "WEB_PUSH"]),
});
export function notificationRoutes({ clock }: { clock: ClockGateway }) {
  return (api: Router) => {
    api.post("/devices", async (req, res) => {
      const { token, channel } = deviceInput.parse(req.body);
      await res.locals.run(async ({ tx, ownerId }) => {
        const data = { ownerId, channel, lastSeenAt: clock.now() };
        await tx.deviceRegistration.upsert({
          where: { token },
          create: { token, ...data },
          update: data,
        });
      });
      res.sendStatus(204);
    });
    api.delete("/devices", async (req, res) => {
      const { token } = deviceInput.pick({ token: true }).parse(req.body);
      await res.locals.run(({ tx, ownerId }) =>
        tx.deviceRegistration.deleteMany({ where: { ownerId, token } }),
      );
      res.sendStatus(204);
    });
  };
}
