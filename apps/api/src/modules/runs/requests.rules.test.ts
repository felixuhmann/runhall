import { MAC } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { canAllowMore, macStatusOf } from "./requests.rules.ts";

it("lets people allow more on an open or expired approval, and on one for its routine", () => {
  const card = { kind: "approval", state: "allowed", allowance: "once" };
  expect(canAllowMore(card)).toBe(false);
  expect(canAllowMore({ ...card, state: "open" })).toBe(true);
  expect(canAllowMore({ ...card, state: "expired" })).toBe(true);
  expect(canAllowMore({ ...card, allowance: "routine" })).toBe(true);
  expect(canAllowMore({ ...card, kind: "question", state: "open" })).toBe(false);
});

it("says how far a call on the computer of the person is", () => {
  const waiting = { tool: MAC, result: null };
  expect(macStatusOf({ tool: "write_page", result: null }, null, true)).toBeNull();
  expect(macStatusOf(waiting, null, false)).toBe("waiting");
  expect(macStatusOf(waiting, null, true)).toBe("running");
  expect(macStatusOf({ tool: MAC, result: "Stopped before this ran." }, null, false)).toBe(
    "not_run",
  );
});
