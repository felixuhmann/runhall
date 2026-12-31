import { describe, expect, it } from "vite-plus/test";
import { effectiveRule } from "./tools.rules.ts";

const jay = { userId: "jay", threads: ["copy", "task", "top"], routineId: null };
const everywhere = { userId: null, conversationId: null, routineId: null };
const forPerson = (userId: string) => ({ ...everywhere, userId });
const inThread = (conversationId: string) => ({ ...everywhere, conversationId });
const inRoutine = (routineId: string) => ({ ...everywhere, routineId });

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

  it("covers the work of one routine, and neither another one nor a person", () => {
    const grants = [inRoutine("summary")];
    expect(effectiveRule("ask", grants, { ...jay, routineId: "summary" })).toBe("on");
    expect(effectiveRule("ask", grants, { ...jay, routineId: "invoices" })).toBe("ask");
    expect(effectiveRule("ask", grants, jay)).toBe("ask");
  });

  it("does not let an allowance turn on what is off, or a missing person match everyone", () => {
    expect(effectiveRule("off", [everywhere], jay)).toBe("off");
    const nobody = { userId: null, threads: [], routineId: null };
    expect(effectiveRule("ask", [forPerson("jay")], nobody)).toBe("ask");
  });
});
