import type { Progress } from "../../../../../packages/contracts";
import type { Scope } from "../../core/storage";

// Direct task links are the source of truth, even for manually completed goals.
export async function progressSummary({
  tx,
  ownerId,
}: Scope): Promise<Progress> {
  const rows = await tx.task.groupBy({
    by: ["missionId", "goalId", "status"],
    where: { ownerId },
    _count: true,
  });
  function percentages(key: "missionId" | "goalId") {
    const counts = new Map<string, { all: number; done: number }>();
    for (const row of rows) {
      const id = row[key];
      if (!id) continue;
      const count = counts.get(id) ?? { all: 0, done: 0 };
      count.all += row._count;
      if (row.status === "COMPLETED") count.done += row._count;
      counts.set(id, count);
    }
    return Object.fromEntries(
      Array.from(counts, ([id, c]) => [id, Math.round((c.done * 100) / c.all)]),
    );
  }
  return { missions: percentages("missionId"), goals: percentages("goalId") };
}
