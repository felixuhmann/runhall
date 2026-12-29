import { expect, it, vi } from "vite-plus/test";
import { claudeDesk, onPlan } from "../test/desk.ts";

/** An SDK that no longer has the experimental call. */
vi.mock(import("@anthropic-ai/claude-agent-sdk"), async (original) => {
  const sdk = await original();
  return {
    ...sdk,
    query: (asked) =>
      Object.assign(sdk.query(asked), {
        usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: undefined,
      }),
  };
});

it("stays ready when a later SDK cannot be asked for the limits", { timeout: 30_000 }, async () => {
  const { harness } = await claudeDesk([], { settings: onPlan });
  expect(await harness.report()).toMatchObject({ state: "ready", pays: "plan", limits: null });
});
