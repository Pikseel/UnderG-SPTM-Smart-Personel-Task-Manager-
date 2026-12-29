import type {
  Goal as GoalRow,
  Mission as MissionRow,
  Role as RoleRow,
  Value as ValueRow,
} from "@prisma/client";
import { progressSummary } from "./progress";
import { z } from "zod";
import type {
  ClockGateway,
  Goal,
  Mission,
  Role,
  Vision,
  VisionBoard,
} from "../../../../../packages/contracts";
import type { Register } from "../../app";
import type { FieldCipher } from "../../core/encryption";
import {
  conflict,
  Failure,
  missing,
  nextVersion,
  owned,
  type Scope,
} from "../../core/storage";
import { day, toDate, toDay } from "../planning/days";

const uuid = z.uuid().transform((s) => s.toLowerCase());
const version = z.iso.datetime({ precision: 3 });
const remove = z.strictObject({ updatedAt: version });
const textEdit = z.strictObject({
  updatedAt: version.nullable(),
  text: z.string().trim().min(1).max(6000),
});
const description = z.string().trim().max(2000);
const named = z.strictObject({
  updatedAt: version.nullable(),
  name: z.string().trim().min(1).max(120),
  description,
});
const goalInput = z.strictObject({
  id: uuid,
  missionId: uuid,
  roleId: uuid.optional(),
  parentGoalId: uuid.optional(),
  title: z.string().trim().min(1).max(200),
  description: description.min(1),
  targetDate: day,
});
const byCreated = [{ createdAt: "asc" }, { id: "asc" }] as const;
const stamp = ({ id, updatedAt }: { id: string; updatedAt: Date }) => ({
  id,
  updatedAt: updatedAt.toISOString(),
});
const roleView = (row: RoleRow): Role => ({
  ...stamp(row),
  name: row.name,
  description: row.description,
});
const valueView = (row: ValueRow) => ({
  ...roleView(row),
  visionId: row.visionId,
});
export function goalView(row: GoalRow): Goal {
  return {
    ...stamp(row),
    title: row.title,
    description: row.description,
    missionId: row.missionId,
    roleId: row.roleId ?? undefined,
    parentGoalId: row.parentGoalId ?? undefined,
    targetDate: toDay(row.targetDate),
    status: row.status,
    completedOn: row.completedOn && toDay(row.completedOn),
    archivedOn: row.archivedOn && toDay(row.archivedOn),
  };
}
function check(row: { updatedAt: Date } | null, updatedAt: string | null) {
  if (!row && updatedAt !== null) missing();
  if ((row?.updatedAt.toISOString() ?? null) !== updatedAt) conflict();
}
function blocked(message: string): never {
  throw new Failure(409, "IN_USE", message);
}
// Serialize tree changes, version checks and history inserts for one owner.
export function locked<T>(action: (scope: Scope) => Promise<T>) {
  return async (scope: Scope) => {
    await scope.tx
      .$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${scope.ownerId}::uuid FOR UPDATE`;
    return action(scope);
  };
}
async function roles({ tx, ownerId }: Scope) {
  return (
    await tx.role.findMany({ where: { ownerId }, orderBy: [...byCreated] })
  ).map(roleView);
}
async function goals({ tx, ownerId }: Scope, missionId?: string) {
  if (
    missionId &&
    !(await tx.mission.findFirst({ where: owned(ownerId, missionId) }))
  )
    missing();
  return (
    await tx.goal.findMany({
      where: { ownerId, missionId, archivedOn: null },
      orderBy: [{ targetDate: "asc" }, { id: "asc" }],
    })
  ).map(goalView);
}
export function missionRoutes({
  clock,
  cipher,
}: {
  clock: ClockGateway;
  cipher: FieldCipher;
}): Register {
  function missionView(row: MissionRow): Mission {
    return {
      ...stamp(row),
      parentMissionId: row.parentMissionId,
      isMain: row.isMain,
      status: row.status,
      text: cipher.open(row.ownerId, "Mission.statementEnc", row.statementEnc),
    };
  }
  async function missions({ tx, ownerId }: Scope) {
    return (
      await tx.mission.findMany({
        where: { ownerId },
        orderBy: [{ isMain: "desc" }, ...byCreated],
      })
    ).map(missionView);
  }
  async function vision({ tx, ownerId }: Scope): Promise<Vision | null> {
    const row = await tx.vision.findUnique({
      where: { ownerId },
      include: { valueRows: { where: { ownerId }, orderBy: [...byCreated] } },
    });
    return (
      row && {
        ...stamp(row),
        text: cipher.open(ownerId, "Vision.statementEnc", row.statementEnc),
        values: row.valueRows.map(valueView),
      }
    );
  }
  function saveMission(body: unknown, id?: string) {
    const input = id
      ? textEdit.extend({ parentMissionId: uuid }).parse(body)
      : { ...textEdit.parse(body), parentMissionId: null };
    return locked(async ({ tx, ownerId }) => {
      const old = await tx.mission.findFirst({
        where: id ? owned(ownerId, id) : { ownerId, isMain: true },
      });
      if (id && old?.isMain) blocked("Ana misyon alt misyona dönüştürülemez.");
      check(old, input.updatedAt);
      const parentMissionId = input.parentMissionId;
      if (parentMissionId) {
        const tree = await tx.mission.findMany({
          where: { ownerId },
          select: { id: true, parentMissionId: true },
        });
        const parents = new Map(
          tree.map((row) => [row.id, row.parentMissionId]),
        );
        const visited = new Set([id]);
        let key: string | null = parentMissionId;
        while (key) {
          if (visited.has(key))
            throw new Failure(
              400,
              "INVALID",
              "Bir misyon kendisine veya alt misyonuna bağlanamaz.",
            );
          visited.add(key);
          if (!parents.has(key)) missing();
          key = parents.get(key) ?? null;
        }
      }
      const now = clock.now();
      const updatedAt = old ? nextVersion(old.updatedAt, now) : now;
      if (old) {
        const previous = missionView(old);
        if (
          previous.text === input.text &&
          old.parentMissionId === parentMissionId
        )
          return previous;
        if (previous.text !== input.text) {
          await tx.missionVersion.create({
            data: {
              ownerId,
              missionId: old.id,
              savedOn: old.lastUpdated,
              statementEnc: cipher.seal(
                ownerId,
                "MissionVersion.statementEnc",
                previous.text,
              ),
            },
          });
        }
      }
      const data = {
        parentMissionId,
        statementEnc: cipher.seal(ownerId, "Mission.statementEnc", input.text),
        updatedAt,
        lastUpdated: updatedAt,
      };
      return missionView(
        old
          ? await tx.mission.update({ where: owned(ownerId, old.id), data })
          : await tx.mission.create({
              data: { ...data, id, ownerId, isMain: !id, status: "ACTIVE" },
            }),
      );
    });
  }
  return (api) => {
    api.get("/vision-board", async (_req, res) => {
      res.json(
        await res.locals.run(async (scope): Promise<VisionBoard> => ({
          vision: await vision(scope),
          missions: await missions(scope),
          roles: await roles(scope),
          goals: await goals(scope),
          progress: await progressSummary(scope),
        })),
      );
    });
    api.get("/vision", async (_req, res) => {
      res.json(await res.locals.run(vision));
    });
    api.put("/vision", async (req, res) => {
      const input = textEdit.parse(req.body);
      res.json(
        await res.locals.run(
          locked(async (scope) => {
            const { tx, ownerId } = scope;
            const old = await tx.vision.findUnique({ where: { ownerId } });
            check(old, input.updatedAt);
            const now = clock.now();
            const statementEnc = cipher.seal(
              ownerId,
              "Vision.statementEnc",
              input.text,
            );
            if (old)
              await tx.vision.update({
                where: { ownerId },
                data: {
                  statementEnc,
                  updatedAt: nextVersion(old.updatedAt, now),
                },
              });
            else
              await tx.vision.create({
                data: { ownerId, statementEnc, updatedAt: now },
              });
            return vision(scope);
          }),
        ),
      );
    });
    api.put("/values/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt, ...data } = named
        .extend({ visionId: uuid })
        .parse(req.body);
      res.json(
        await res.locals.run(
          locked(async ({ tx, ownerId }) => {
            if (
              !(await tx.vision.findFirst({
                where: owned(ownerId, data.visionId),
              }))
            )
              missing();
            const where = owned(ownerId, id);
            const old = await tx.value.findFirst({ where });
            check(old, updatedAt);
            const now = clock.now();
            return valueView(
              old
                ? await tx.value.update({
                    where,
                    data: {
                      ...data,
                      updatedAt: nextVersion(old.updatedAt, now),
                    },
                  })
                : await tx.value.create({
                    data: { ...where, ...data, updatedAt: now },
                  }),
            );
          }),
        ),
      );
    });
    api.delete("/values/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = remove.parse(req.body);
      await res.locals.run(
        locked(async ({ tx, ownerId }) => {
          const where = owned(ownerId, id);
          check(await tx.value.findFirst({ where }), updatedAt);
          await tx.value.delete({ where });
        }),
      );
      res.sendStatus(204);
    });
    api.post("/missions/draft", (req, res) => {
      const {
        answers: [values, goals, future],
      } = z
        .strictObject({
          answers: z.array(z.string().trim().min(1).max(1500)).length(3),
        })
        .parse(req.body);
      res.json(
        `Bana yön veren değerler: ${values}\nÖncelikli hedeflerim: ${goals}\nUzun vadede yaratmak istediğim etki: ${future}`,
      );
    });
    api.put("/missions/main", async (req, res) => {
      res.json(await res.locals.run(saveMission(req.body)));
    });
    api.get("/missions", async (_req, res) => {
      res.json(await res.locals.run(missions));
    });
    api.get("/missions/:id/history", async (req, res) => {
      const missionId = uuid.parse(req.params.id);
      res.json(
        await res.locals.run(async ({ tx, ownerId }) => {
          if (
            !(await tx.mission.findFirst({ where: owned(ownerId, missionId) }))
          )
            missing();
          const rows = await tx.missionVersion.findMany({
            where: { ownerId, missionId },
            orderBy: { savedOn: "desc" },
          });
          return rows.map((row) => ({
            ...stamp(row),
            savedOn: row.savedOn.toISOString(),
            text: cipher.open(
              ownerId,
              "MissionVersion.statementEnc",
              row.statementEnc,
            ),
          }));
        }),
      );
    });
    api.put("/missions/:id", async (req, res) => {
      res.json(
        await res.locals.run(saveMission(req.body, uuid.parse(req.params.id))),
      );
    });
    api.delete("/missions/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = remove.parse(req.body);
      await res.locals.run(
        locked(async ({ tx, ownerId }) => {
          const where = owned(ownerId, id);
          const row =
            (await tx.mission.findFirst({
              where,
              include: {
                _count: {
                  select: {
                    children: true,
                    goalRows: true,
                    taskRows: true,
                    appointmentRows: true,
                  },
                },
              },
            })) ?? missing();
          check(row, updatedAt);
          if (row.isMain) blocked("Ana misyon silinemez.");
          if (Object.values(row._count).some(Boolean))
            blocked(
              "Önce bağlı alt misyon, hedef, görev ve randevuları taşıyın veya kaldırın.",
            );
          await tx.mission.delete({ where });
        }),
      );
      res.sendStatus(204);
    });
    api.get("/roles", async (_req, res) => {
      res.json(await res.locals.run(roles));
    });
    api.put("/roles/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt, ...data } = named.parse(req.body);
      res.json(
        await res.locals.run(
          locked(async ({ tx, ownerId }) => {
            const where = owned(ownerId, id);
            const old = await tx.role.findFirst({ where });
            check(old, updatedAt);
            const now = clock.now();
            return roleView(
              old
                ? await tx.role.update({
                    where,
                    data: {
                      ...data,
                      updatedAt: nextVersion(old.updatedAt, now),
                    },
                  })
                : await tx.role.create({
                    data: { ...where, ...data, updatedAt: now },
                  }),
            );
          }),
        ),
      );
    });
    api.delete("/roles/:id", async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { updatedAt } = remove.parse(req.body);
      await res.locals.run(
        locked(async ({ tx, ownerId }) => {
          const where = owned(ownerId, id);
          const row =
            (await tx.role.findFirst({
              where,
              include: {
                _count: { select: { goalRows: true, keyTaskRows: true } },
              },
            })) ?? missing();
          check(row, updatedAt);
          if (row._count.goalRows || row._count.keyTaskRows)
            blocked("Bu rol bir hedef veya haftalık planla bağlantılı.");
          await tx.role.delete({ where });
        }),
      );
      res.sendStatus(204);
    });
    api.get("/missions/:id/goals", async (req, res) => {
      const id = uuid.parse(req.params.id);
      res.json(await res.locals.run((scope) => goals(scope, id)));
    });
    api.post("/goals", async (req, res) => {
      const input = goalInput.parse(req.body);
      res.json(
        await res.locals.run(
          locked(async ({ tx, ownerId }) => {
            const { missionId, roleId, parentGoalId } = input;
            if (
              !(await tx.mission.findFirst({
                where: owned(ownerId, missionId),
              }))
            )
              missing();
            if (
              roleId &&
              !(await tx.role.findFirst({ where: owned(ownerId, roleId) }))
            )
              missing();
            if (
              parentGoalId &&
              !(await tx.goal.findFirst({
                where: {
                  ...owned(ownerId, parentGoalId),
                  missionId,
                  archivedOn: null,
                },
              }))
            )
              missing();
            return goalView(
              await tx.goal.create({
                data: {
                  ...input,
                  ownerId,
                  targetDate: toDate(input.targetDate),
                  status: "ACTIVE",
                  updatedAt: clock.now(),
                },
              }),
            );
          }),
        ),
      );
    });
  };
}
