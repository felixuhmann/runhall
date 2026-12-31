import type { Desktop } from "@company/shared";

export type Awake = Extract<Desktop, { state: "awake" }>;
