import type { ComponentType } from "react";
import type { Screen } from "../../../../packages/contracts";
import type { ScreenProps } from "../../../../packages/client-core";
import { SettingsScreen } from "./SettingsScreen";
export const features: Partial<Record<Screen, ComponentType<ScreenProps>>> = {
  settings: SettingsScreen,
};
