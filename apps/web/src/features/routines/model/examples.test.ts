import { nextTime, routineChoices, whenInWords } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { examples, missingFor, startOf } from "./examples.ts";

const ZONE = "Europe/Vienna";

it("has only examples that can be saved as they are", () => {
  expect(examples.map((example) => [example.name, whenInWords(startOf(example, ZONE))])).toEqual([
    ["Morning brief", "Weekdays at 07:30"],
    ["Important mail", "Weekdays every hour, 08:00 to 18:00"],
    ["Weekly project update", "Fridays at 16:00"],
    ["Follow up on quiet deals", "Weekdays at 08:30"],
    ["Log email of customers", "Weekdays every hour, 08:00 to 18:00"],
    ["Work to take over", "Weekdays at 17:00"],
  ]);
  for (const example of examples) {
    const { name, instruction } = example;
    const when = [startOf(example, ZONE)];
    const choices = { name, instruction, when, runsLeft: null, computer: null, alsoHear: [] };
    expect(routineChoices.safeParse(choices).success).toBe(true);
    expect(nextTime(when, new Date())).not.toBeNull();
  }
});

it("says which accounts are missing", () => {
  const brief = { needs: ["calendar" as const, "mail" as const] };
  expect(missingFor(brief, [])).toBe("a calendar and a mail account");
  expect(missingFor(brief, [{ name: "send_message", server: "Gmail" }])).toBe("a calendar");
  expect(missingFor(brief, [{ name: "list_calendar_events", server: "Google" }])).toBe(
    "a mail account",
  );
  const both = [
    { name: "search", server: "Company mail" },
    { name: "calendar_list", server: "Tools" },
  ];
  expect(missingFor(brief, both)).toBeNull();
  expect(missingFor({ needs: [] }, [])).toBeNull();
});
