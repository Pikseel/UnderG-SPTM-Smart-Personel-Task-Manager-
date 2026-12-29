import type { Router } from "express";
import type {
  CalendarAccount as AccountRow,
  Prisma,
  PrismaClient,
  SyncNotice as NoticeRow,
} from "@prisma/client";
import { z } from "zod";
import type {
  CalendarAccount,
  CalendarProvider,
  Integrations,
  SyncNotice,
} from "../../../../../packages/contracts";
import type { FieldCipher } from "../../core/encryption";
import { checkWrite, Failure, missing } from "../../core/storage";
import type { Owner } from "../scheduler";
import { ConnectRejected } from "./google";
import type { CalendarSync } from "./sync";

export { calendarListener, calendarSync } from "./sync";
export { googleCalendar } from "./google";

const uuid = z.uuid();
const connectInput = z.strictObject({
  provider: z.enum(["GOOGLE", "OUTLOOK", "LOCAL_DEVICE"]),
  authCode: z.string().min(1).max(2048),
  client: z.enum(["web", "android"]),
});
const versionInput = z.strictObject({
  updatedAt: z.iso.datetime({ precision: 3 }),
});
const choiceInput = z.strictObject({ choice: z.enum(["LOCAL", "REMOTE"]) });

// Never add the credential or the sync position to this projection (NFR-L2).
const accountView = (a: AccountRow): CalendarAccount => ({
  id: a.id,
  updatedAt: a.updatedAt.toISOString(),
  provider: a.provider,
  accountName: a.accountName,
  lastSyncedAt: a.lastSyncedAt?.toISOString() ?? null,
  needsReconnect: a.needsReconnect,
});
const noticeView = (n: NoticeRow): SyncNotice => ({
  id: n.id,
  updatedAt: n.updatedAt.toISOString(),
  createdAt: n.createdAt.toISOString(),
  title: n.title,
  outcome: n.outcome,
  replaced: n.replaced as Prisma.JsonObject as SyncNotice["replaced"],
});
const rejections: Record<string, string> = {
  CODE: "Google izni doğrulanamadı. Yeniden deneyin.",
  SCOPE: "Takvim etkinlikleri için izin verilmedi.",
  REFRESH:
    "Google kalıcı erişim vermedi. Google hesabınızın bağlantılar sayfasından SPTM erişimini kaldırıp yeniden bağlayın.",
};
const unavailable = () =>
  new Failure(
    502,
    "CALENDAR_UNAVAILABLE",
    "Takvim eşitlenemedi. Değişiklikleriniz saklandı ve yeniden denenecek.",
  );

// CalendarService facade (SS-9). `poll` is SchedulerService.poll, so a manual refresh joins
// a pass that is already running.
export function calendarRoutes(deps: {
  db: PrismaClient;
  cipher: FieldCipher;
  sync: CalendarSync;
  poll: (owner: Owner) => Promise<void>;
  provider?: CalendarProvider;
  notifications: boolean;
  tasks?: boolean;
}) {
  const { db, cipher, sync, poll, provider, notifications } = deps;
  return (api: Router) => {
    api.get("/integrations", (_req, res) => {
      const view: Integrations = {
        calendar: !!provider,
        notifications,
        tasks: !!deps.tasks,
      };
      res.json(view);
    });
    api.get("/calendars", async (_req, res) => {
      const rows = await res.locals.run(({ tx, ownerId }) =>
        tx.calendarAccount.findMany({
          where: { ownerId },
          orderBy: { createdAt: "asc" },
        }),
      );
      res.json(rows.map(accountView));
    });
    api.post("/calendars", async (req, res) => {
      const input = connectInput.parse(req.body);
      if (!provider || input.provider !== "GOOGLE")
        throw new Failure(
          503,
          "NOT_CONFIGURED",
          "Bu takvim bağlantısı sunucuda yapılandırılmamış.",
        );
      const granted = await provider
        .connect(input.authCode, input.client)
        .catch((e) => {
          if (e instanceof ConnectRejected)
            throw new Failure(400, "CALENDAR_ACCESS", rejections[e.message]);
          throw unavailable();
        });
      const { session } = res.locals;
      const id = await res.locals.run(async ({ tx, ownerId }) => {
        const key = {
          provider: input.provider,
          accountName: granted.accountName,
        };
        const access = {
          refreshTokenEnc: cipher.seal(
            ownerId,
            "CalendarAccount.refreshTokenEnc",
            granted.refreshToken,
          ),
          needsReconnect: false,
        };
        // Serialize two concurrent connections of the same calendar.
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${ownerId}::uuid FOR UPDATE`;
        const known = await tx.calendarAccount.findFirst({
          where: { ownerId, ...key },
        });
        const row = known
          ? await tx.calendarAccount.update({
              where: { id: known.id },
              data: access,
            })
          : await tx.calendarAccount.create({
              data: { ownerId, ...key, ...access },
            });
        return row.id;
      });
      const read = () =>
        db.calendarAccount.findUniqueOrThrow({ where: { id } });
      // The connection is saved even if the first import fails; the next poll repeats it.
      // A pass that started before the connection does not include the new calendar.
      for (let i = 0; i < 2 && !(await read()).lastSyncedAt; i++)
        await poll(session).catch(() => {});
      res.json(accountView(await read()));
    });
    api.post("/calendars/refresh", async (_req, res) => {
      await poll(res.locals.session).catch(() => {
        throw unavailable();
      });
      res.sendStatus(204);
    });
    api.get("/calendars/notices", async (_req, res) => {
      const rows = await res.locals.run(({ tx, ownerId }) =>
        tx.syncNotice.findMany({
          where: { ownerId },
          orderBy: { createdAt: "desc" },
        }),
      );
      res.json(rows.map(noticeView));
    });
    api.post("/calendars/notices/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { choice } = choiceInput.parse(req.body);
      if (!(await res.locals.run((scope) => sync.resolve(scope, id, choice))))
        missing();
      res.sendStatus(204);
    });
    api.delete("/calendars/notices/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      // An unresolved conflict needs an answer; dismissing it would hide a waiting change.
      const { count } = await res.locals.run(({ tx, ownerId }) =>
        tx.syncNotice.deleteMany({
          where: { id, ownerId, outcome: { not: "UNRESOLVED" } },
        }),
      );
      if (!count) missing();
      res.sendStatus(204);
    });
    // Appointments stay (SDD 4-5): the link and the queued operations are removed.
    api.delete("/calendars/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = versionInput.parse(req.body);
      const removed = await res.locals.run(async ({ tx, ownerId }) => {
        const row = await tx.calendarAccount.findFirst({
          where: { id, ownerId },
        });
        await tx.syncNotice.deleteMany({
          where: {
            ownerId,
            outcome: "UNRESOLVED",
            syncRecord: { is: { calendarAccountId: id } },
          },
        });
        const result = await tx.calendarAccount.deleteMany({
          where: { id, ownerId, updatedAt: new Date(updatedAt) },
        });
        await checkWrite(result, async () => row);
        return row!;
      });
      // A provider outage does not undo the local disconnection.
      await provider
        ?.revoke(
          cipher.open(
            removed.ownerId,
            "CalendarAccount.refreshTokenEnc",
            removed.refreshTokenEnc,
          ),
        )
        .catch(() => {});
      res.sendStatus(204);
    });
  };
}
