import { randomUUID } from "node:crypto";
import type { CalendarAccount, Prisma, PrismaClient } from "@prisma/client";
import type {
  CalendarProvider,
  ClockGateway,
  EventData,
  ExternalChange,
  ProviderAccount,
  SyncOutcome,
} from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import {
  Failure,
  nextVersion,
  transaction,
  type Scope,
} from "../../core/storage";
import type { AppointmentListener, AppointmentService } from "../appointment";
import { toDay } from "../planning/days";
import type { Owner } from "../scheduler";
import { AccessRevoked, PreconditionFailed } from "./google";

const include = {
  appointment: { include: { recurrenceRule: true } },
} satisfies Prisma.SyncRecordInclude;
type RecordRow = Prisma.SyncRecordGetPayload<{ include: typeof include }>;
type LinkedAppointment = NonNullable<RecordRow["appointment"]>;
type Payload = { data: EventData; modifiedAt: string };

export const newEventId = () => randomUUID().replaceAll("-", "");
// Lock order is appointment, then record: the same order a local edit uses.
async function lockRecord({ tx, ownerId }: Scope, id: string) {
  await tx.$queryRaw`
    SELECT a."id" FROM "Appointment" a
    JOIN "SyncRecord" r ON r."appointmentId" = a."id"
    WHERE r."id" = ${id}::uuid AND r."ownerId" = ${ownerId}::uuid
    FOR UPDATE OF a`;
  await tx.$queryRaw`
    SELECT "id" FROM "SyncRecord"
    WHERE "id" = ${id}::uuid AND "ownerId" = ${ownerId}::uuid FOR UPDATE`;
  return tx.syncRecord.findFirst({ where: { id, ownerId }, include });
}
function eventData(a: LinkedAppointment): EventData {
  const rule = a.recurrenceRule;
  return {
    title: a.title,
    start: a.start.toISOString(),
    end: a.end.toISOString(),
    location: a.location,
    ...(rule
      ? {
          recurrence: {
            frequency: rule.frequency,
            daysOfWeek: rule.daysOfWeek,
            ...(rule.endDate ? { endDate: toDay(rule.endDate) } : {}),
          },
        }
      : {}),
  };
}
const summary = ({ title, start, end, location }: EventData) => ({
  title,
  start,
  end,
  location,
});
const sameContent = (a: EventData, b: EventData) =>
  JSON.stringify(summary(a)) === JSON.stringify(summary(b));

// CalendarSyncControl, local side (SS-9): queue the change in the same transaction (FR-54).
export function calendarListener(clock: ClockGateway): AppointmentListener {
  return async (scope, appointment, kind, origin) => {
    if (origin === "EXTERNAL") return;
    const { tx, ownerId } = scope;
    const found = await tx.syncRecord.findFirst({
      where: { ownerId, appointmentId: appointment.id },
      select: { id: true },
    });
    const record = found && (await lockRecord(scope, found.id));
    if (!record) {
      if (kind !== "DELETE" && appointment.calendarAccountId)
        await tx.syncRecord.create({
          data: {
            ownerId,
            calendarAccountId: appointment.calendarAccountId,
            appointmentId: appointment.id,
            externalEventId: newEventId(),
            status: "SYNCED",
            pendingOperation: "PUSH",
            pendingModifiedAt: clock.now(),
          },
        });
      return;
    }
    // Google rejects a rule on one occurrence of its own series ("<id>_20261228T060000Z").
    if (
      appointment.recurrenceRule &&
      /_\d{8}(T\d{6}Z)?$/.test(record.externalEventId)
    )
      throw new Failure(
        400,
        "RECURRENCE",
        "Tekrarlı bir takvim etkinliğinin tek günü ayrıca tekrarlanamaz.",
      );
    // Nothing was ever sent, so there is nothing to delete at the provider.
    if (
      kind === "DELETE" &&
      !record.createAttempted &&
      record.externalRevision === null
    ) {
      await tx.syncRecord.delete({ where: { id: record.id } });
      return;
    }
    await tx.syncRecord.update({
      where: { id: record.id },
      data: {
        pendingOperation: kind === "DELETE" ? "DELETE" : "PUSH",
        // Strictly increasing: an answer to an older request never clears this change.
        pendingModifiedAt: record.pendingModifiedAt
          ? nextVersion(record.pendingModifiedAt, clock.now())
          : clock.now(),
        status: "SYNCED",
        retryCount: 0,
        ...(kind === "DELETE" ? { appointmentId: null } : {}),
      },
    });
  };
}

