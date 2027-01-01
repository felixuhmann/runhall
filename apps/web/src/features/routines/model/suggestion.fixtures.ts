import type { RoutineSuggestion, SuggestedRoutine } from "@company/shared";

/** One that waits for a person, in a thread that only they see. */
export const suggestion = (
  content: Partial<SuggestedRoutine> = {},
  more: Partial<RoutineSuggestion> = {},
): RoutineSuggestion => ({
  id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e21",
  state: "open",
  settledBy: null,
  agent: { id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e22", name: "Cleo", face: "🦊" },
  conversationId: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e23",
  content: {
    name: "Deals of the week",
    instruction: "List the deals that moved.",
    when: [
      {
        on: "time",
        days: { week: ["friday"] },
        times: { at: ["16:00"] },
        timeZone: "Europe/Vienna",
      },
    ],
    runsLeft: null,
    computer: null,
    alsoHear: [],
    isShared: false,
    answersHere: false,
    ...content,
  },
  alsoHear: [],
  ...more,
});
