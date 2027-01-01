import { describe, expect, it } from "vite-plus/test";
import { outcomeOf, progressOf } from "./outcome.ts";
import { card, decided, top } from "./requests.fixtures.ts";

describe("a decided card", () => {
  it("says that an allowed call waits for the device, for pages and for the Mac alike", () => {
    const allowed = decided({ state: "allowed", allowance: "once" });
    const onMac = { ...allowed, mac: "waiting" as const };
    const waits = { text: "It happens when Studio is back.", isBusy: false };
    expect(progressOf(allowed, "Studio")).toEqual(waits);
    expect(progressOf(onMac, "Studio")).toEqual(waits);
    expect(progressOf(allowed, null)).toEqual({ text: "Doing it now", isBusy: true });
    expect(progressOf(onMac, null)).toEqual({
      text: "Waits until Research does it",
      isBusy: false,
    });
    expect(progressOf({ ...allowed, result: "Saved.", isDone: true }, "Studio")).toBeNull();
    expect(progressOf(card(), "Studio")).toBeNull();
  });

  it("says who decided what", () => {
    expect(outcomeOf(card())).toBeNull();
    expect(outcomeOf(decided({ state: "allowed", allowance: "once" }))).toBe(
      "Allowed once by Mira",
    );
    expect(outcomeOf(decided({ state: "allowed", allowance: "thread" }))).toBe(
      "Allowed by Mira for one thread and its tasks",
    );
    expect(outcomeOf(decided({ state: "declined" }))).toBe("Not allowed by Mira");
    expect(outcomeOf(card({ state: "closed" }))).toBe("Closed without a decision");
    expect(outcomeOf(card({ state: "expired" }))).toBe("Expired");
    const routine = { id: top, name: "Weekly" };
    expect(outcomeOf(decided({ state: "allowed", allowance: "routine", routine }))).toBe(
      "Allowed by Mira in the routine “Weekly”",
    );
  });
});
