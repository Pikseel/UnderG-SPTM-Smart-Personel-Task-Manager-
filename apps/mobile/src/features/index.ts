import type { ComponentType } from "react";
import type { Screen } from "../../../../packages/contracts";
import type { ScreenProps } from "../../../../packages/client-core";
import { SettingsScreen } from "./SettingsScreen";
import { InboxScreen, TasksScreen } from "./InboxScreen";
import { MissionScreen } from "./MissionScreen";
import { TodayScreen } from "./TodayScreen";
import { HabitsScreen } from "./HabitsScreen";
import { WeekScreen } from "./WeekScreen";
import { CalendarScreen } from "./CalendarScreen";
import { ReportsScreen } from "./ReportsScreen";
export const features: Partial<Record<Screen, ComponentType<ScreenProps>>> = {
  today: TodayScreen,
  habits: HabitsScreen,
  week: WeekScreen,
  calendar: CalendarScreen,
  reports: ReportsScreen,
  settings: SettingsScreen,
  mission: MissionScreen,
  tasks: TasksScreen,
  inbox: InboxScreen,
};
