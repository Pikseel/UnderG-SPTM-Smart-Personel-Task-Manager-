export type Session = {
  id: string;
  name: string;
  timeZone: string;
  expiresAt: string;
};
export type LoginResponse = { session: Session; token?: string };
export const settingFeatures = [
  "prioritySuggestions",
  "weeklySuggestions",
  "habitReminders",
] as const;
export type SettingFeature = (typeof settingFeatures)[number];
export type SettingsView = Settings & {
  supportedFeatures?: readonly SettingFeature[];
};
export type Settings = {
  updatedAt: string;
  timeZone: string;
  morningPlanningTime: string;
  weeklyReviewDay: number;
  weeklyReviewTime: string;
  taskLeadMinutes: number;
  appointmentLeadMinutes: number;
  prioritySuggestions: boolean;
  weeklySuggestions: boolean;
  habitReminders: boolean;
};
export type ApiError = { error: { code: string; message: string } };
export interface ClockGateway {
  now(): Date;
}
export const clock: ClockGateway = { now: () => new Date() };
export function localDate(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  return ["year", "month", "day"]
    .map((k) => parts.find((p) => p.type === k)!.value)
    .join("-");
}
export const screens = {
  today: "Bugün",
  inbox: "Gelen kutusu",
  tasks: "Görevler",
  mission: "Vizyon ve hedefler",
  calendar: "Takvim",
  habits: "Alışkanlıklar",
  week: "Haftalık plan",
  reports: "Raporlar",
  settings: "Ayarlar",
};
export type Screen = keyof typeof screens;
export * from "./services";
export * from "./zone";
