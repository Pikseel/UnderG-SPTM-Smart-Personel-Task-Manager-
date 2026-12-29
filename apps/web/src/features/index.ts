import type { ComponentType } from "react";
import type { Screen } from "../../../../packages/contracts";
import type { ScreenProps } from "../../../../packages/client-core";
import { SettingsScreen } from "./SettingsScreen";
import { TodayScreen } from "./TodayScreen";
import { TasksScreen } from "./TasksScreen";
import { HabitsScreen } from "./HabitsScreen";
import { WeekScreen } from "./WeekScreen";
import { CalendarScreen } from "./CalendarScreen";
import { ReportsScreen } from "./ReportsScreen";
export const features: Partial<Record<Screen, ComponentType<ScreenProps>>> = {
  today: TodayScreen,
  tasks: TasksScreen,
  habits: HabitsScreen,
  week: WeekScreen,
  calendar: CalendarScreen,
  reports: ReportsScreen,
  settings: SettingsScreen,
};
