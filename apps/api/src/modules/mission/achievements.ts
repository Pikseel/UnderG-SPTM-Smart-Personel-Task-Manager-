import { z } from "zod";
import {
  localDate,
  type ClockGateway,
} from "../../../../../packages/contracts";
import type { Register } from "../../app";
import {
  owned,
  missing,
  conflict,
  nextVersion,
  Failure,
} from "../../core/storage";
import { day, toDate, toDay } from "../planning/days";
import { goalView, locked } from "./index";
import { progressSummary } from "./progress";
const version = z.strictObject({ updatedAt: z.iso.datetime({ precision: 3 }) });
export function achievementRoutes(clock: ClockGateway): Register {
  return (api) => {
    for (const key of ["goals", "missions"] as const) {
      api.get("/" + key + "/:id/progress", async (req, res) => {
        const id = z.uuid().parse(req.params.id).toLowerCase();
        res.json(
          await res.locals.run(async (scope) => {
            const { tx, ownerId } = scope;
            const where = owned(ownerId, id);
            if (
              !(key === "goals"
                ? await tx.goal.count({ where })
                : await tx.mission.count({ where }))
            )
              missing();
            return (await progressSummary(scope))[key][id] ?? 0;
          }),
        );
      });
    }
    api.get("/achievements", async (_req, res) => {
      res.json(
        await res.locals.run(async ({ tx, ownerId }) =>
          (
            await tx.goal.findMany({
              where: {
                ownerId,
                archivedOn: { not: null },
                completedOn: { not: null },
              },
              orderBy: [{ completedOn: "desc" }, { id: "asc" }],
            })
          ).map(goalView),
        ),
      );
    });
    for (const op of ["complete", "reopen", "archive"] as const) {
      api.post("/goals/:id/" + op, async (req, res) => {
        const id = z.uuid().parse(req.params.id);
        const input =
          op === "complete"
            ? version.extend({ date: day }).parse(req.body)
            : op === "archive"
              ? version.extend({ confirmed: z.literal(true) }).parse(req.body)
              : version.parse(req.body);
        const now = clock.now(),
          today = localDate(now, res.locals.session.timeZone);
        res.json(
          await res.locals.run(
            locked(async ({ tx, ownerId }) => {
              const where = owned(ownerId, id);
              const old = (await tx.goal.findFirst({ where })) ?? missing();
              if (
                old.updatedAt.toISOString() !== input.updatedAt ||
                old.archivedOn
              )
                conflict();
              const updatedAt = nextVersion(old.updatedAt, now);
              if (op === "archive") {
                if (old.status !== "COMPLETED" || !old.completedOn)
                  throw new Failure(409, "INCOMPLETE", "Önce hedefi tamamla.");
                return goalView(
                  await tx.goal.update({
                    where,
                    data: { updatedAt, archivedOn: toDate(today) },
                  }),
                );
              }
              if (
                (op === "complete" && old.completedOn) ||
                (op === "reopen" && !old.completedOn)
              )
                return goalView(old);
              const completedOn =
                "date" in input && typeof input.date === "string"
                  ? toDate(input.date)
                  : null;
              if (completedOn && toDay(completedOn) > today)
                throw new Failure(
                  400,
                  "INVALID",
                  "Tamamlanma günü gelecekte olamaz.",
                );
              return goalView(
                await tx.goal.update({
                  where,
                  data: {
                    updatedAt,
                    status: completedOn ? "COMPLETED" : "ACTIVE",
                    completedOn,
                  },
                }),
              );
            }),
          ),
        );
      });
    }
  };
}
