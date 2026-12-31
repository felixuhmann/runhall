import { expect, it } from "vite-plus/test";
import { audienceSearch } from "./address.ts";

it("leaves out the agent that nobody has chosen yet", () => {
  expect(audienceSearch({ kind: "agent", agentId: null })).toBe("?for=");
});