export type SyncDeps = {
  db: PrismaClient;
  clock: ClockGateway;
  cipher: FieldCipher;
  appointments: AppointmentService;
  provider?: CalendarProvider;
};
export function calendarSync(deps: SyncDeps) {
  const { db, clock, cipher, appointments, provider } = deps;
  const { applyExternal } = appointments;

  const notice = (
    { tx, ownerId }: Scope,
    title: string,
    outcome: SyncOutcome,
    replaced: EventData | null,
    syncRecordId?: string,
  ) =>
    tx.syncNotice.create({
      data: {
        ownerId,
        title,
        outcome,
        syncRecordId,
        ...(replaced ? { replaced: summary(replaced) } : {}),
      },
    });
  const synced = (revision: string) => ({
    externalRevision: revision,
    pendingOperation: "NONE" as const,
    pendingModifiedAt: null,
    createPayloadEnc: null,
    status: "SYNCED" as const,
    retryCount: 0,
    lastSyncedAt: clock.now(),
  });

  // --- Remote changes without a pending local operation (FR-52, FR-55).
  async function applyInbound(
    scope: Scope,
    account: CalendarAccount,
    change: ExternalChange,
  ) {
    const { tx, ownerId } = scope;
    const key = {
      calendarAccountId: account.id,
      externalEventId: change.eventId,
    };
    const found = await tx.syncRecord.findFirst({
      where: { ownerId, ...key },
      select: { id: true },
    });
    if (!found) {
      if (change.kind === "DELETE") return;
      const id = randomUUID();
      await applyExternal.create(scope, id, change.data!, account.id);
      await tx.syncRecord.create({
        data: {
          ownerId,
          ...key,
          appointmentId: id,
          createAttempted: true,
          ...synced(change.revision),
        },
      });
      return;
    }
    const record = await lockRecord(scope, found.id);
    // A pending record is reconciled by `settle`, which reads the event again.
    if (!record || record.pendingOperation !== "NONE") return;
    if (change.kind === "DELETE") {
      if (record.appointmentId)
        await applyExternal.remove(scope, record.appointmentId);
      await tx.syncRecord.delete({ where: { id: record.id } });
      return;
    }
    if (record.externalRevision === change.revision) return;
    if (record.appointmentId)
      await applyExternal.update(scope, record.appointmentId, change.data!);
    await tx.syncRecord.update({
      where: { id: record.id },
      data: synced(change.revision),
    });
  }
  async function pull(
    account: CalendarAccount,
    acc: ProviderAccount,
    api: CalendarProvider,
  ) {
    const run = <T>(work: (scope: Scope) => Promise<T>) =>
      transaction(db, account.ownerId, work);
    const { changes, syncToken, window } = await api.listChanges(
      acc,
      clock.now().toISOString(),
    );
    const known = new Set(
      (
        await db.syncRecord.findMany({
          where: { calendarAccountId: account.id },
          select: { externalEventId: true },
        })
      ).map((r) => r.externalEventId),
    );
    const seen = new Set<string>();
    // Occurrences of a series that SPTM created: the series itself is compared instead.
    const series = new Set<string>();
    for (const change of changes) {
      seen.add(change.eventId);
      if (change.seriesId) seen.add(change.seriesId);
      if (change.seriesId && known.has(change.seriesId))
        series.add(change.seriesId);
      else await run((scope) => applyInbound(scope, account, change));
    }
    for (const id of series) {
      const change = await api.readEvent(acc, id);
      await run((scope) => applyInbound(scope, account, change));
    }
    if (window) {
      const missing = await db.syncRecord.findMany({
        where: {
          calendarAccountId: account.id,
          pendingOperation: "NONE",
          externalEventId: { notIn: [...seen] },
          appointment: {
            is: {
              start: { lt: new Date(window.to) },
              end: { gt: new Date(window.from) },
            },
          },
        },
        select: { externalEventId: true },
      });
      for (const { externalEventId } of missing) {
        const change = await api.readEvent(acc, externalEventId);
        await run((scope) => applyInbound(scope, account, change));
      }
    }
    // Advance only after every change was applied; the public version stays the same.
    await db.calendarAccount.updateMany({
      where: { id: account.id },
      data: {
        syncToken,
        lastSyncedAt: clock.now(),
        updatedAt: account.updatedAt,
      },
    });
  }

  // --- Pending local operations (FR-54, FR-57, FR-58).
  async function settle(
    ownerId: string,
    id: string,
    acc: ProviderAccount,
    api: CalendarProvider,
  ) {
    const run = <T>(work: (scope: Scope) => Promise<T>) =>
      transaction(db, ownerId, work);
    // Runs `work` only if no newer local change arrived since `seen` was captured.
    // Otherwise the pass repeats with the newer version.
    const unchanged = (
      seen: RecordRow,
      work: (scope: Scope, record: RecordRow) => Promise<unknown>,
      otherwise?: (scope: Scope) => Promise<unknown>,
    ) =>
      run(async (scope) => {
        const record = await lockRecord(scope, id);
        if (!record) return true;
        const same =
          record.pendingOperation === seen.pendingOperation &&
          record.pendingModifiedAt?.getTime() ===
            seen.pendingModifiedAt?.getTime();
        if (same) await work(scope, record);
        else await otherwise?.(scope);
        return same;
      });

    for (let attempt = 0; attempt < 4; attempt++) {
      const record = await run(async (scope) => {
        const r = await lockRecord(scope, id);
        if (!r || r.pendingOperation === "NONE") return null;
        if (r.externalRevision !== null || r.createAttempted) return r;
        // Commit the identity and the first payload before the first request.
        const payload: Payload = {
          data: eventData(r.appointment!),
          modifiedAt: r.pendingModifiedAt!.toISOString(),
        };
        return scope.tx.syncRecord.update({
          where: { id },
          data: {
            createAttempted: true,
            createPayloadEnc: cipher.seal(
              ownerId,
              "SyncRecord.createPayloadEnc",
              JSON.stringify(payload),
            ),
          },
          include,
        });
      });
      if (!record) return;
      const eventId = record.externalEventId;
      const modifiedAt = record.pendingModifiedAt!;

      if (record.externalRevision === null) {
        const payload: Payload = JSON.parse(
          cipher.open(
            ownerId,
            "SyncRecord.createPayloadEnc",
            record.createPayloadEnc!,
          ),
        );
        const remote = await api.createEvent(acc, eventId, payload.data);
        // An existing event with other content was edited remotely in the meantime. An
        // empty revision makes the next pass compare the two versions.
        const ours =
          remote.kind === "UPDATE" && sameContent(remote.data!, payload.data);
        await run(async (scope) => {
          const r = await lockRecord(scope, id);
          if (!r) return;
          const acknowledged =
            ours &&
            r.pendingOperation === "PUSH" &&
            r.pendingModifiedAt?.toISOString() === payload.modifiedAt;
          await scope.tx.syncRecord.update({
            where: { id },
            data: acknowledged
              ? synced(remote.revision)
              : {
                  externalRevision: ours ? remote.revision : "",
                  createPayloadEnc: null,
                },
          });
        });
        continue;
      }

      const remote = await api.readEvent(acc, eventId);
      const changed = remote.revision !== record.externalRevision;
      const remoteWins =
        changed &&
        remote.modifiedAt !== null &&
        Date.parse(remote.modifiedAt) >= modifiedAt.getTime();
      try {
        if (record.pendingOperation === "DELETE") {
          if (remote.kind === "UPDATE" && !remoteWins)
            await api.deleteEvent(acc, eventId, remote.revision);
          const restore = remote.kind === "UPDATE" && remoteWins;
          await unchanged(record, async (scope) => {
            const { tx } = scope;
            if (!restore) {
              if (changed && remote.kind === "UPDATE")
                await notice(
                  scope,
                  remote.data!.title,
                  "LOCAL_KEPT",
                  remote.data!,
                );
              await tx.syncRecord.delete({ where: { id } });
              return;
            }
            // The event was edited after the local deletion: bring it back.
            const appointmentId = randomUUID();
            await applyExternal.create(
              scope,
              appointmentId,
              remote.data!,
              acc.id,
            );
            await tx.syncRecord.update({
              where: { id },
              data: { appointmentId, ...synced(remote.revision) },
            });
            await notice(scope, remote.data!.title, "REMOTE_KEPT", null);
          });
          return;
        }

        const appointment = record.appointment!;
        const local = eventData(appointment);
        if (remote.kind === "DELETE" && remote.modifiedAt === null) {
          await unchanged(record, async (scope) => {
            await scope.tx.syncRecord.update({
              where: { id },
              data: { status: "FAILED" },
            });
            await notice(scope, local.title, "UNRESOLVED", null, id);
          });
          return;
        }
        if (remoteWins) {
          const done = await unchanged(record, async (scope) => {
            if (remote.kind === "DELETE") {
              await applyExternal.remove(scope, appointment.id);
              await scope.tx.syncRecord.delete({ where: { id } });
            } else {
              await applyExternal.update(scope, appointment.id, remote.data!);
              await scope.tx.syncRecord.update({
                where: { id },
                data: synced(remote.revision),
              });
            }
            await notice(scope, local.title, "REMOTE_KEPT", local);
          });
          if (done) return;
          continue;
        }
        // Remove a remote rule only if there is one that SPTM understands.
        if (local.recurrence === undefined && remote.data?.recurrence)
          local.recurrence = null;
        const saved = await api.updateEvent(
          acc,
          eventId,
          local,
          remote.revision,
        );
        const done = await unchanged(
          record,
          async (scope) => {
            await scope.tx.syncRecord.update({
              where: { id },
              data: synced(saved.revision),
            });
            if (changed)
              await notice(
                scope,
                local.title,
                "LOCAL_KEPT",
                remote.data ?? null,
              );
          },
          // A newer local edit stays queued on top of the acknowledged revision.
          (scope) =>
            scope.tx.syncRecord.update({
              where: { id },
              data: { externalRevision: saved.revision },
            }),
        );
        if (done) return;
      } catch (e) {
        if (!(e instanceof PreconditionFailed)) throw e;
      }
    }
    throw new Error("Calendar event keeps changing");
  }

  const pending = (calendarAccountId: string) => ({
    calendarAccountId,
    pendingOperation: { not: "NONE" as const },
    syncNoticeRows: { none: { outcome: "UNRESOLVED" as const } },
  });
  const failed = {
    status: "FAILED" as const,
    retryCount: { increment: 1 },
  };
  async function syncAccount(
    owner: Owner,
    account: CalendarAccount,
    api: CalendarProvider,
  ) {
    const acc: ProviderAccount = {
      id: account.id,
      syncToken: account.syncToken,
      timeZone: owner.timeZone,
      refreshToken: cipher.open(
        account.ownerId,
        "CalendarAccount.refreshTokenEnc",
        account.refreshTokenEnc,
      ),
    };
    try {
      await pull(account, acc, api);
    } catch (e) {
      await db.syncRecord.updateMany({
        where: pending(account.id),
        data: failed,
      });
      throw e;
    }
    const records = await db.syncRecord.findMany({
      where: pending(account.id),
      orderBy: { pendingModifiedAt: "asc" },
      select: { id: true },
    });
    let error: unknown;
    for (const { id } of records)
      try {
        await settle(owner.id, id, acc, api);
      } catch (e) {
        await db.syncRecord.updateMany({
          where: { id, pendingOperation: { not: "NONE" } },
          data: failed,
        });
        if (e instanceof AccessRevoked) throw e;
        error = e;
      }
    if (error) throw error;
  }

  return {
    // One pass over every connected calendar. SchedulerService.poll prevents overlap.
    async pollChanges(owner: Owner) {
      if (!provider) return;
      const accounts = await db.calendarAccount.findMany({
        where: { ownerId: owner.id, needsReconnect: false },
        orderBy: { createdAt: "asc" },
      });
      let error: unknown;
      for (const account of accounts)
        try {
          await syncAccount(owner, account, provider);
        } catch (e) {
          error = e;
          if (e instanceof AccessRevoked)
            await db.calendarAccount.updateMany({
              where: { id: account.id },
              data: { needsReconnect: true },
            });
        }
      if (error) throw error;
    },
    // The owner's explicit answer to an UNRESOLVED notice.
    async resolve(scope: Scope, noticeId: string, choice: "LOCAL" | "REMOTE") {
      const { tx, ownerId } = scope;
      const row = await tx.syncNotice.findFirst({
        where: { id: noticeId, ownerId, outcome: "UNRESOLVED" },
      });
      if (!row) return false;
      const record =
        row.syncRecordId && (await lockRecord(scope, row.syncRecordId));
      if (record && choice === "REMOTE") {
        if (record.appointmentId)
          await applyExternal.remove(scope, record.appointmentId);
        await tx.syncRecord.delete({ where: { id: record.id } });
      } else if (record && record.pendingOperation === "PUSH") {
        // The old identity is gone at the provider: queue the appointment as a new event.
        await tx.syncRecord.update({
          where: { id: record.id },
          data: {
            externalEventId: newEventId(),
            externalRevision: null,
            createAttempted: false,
            createPayloadEnc: null,
            status: "SYNCED",
            retryCount: 0,
          },
        });
      }
      await tx.syncNotice.delete({ where: { id: noticeId } });
      return true;
    },
  };
}
export type CalendarSync = ReturnType<typeof calendarSync>;
