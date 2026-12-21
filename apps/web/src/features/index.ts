import type { ComponentType } from "react";
import type { Screen } from "../../../../packages/contracts";
import type { ScreenProps } from "../../../../packages/client-core";
export const features: Partial<Record<Screen, ComponentType<ScreenProps>>> = {};
