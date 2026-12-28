import type { ComponentType } from "react";
import type { Screen } from "../../../../packages/contracts";
import type { ScreenProps } from "../../../../packages/client-core";
import { SettingsScreen } from "./SettingsScreen";
import { TodayScreen } from "./TodayScreen";
import { HabitsScreen } from "./HabitsScreen";
import { WeekScreen } from "./WeekScreen";
export const features: Partial<Record<Screen, ComponentType<ScreenProps>>> = {
  today: TodayScreen,
  habits: HabitsScreen,
  week: WeekScreen,
  settings: SettingsScreen,
};
