import { z } from "zod";
import {
  settingFeatures,
  type SettingFeature,
  type Settings,
  type SettingsView,
} from "../../../../../packages/contracts";
import {
  checkWrite,
  Failure,
  missing,
  nextVersion,
  type Scope,
} from "../../core/storage";
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const minutes = z.int().min(0).max(10080);
export const settingsInput = z.strictObject({
  timeZone: z
    .string()
    .min(1)
    .max(80)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }),
  updatedAt: z.iso.datetime({ precision: 3 }),
  morningPlanningTime: time,
  weeklyReviewTime: time,
  weeklyReviewDay: z.int().min(1).max(7),
  taskLeadMinutes: minutes,
  appointmentLeadMinutes: minutes,
  prioritySuggestions: z.boolean(),
  weeklySuggestions: z.boolean(),
  habitReminders: z.boolean(),
});
export function settingsView(
  settings: Settings,
  supported: readonly SettingFeature[],
): SettingsView {
  const view: SettingsView = { ...settings };
  if (supported.length) view.supportedFeatures = supported;
  for (const key of settingFeatures)
    if (!supported.includes(key)) view[key] = false;
  return view;
}
export async function readSettings({ tx, ownerId }: Scope): Promise<Settings> {
  const row = await tx.settings.findUnique({
    where: { ownerId },
    include: { owner: { select: { timeZone: true } } },
  });
  if (!row) return missing();
  const {
    owner,
    ownerId: _,
    createdAt,
    updatedAt,
    morningPlanningTime,
    weeklyReviewTime,
    ...rest
  } = row;
  return {
    ...rest,
    timeZone: owner.timeZone,
    updatedAt: updatedAt.toISOString(),
    morningPlanningTime: morningPlanningTime.toISOString().slice(11, 16),
    weeklyReviewTime: weeklyReviewTime.toISOString().slice(11, 16),
  };
}
export async function saveSettings(
  scope: Scope,
  input: z.infer<typeof settingsInput>,
  now: Date,
  supported: readonly SettingFeature[] = [],
) {
  for (const key of settingFeatures)
    if (input[key] && !supported.includes(key)) {
      throw new Failure(
        400,
        "UNSUPPORTED_FEATURE",
        "Bu özelliği açmak için ilgili hizmet etkin olmalı.",
      );
    }
  const { tx, ownerId } = scope;
  const {
    timeZone,
    updatedAt,
    morningPlanningTime,
    weeklyReviewTime,
    ...rest
  } = input;
  const version = new Date(updatedAt);
  const asTime = (t: string) => new Date("1970-01-01T" + t + ":00Z");
  const result = await tx.settings.updateMany({
    where: { ownerId, updatedAt: version },
    data: {
      ...rest,
      morningPlanningTime: asTime(morningPlanningTime),
      weeklyReviewTime: asTime(weeklyReviewTime),
      updatedAt: nextVersion(version, now),
    },
  });
  await checkWrite(result, () =>
    tx.settings.findUnique({ where: { ownerId } }),
  );
  await tx.user.update({ where: { id: ownerId }, data: { timeZone } });
  return readSettings(scope);
}
