import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { ExportFile } from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import { conflict, missing } from "../../core/storage";

// Explicit selections prevent newly added private columns from entering the archive.
export async function exportData(
  db: PrismaClient,
  ownerId: string,
  cipher: FieldCipher,
  now: Date,
): Promise<ExportFile> {
  return db.$transaction(
    async (tx) => {
      const records = {
        User: await tx.user.findMany({
          where: { id: ownerId },
          select: {
            name: true,
            email: true,
            timeZone: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        Settings: (
          await tx.settings.findMany({
            where: { ownerId },
            select: {
              morningPlanningTime: true,
              weeklyReviewDay: true,
              weeklyReviewTime: true,
              taskLeadMinutes: true,
              appointmentLeadMinutes: true,
              prioritySuggestions: true,
              weeklySuggestions: true,
              habitReminders: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ morningPlanningTime, weeklyReviewTime, ...rest }) => ({
          ...rest,
          morningPlanningTime:
            morningPlanningTime?.toISOString().slice(11, 16) ?? null,
          weeklyReviewTime:
            weeklyReviewTime?.toISOString().slice(11, 16) ?? null,
        })),
        Vision: (
          await tx.vision.findMany({
            where: { ownerId },
            select: {
              id: true,
              statementEnc: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ statementEnc, ...rest }) => ({
          ...rest,
          statement: cipher.open(ownerId, "Vision.statementEnc", statementEnc),
        })),
        Value: await tx.value.findMany({
          where: { ownerId },
          select: {
            id: true,
            visionId: true,
            name: true,
            description: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        Mission: (
          await tx.mission.findMany({
            where: { ownerId },
            select: {
              id: true,
              parentMissionId: true,
              isMain: true,
              statementEnc: true,
              status: true,
              lastUpdated: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ statementEnc, ...rest }) => ({
          ...rest,
          statement: cipher.open(ownerId, "Mission.statementEnc", statementEnc),
        })),
        MissionVersion: (
          await tx.missionVersion.findMany({
            where: { ownerId },
            select: {
              id: true,
              missionId: true,
              statementEnc: true,
              savedOn: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ statementEnc, ...rest }) => ({
          ...rest,
          statement: cipher.open(
            ownerId,
            "MissionVersion.statementEnc",
            statementEnc,
          ),
        })),
        Role: await tx.role.findMany({
          where: { ownerId },
          select: {
            id: true,
            name: true,
            description: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        Goal: (
          await tx.goal.findMany({
            where: { ownerId },
            select: {
              id: true,
              missionId: true,
              parentGoalId: true,
              roleId: true,
              title: true,
              description: true,
              targetDate: true,
              status: true,
              completedOn: true,
              archivedOn: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ targetDate, completedOn, archivedOn, ...rest }) => ({
          ...rest,
          targetDate: targetDate?.toISOString().slice(0, 10) ?? null,
          completedOn: completedOn?.toISOString().slice(0, 10) ?? null,
          archivedOn: archivedOn?.toISOString().slice(0, 10) ?? null,
        })),
        InboxItem: await tx.inboxItem.findMany({
          where: { ownerId },
          select: {
            id: true,
            text: true,
            capturedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        Task: (
          await tx.task.findMany({
            where: { ownerId },
            select: {
              id: true,
              missionId: true,
              goalId: true,
              parentTaskId: true,
              appointmentId: true,
              title: true,
              description: true,
              dueDateTime: true,
              location: true,
              importance: true,
              urgency: true,
              estimatedEffortMin: true,
              status: true,
              isNextAction: true,
              deferredUntil: true,
              archived: true,
              completedOn: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ deferredUntil, completedOn, ...rest }) => ({
          ...rest,
          deferredUntil: deferredUntil?.toISOString().slice(0, 10) ?? null,
          completedOn: completedOn?.toISOString().slice(0, 10) ?? null,
        })),
        Context: await tx.context.findMany({
          where: { ownerId },
          select: { id: true, name: true, createdAt: true, updatedAt: true },
        }),
        TaskContext: await tx.taskContext.findMany({
          where: { ownerId },
          select: {
            taskId: true,
            contextId: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        ChecklistItem: await tx.checklistItem.findMany({
          where: { ownerId },
          select: {
            id: true,
            taskId: true,
            text: true,
            done: true,
            position: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        TimeEntry: (
          await tx.timeEntry.findMany({
            where: { ownerId },
            select: {
              id: true,
              taskId: true,
              date: true,
              durationMin: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ date, ...rest }) => ({
          ...rest,
          date: date?.toISOString().slice(0, 10) ?? null,
        })),
        TaskNote: (
          await tx.taskNote.findMany({
            where: { ownerId },
            select: {
              id: true,
              taskId: true,
              textEnc: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ textEnc, ...rest }) => ({
          ...rest,
          text: cipher.open(ownerId, "TaskNote.textEnc", textEnc),
        })),
        DailyPlan: (
          await tx.dailyPlan.findMany({
            where: { ownerId },
            select: {
              id: true,
              date: true,
              rolledOver: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ date, ...rest }) => ({
          ...rest,
          date: date?.toISOString().slice(0, 10) ?? null,
        })),
        DailyTaskEntry: await tx.dailyTaskEntry.findMany({
          where: { ownerId },
          select: {
            id: true,
            dailyPlanId: true,
            taskId: true,
            priorityClass: true,
            rank: true,
            carriedOver: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        DailyNote: (
          await tx.dailyNote.findMany({
            where: { ownerId },
            select: {
              id: true,
              dailyPlanId: true,
              textEnc: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ textEnc, ...rest }) => ({
          ...rest,
          text: cipher.open(ownerId, "DailyNote.textEnc", textEnc),
        })),
        Appointment: await tx.appointment.findMany({
          where: { ownerId },
          select: {
            id: true,
            missionId: true,
            calendarAccountId: true,
            title: true,
            start: true,
            end: true,
            location: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        RecurrenceRule: (
          await tx.recurrenceRule.findMany({
            where: { ownerId },
            select: {
              appointmentId: true,
              frequency: true,
              daysOfWeek: true,
              endDate: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ endDate, ...rest }) => ({
          ...rest,
          endDate: endDate?.toISOString().slice(0, 10) ?? null,
        })),
        AppointmentNote: (
          await tx.appointmentNote.findMany({
            where: { ownerId },
            select: {
              id: true,
              appointmentId: true,
              textEnc: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ textEnc, ...rest }) => ({
          ...rest,
          text: cipher.open(ownerId, "AppointmentNote.textEnc", textEnc),
        })),
        CalendarAccount: await tx.calendarAccount.findMany({
          where: { ownerId },
          select: {
            id: true,
            provider: true,
            accountName: true,
            needsReconnect: true,
            lastSyncedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        SyncRecord: await tx.syncRecord.findMany({
          where: { ownerId },
          select: {
            id: true,
            calendarAccountId: true,
            appointmentId: true,
            externalEventId: true,
            lastSyncedAt: true,
            status: true,
            pendingOperation: true,
            retryCount: true,
            pendingModifiedAt: true,
            externalRevision: true,
            createAttempted: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        SyncNotice: await tx.syncNotice.findMany({
          where: { ownerId },
          select: {
            id: true,
            title: true,
            outcome: true,
            replaced: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        Habit: (
          await tx.habit.findMany({
            where: { ownerId },
            select: {
              id: true,
              name: true,
              type: true,
              targetDaysPerWeek: true,
              startDate: true,
              reminderTime: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ startDate, reminderTime, ...rest }) => ({
          ...rest,
          startDate: startDate?.toISOString().slice(0, 10) ?? null,
          reminderTime: reminderTime?.toISOString().slice(11, 16) ?? null,
        })),
        HabitCheck: (
          await tx.habitCheck.findMany({
            where: { ownerId },
            select: {
              habitId: true,
              date: true,
              done: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ date, ...rest }) => ({
          ...rest,
          date: date?.toISOString().slice(0, 10) ?? null,
        })),
        WeeklyPlan: (
          await tx.weeklyPlan.findMany({
            where: { ownerId },
            select: {
              id: true,
              weekStart: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ weekStart, ...rest }) => ({
          ...rest,
          weekStart: weekStart?.toISOString().slice(0, 10) ?? null,
        })),
        KeyTask: (
          await tx.keyTask.findMany({
            where: { ownerId },
            select: {
              weeklyPlanId: true,
              taskId: true,
              roleId: true,
              plannedDate: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ plannedDate, ...rest }) => ({
          ...rest,
          plannedDate: plannedDate?.toISOString().slice(0, 10) ?? null,
        })),
        WeeklyReview: (
          await tx.weeklyReview.findMany({
            where: { ownerId },
            select: {
              weeklyPlanId: true,
              wentWellEnc: true,
              wentBadlyEnc: true,
              proudOfEnc: true,
              createdAt: true,
              updatedAt: true,
            },
          })
        ).map(({ wentWellEnc, wentBadlyEnc, proudOfEnc, ...rest }) => ({
          ...rest,
          wentWell: cipher.open(
            ownerId,
            "WeeklyReview.wentWellEnc",
            wentWellEnc,
          ),
          wentBadly: cipher.open(
            ownerId,
            "WeeklyReview.wentBadlyEnc",
            wentBadlyEnc,
          ),
          proudOf: cipher.open(ownerId, "WeeklyReview.proudOfEnc", proudOfEnc),
        })),
        Reminder: await tx.reminder.findMany({
          where: { ownerId },
          select: {
            id: true,
            purpose: true,
            taskId: true,
            appointmentId: true,
            habitId: true,
            remindAt: true,
            sentAt: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        DeviceRegistration: await tx.deviceRegistration.findMany({
          where: { ownerId },
          select: {
            id: true,
            channel: true,
            lastSeenAt: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
      } satisfies Record<Prisma.ModelName, unknown[]>;
      if (!records.User.length) missing();
      return {
        formatVersion: 1 as const,
        exportedAt: now.toISOString(),
        records,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30000,
    },
  );
}

export const deleteConfirmation = z.strictObject({
  confirmed: z.literal(true),
  updatedAt: z.iso.datetime({ precision: 3 }),
});
export type Revoke = (provider: string, token: string) => Promise<void>;
export const revokeGoogle: Revoke = async (provider, token) => {
  if (provider !== "GOOGLE") return;
  const response = await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("OAuth revocation failed");
};

export async function deleteAccount(
  db: PrismaClient,
  ownerId: string,
  version: string,
  cipher: FieldCipher,
  revoke: Revoke = revokeGoogle,
) {
  // Claim the observed settings version first. A stale confirmation must not revoke credentials.
  const accounts = await db.$transaction(async (tx) => {
    const result = await tx.settings.deleteMany({
      where: { ownerId, updatedAt: new Date(version) },
    });
    if (!result.count) {
      if (await tx.settings.findUnique({ where: { ownerId } })) conflict();
      missing();
    }
    const credentials = await tx.calendarAccount.findMany({
      where: { ownerId },
      select: { provider: true, refreshTokenEnc: true },
    });
    await tx.deviceRegistration.deleteMany({ where: { ownerId } });
    await tx.user.delete({ where: { id: ownerId } });
    return credentials;
  });
  // Provider outages and unreadable old tokens cannot prevent a committed local deletion.
  await Promise.allSettled(
    accounts.map(async (a) =>
      revoke(
        a.provider,
        cipher.open(
          ownerId,
          "CalendarAccount.refreshTokenEnc",
          a.refreshTokenEnc,
        ),
      ),
    ),
  );
}
