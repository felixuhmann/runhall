import { endpoints, formatMoney, salesReport, todayIn } from "@company/shared";
import type { LostReason } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addForty } from "./forty.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

/** An answer can say a reason in its own words. */
const wordsOf: Record<LostReason, RegExp> = {
  price: /price|expensive/iu,
  timing: /timing/iu,
  competitor: /competitor|someone else/iu,
  no_need: /need/iu,
  no_answer: /answer|reply/iu,
  other: /other/iu,
};

/** Costs money, unless the model is on this computer. Read the answers and what each job looked at. */
it.runIf(TASKS_ADDRESS)(
  "answers ten questions about the sales report with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, ana, workspaceId, ask } = await office();
    const { idOf } = await addForty(owner, workspaceId, { Jay: ana.id, Mira: owner.id });
    const answers = async (question: string, ...expected: Array<RegExp>) => {
      const answer = await ask(question);
      for (const one of expected) {
        expect.soft(answer).toMatch(one);
      }
    };

    // The only one whose numbers move with the calendar. The function itself is counted by hand.
    const { deals } = await owner.ask(endpoints.deals, { workspaceId }, null);
    const quarter = salesReport(
      deals,
      { period: "quarter", owner: [] },
      { me: null, today: todayIn("Europe/Vienna", new Date()) },
    );
    const now = await ask("How much did we win this quarter, and why do we lose?");
    expect.soft(now).toContain(formatMoney(quarter.won.once, "EUR"));
    for (const { reason } of quarter.reasons) {
      expect.soft(now).toMatch(wordsOf[reason]);
    }

    await answers("How much did Ana win in 2026?", /59,750/u);
    await answers("What share of our deals did we win in 2026?", /47 ?%/u, /14/u, /16|30/u);
    await answers("How long did it take us to win a deal in 2026?", /25/u);
    await answers("Where did the deals that we won in 2026 come from?", /referral/iu, /5/u);
    await answers(
      "Which deals did we lose in 2026 because we were too expensive?",
      new RegExp(`Shop Nord|${idOf("Shop Nord")}`, "u"),
      new RegExp(`Brand Sand|${idOf("Brand Sand")}`, "u"),
      new RegExp(`Store Zinc|${idOf("Store Zinc")}`, "u"),
    );
    await answers("How much new money each month did 2026 bring us?", /4,980/u);
    await answers("Was können wir nächsten Monat an neuen Aufträgen erwarten?", /60[.,\s]?000/u);
    await answers(
      "Which open deals should have been decided before this month?",
      new RegExp(`Portal Ember|${idOf("Portal Ember")}`, "u"),
      new RegExp(`App Flint|${idOf("App Flint")}`, "u"),
    );
    await answers(
      "Compare what we won once in the first and in the second half of 2026.",
      /147,500\.50/u,
      /61,750/u,
    );
  },
);
