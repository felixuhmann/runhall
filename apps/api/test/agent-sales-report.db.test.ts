import { inScope } from "@company/db";
import {
  api,
  closesInWords,
  daysOfMonth,
  endpoints,
  monthAfter,
  todayIn,
  writeDays,
} from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { COUNTED, YEAR_2026 } from "../../../packages/shared/test/forty-deals.ts";
import { readSalesReportTool } from "../src/modules/deals/report.text.ts";
import { calls, jay, owner, team } from "./cards.ts";
import { addForty } from "./forty.ts";
import { db, read, untilRun } from "./harness.ts";
import type { Person } from "./harness.ts";

const report = (input: object = {}) => ({ name: "read_sales_report", input });
const find = (input: object) => ({ name: "find_deals", input });
const YEAR = { period: YEAR_2026 };

const answered = z.object({
  toolName: z.string(),
  output: z.object({ value: z.unknown() }),
});
/** What the tools gave the model, in the order of the calls. */
function outputsIn(content: unknown): Array<unknown> {
  const { data } = answered.safeParse(content);
  return data
    ? [data.output.value]
    : content !== null && typeof content === "object"
      ? Object.values(content).flatMap(outputsIn)
      : [];
}

/** The forty deals in a workspace of Mira and Jay. */
async function desk() {
  const { workspaceId, ask } = await team();
  const { idOf } = await addForty(owner, workspaceId, { Jay: jay.id, Mira: owner.id });
  const run = async (tools: Array<{ name: string; input: object }>, who: Person = owner) => {
    // Only a private thread works for one person.
    const target = await ask(calls(...tools), undefined, who, who === owner);
    await untilRun(who, target, "complete");
    const events = await inScope(db, { userId: who.id, workspaceId }, (tx) =>
      tx.event.findMany({
        where: { conversationId: target.conversationId },
        orderBy: { position: "asc" },
      }),
    );
    return { target, outputs: events.flatMap(({ content }) => outputsIn(content)) };
  };
  const reports = async (inputs: Array<object>, who?: Person) =>
    (await run(inputs.map(report), who)).outputs.map((it) => readSalesReportTool.output.parse(it));
  return { workspaceId, idOf, run, reports };
}

describe.concurrent("the sales report of an agent", () => {
  it("has every number that was counted by hand", async () => {
    const { reports } = await desk();
    const [all, ofJay] = await reports([YEAR, { ...YEAR, owner: "jay" }]);
    const { everyone, jay: his } = COUNTED;
    const today = todayIn("UTC", new Date());
    const month = (after: number) =>
      closesInWords(writeDays(daysOfMonth(monthAfter(today, after))));
    expect(all).toMatchObject({
      from: "2026-01-01",
      to: "2026-12-31",
      currency: "EUR",
      won: everyone.won,
      wonMonthly: everyone.wonMonthly,
      lost: everyone.lost,
      shareWonPercent: everyone.share,
      daysToWin: everyone.daysToWin,
      openNow: everyone.open,
      sources: everyone.sources.map(([source, won, closed]) => ({ source, won, closed })),
      lostReasons: everyone.reasons.map(([reason, deals]) => ({ reason, deals })),
    });
    expect(all?.months.map(({ deals, once }) => [deals, once])).toEqual(everyone.months);
    expect(all?.months[3]?.month).toBe("April 2026");
    expect(all?.openNow.expected).toEqual(
      ["Before this month", month(0), month(1), "No closing day"].map((name, at) => {
        const [deals, once, monthly] = everyone.expected[at]!;
        return { month: name, deals, once, monthly };
      }),
    );
    // Thirty names would only fill the context.
    expect(all).not.toHaveProperty("names");
    expect(ofJay).toMatchObject({
      won: his.won,
      wonMonthly: his.wonMonthly,
      lost: his.lost,
      shareWonPercent: his.share,
      daysToWin: his.daysToWin,
      openNow: his.open,
      lostReasons: his.reasons.map(([reason, deals]) => ({ reason, deals })),
    });
  });

  it("names a few deals, and finds the others by the same days", async () => {
    const { idOf, run, reports } = await desk();
    const february = "2026-02-01..2026-02-28";
    const [few, none] = await reports([{ period: february }, { period: "2024-01-01..2024-01-31" }]);
    const named = (...names: Array<string>) => names.map((name) => ({ id: idOf(name), name }));
    expect(few?.names?.won).toEqual(expect.arrayContaining(named("Shop Birk", "Care Birk")));
    expect(few?.names?.lost).toEqual(expect.arrayContaining(named("Shop Nord", "App Oslo")));
    expect(none).toMatchObject({
      won: { deals: 0, once: 0 },
      wonMonthly: { deals: 0, monthly: 0 },
      lost: 0,
      shareWonPercent: null,
      daysToWin: null,
      sources: [],
      lostReasons: [],
      openNow: COUNTED.everyone.open,
    });
    expect(none).not.toHaveProperty("names");

    const { outputs } = await run([
      find({ closed: [february] }),
      find({ closed: [YEAR_2026], state: ["won"] }),
      find({ closed: [YEAR_2026], lostReason: ["price"] }),
      find({ closed: [YEAR_2026], owner: ["Jay"], state: ["lost"] }),
      find({ closes: ["earlier"] }),
    ]);
    const totals = outputs.map((it) => z.object({ total: z.number() }).parse(it).total);
    expect(totals).toEqual([4, 14, 3, COUNTED.jay.lost, 2]);
  });

  it("knows whom it works for, and whoever left", async () => {
    const { workspaceId, run, reports } = await desk();
    const [mine, nobody] = await reports(
      [
        { ...YEAR, owner: "me" },
        { ...YEAR, owner: "none" },
      ],
      jay,
    );
    expect(mine).toMatchObject({ won: COUNTED.jay.won, openNow: COUNTED.jay.open });
    expect(nobody).toMatchObject({ won: { deals: 1, once: 9800 }, lost: 2 });

    await owner.ask(api.people.remove, { workspaceId, userId: jay.id }, null);
    const [gone] = await reports([{ ...YEAR, owner: "Jay" }]);
    // What he had open belongs to nobody now, and what he won stays his.
    expect(gone).toMatchObject({
      won: COUNTED.jay.won,
      openNow: { deals: 0, once: 0, monthly: 0 },
    });
    const { outputs } = await run([report({ owner: "Zoe" })]);
    expect(outputs).toEqual(["There is no person called “Zoe”. The people are Mira and Jay."]);
  });

  it("shows the person who asked what it read", async () => {
    const { run } = await desk();
    const { target } = await run([report({ ...YEAR, owner: "Jay" })]);
    const { events } = await read(owner, target);
    const step = events.find((it) => it.kind === "step" && it.lookups.length > 0);
    expect(step).toMatchObject({
      lookups: [{ kind: "report", filter: ["1 Jan 2026 to 31 Dec 2026", "Jay"], isDone: true }],
    });
    const { results } = await owner.ask(
      endpoints.stepResults,
      { ...target, position: String(step?.position) },
      null,
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toContain("6 deals won and 5 deals lost.");
    expect(results[0]).toContain("- Once: €59,750\n- New each month: €780\n");
    expect(results[0]).toContain("- September 2026: €0, 1 deal");
    expect(results[0]).toContain("- Share of deals won: 55 %\n- Days to win: 21");
    expect(results[0]).toContain("- Bad timing: 3\n- No answer: 2");
  });
});
