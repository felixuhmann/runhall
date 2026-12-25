import { readFileSync, writeFileSync } from "node:fs";
import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { addPage, askNew, connectModels, found, join, person, untilRun, work } from "./harness.ts";
import { PAGES, QUESTIONS } from "./questions.ts";

vi.hoisted(() => {
  process.env.DATABASE_URL = process.env.QUESTIONS_DATABASE_URL;
});

const {
  QUESTIONS_ADDRESS,
  QUESTIONS_MODEL = "",
  QUESTIONS_KEY_FILE,
  QUESTIONS_REPORT,
} = process.env;

/** Costs money, so it needs a real model. A person judges the answers from the report. */
it.runIf(QUESTIONS_ADDRESS)(
  "answers the questions with a real model",
  { timeout: 600_000 },
  async () => {
    const [owner, member] = await Promise.all([person("Owner"), person("Member")]);
    await work();
    const workspaceId = await found(owner);
    await join(owner, workspaceId, member);
    const start = await owner.ask(endpoints.pages, { workspaceId }, null);
    const titles = new Map(start.map(({ id, title }) => [id, title]));
    for (const { title, body, isRestricted } of PAGES) {
      const access = isRestricted
        ? { kind: "selected" as const, readerIds: [], roleIds: [] }
        : { kind: "everyone" as const };
      const { id } = await addPage(owner, workspaceId, { title, body, access });
      titles.set(id, title);
    }
    const connectionId = await connectModels(owner, workspaceId, {
      address: QUESTIONS_ADDRESS ?? "",
      key: QUESTIONS_KEY_FILE ? readFileSync(QUESTIONS_KEY_FILE, "utf8").trim() : null,
      models: [{ name: QUESTIONS_MODEL, contextWindow: null }],
    });
    await owner.ask(
      endpoints.setAskModel,
      { workspaceId },
      { connectionId, model: QUESTIONS_MODEL },
    );

    const results = await Promise.all(
      QUESTIONS.map(async ({ ask, expect: expected, pages }) => {
        const startedAt = Date.now();
        const target = await askNew(member, workspaceId, ask);
        const { events, run } = await untilRun(member, target, "complete", 300_000);
        const steps = events.filter((event) => event.kind === "step");
        const answer = steps.at(-1)?.text ?? "";
        const linked = [...answer.matchAll(/\]\(page:([\da-f-]+)\)/gu)].map(
          ([, id = ""]) => titles.get(id) ?? "a page that does not exist",
        );
        const searches = steps.flatMap(({ lookups }) =>
          lookups.flatMap((lookup) =>
            lookup.kind === "search" ? [`${lookup.query} (${lookup.found})`] : [],
          ),
        );
        return {
          isLinked: pages.every((title) => linked.includes(title)),
          isBroken: linked.includes("a page that does not exist"),
          usd: run.used?.usd ?? 0,
          steps: steps.length,
          words: answer.split(/\s+/u).length,
          text: [
            `## ${ask}`,
            `Expected: ${expected}`,
            `Should link: ${pages.join(", ") || "nothing"}. Links: ${linked.join(", ") || "nothing"}.`,
            `Searches: ${searches.join(", ")}. ${steps.length} steps, ${Math.round((Date.now() - startedAt) / 1000)} s.`,
            answer,
          ].join("\n\n"),
        };
      }),
    );
    const answerable = results.filter((_, index) => QUESTIONS[index]?.pages.length);
    const total = (count: "usd" | "steps" | "words") =>
      results.reduce((sum, result) => sum + result[count], 0);
    const summary = `${answerable.filter(({ isLinked }) => isLinked).length} of ${answerable.length} link every page they should. ${results.filter(({ isBroken }) => isBroken).length} link a page that does not exist. ${total("steps")} steps, ${total("words")} words and $${total("usd").toFixed(3)} in all.`;
    console.info(summary);
    if (QUESTIONS_REPORT) {
      writeFileSync(QUESTIONS_REPORT, [summary, ...results.map(({ text }) => text)].join("\n\n"));
    }
    expect(results.filter(({ isBroken }) => isBroken)).toEqual([]);
  },
);
