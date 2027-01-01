import type { Routine } from "@company/shared";
import { choicesOf, newValues } from "./form.ts";

/** One as the API tells about it. */
export const routine = (change: Partial<Routine>): Routine => ({
  ...choicesOf({ ...newValues("Europe/Vienna"), name: "Brief", instruction: "Look." }),
  id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e12",
  agent: { id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e13", name: "Cleo", face: "🦊" },
  isShared: true,
  state: "on",
  nextAt: "2027-01-07T08:00:00.000Z",
  pausedBecause: null,
  pausedBy: null,
  answersIn: null,
  trouble: [],
  last: null,
  revision: 1,
  computer: null,
  ranAt: null,
  cameAt: null,
  endsWithNext: false,
  owners: [{ id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e14", name: "Mira Klein" }],
  alsoHear: [],
  runs: [],
  ...change,
});
