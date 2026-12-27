import { describe, expect, it } from "vite-plus/test";
import { effectiveRule } from "./tool-rule.ts";

const jay = { userId: "jay", threads: ["copy", "task", "top"] };
const forPerson = (userId: string) => ({ userId, conversationId: null });
const inThread = (conversationId: string) => ({ userId: null, conversationId });
const everywhere = { userId: null, conversationId: null };

describe("the rule of a tool", () => {
  it("asks until someone allows it for themselves, for everyone or for a thread", () => {
    expect(effectiveRule("ask", [], jay)).toBe("ask");
    expect(effectiveRule("ask", [forPerson("jay")], jay)).toBe("on");
    expect(effectiveRule("ask", [forPerson("mira")], jay)).toBe("ask");
    expect(effectiveRule("ask", [everywhere], jay)).toBe("on");
  });

  it("covers the tasks below a thread, however far down, and no other thread", () => {
    for (const thread of jay.threads) {
      expect(effectiveRule("ask", [inThread(thread)], jay)).toBe("on");
    }
    expect(effectiveRule("ask", [inThread("another")], jay)).toBe("ask");
  });

  it("does not let an allowance turn on what is off, or a missing person match everyone", () => {
    expect(effectiveRule("off", [everywhere], jay)).toBe("off");
    expect(effectiveRule("ask", [forPerson("jay")], { userId: null, threads: [] })).toBe("ask");
  });
});
