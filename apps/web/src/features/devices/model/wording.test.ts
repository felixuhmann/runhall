import { expect, it } from "vite-plus/test";
import { harnessText } from "@/lib/messages";

it("says what Codex on a computer needs", () => {
  expect(
    harnessText({ harness: "codex", state: "outdated", version: "0.170.0", needs: "0.180.0" }),
  ).toBe("Codex · version 0.170.0 is too old. Run codex update there. It needs 0.180.0.");
  const ready = {
    harness: "codex",
    state: "ready",
    pays: "plan",
    plan: null,
    limits: null,
  } as const;
  expect(harnessText({ ...ready, models: [] })).toBe(
    "Codex · OpenAI did not say which models your plan has. It may be busy, or not take your plan here. Runhall asks again within 10 minutes.",
  );
});
