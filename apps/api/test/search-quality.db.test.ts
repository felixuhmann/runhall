import { endpoints } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import { addComment, addIssue, addPage, found, person, untilRead, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import { PAGES } from "./questions.ts";
import { DISTRACTORS } from "./search-pages.ts";
import { NEW_QUERIES, QUERIES } from "./search-queries.ts";

let owner: Person;
let workspaceId = "";
const titlesFor = async (query: string) =>
  (await owner.ask(endpoints.search, { workspaceId }, { query })).pages.map(({ title }) => title);

beforeAll(async () => {
  owner = await person("Mira");
  await work();
  workspaceId = await found(owner);
  const pages = [...PAGES, ...DISTRACTORS];
  for (let at = 0; at < pages.length; at += 20) {
    await Promise.all(
      pages
        .slice(at, at + 20)
        .map(({ title, body }) => addPage(owner, workspaceId, { title, body })),
    );
  }
  // Issues and comments with the same words, which must not change what comes first among the pages.
  for (const [index, { title, body }] of DISTRACTORS.slice(0, 60).entries()) {
    const { number } = await addIssue(owner, workspaceId, { title, body });
    await addComment(owner, { workspaceId, number }, DISTRACTORS[60 + index]?.body ?? "");
  }
  await untilRead();
}, 60_000);

const percent = (part: number, whole: number) => Math.round((100 * part) / whole);

/** In how many percent of these the right page comes first, and among the first five. */
async function measured(kinds: typeof QUERIES) {
  const table: Record<string, { first: number; five: number; missed: string }> = {};
  const places: Array<{ kind: string; query: string; at: number }> = [];
  for (const [kind, queries] of Object.entries(kinds)) {
    for (const [query, ...wanted] of queries) {
      const at = (await titlesFor(query)).findIndex((title) => wanted.includes(title));
      places.push({ kind, query, at });
    }
  }
  for (const kind of ["all", ...Object.keys(kinds)]) {
    const some = places.filter((place) => kind === "all" || place.kind === kind);
    const missed = some.filter(({ at }) => at < 0 || at >= 5);
    table[kind] = {
      first: percent(some.filter(({ at }) => at === 0).length, some.length),
      five: percent(some.length - missed.length, some.length),
      missed: missed.map(({ query }) => query).join(" | "),
    };
  }
  console.table(table);
  return table;
}

it("puts the right page first, or at least among the first five", async () => {
  const known = await measured(QUERIES);
  expect(known["all"]?.first).toBeGreaterThanOrEqual(85);
  expect(known["all"]?.five).toBeGreaterThanOrEqual(95);
  const others = await measured(NEW_QUERIES);
  expect(others["all"]?.first).toBeGreaterThanOrEqual(80);
  expect(others["all"]?.five).toBeGreaterThanOrEqual(85);
  for (const { exact } of [known, others]) {
    expect(exact?.first).toBeGreaterThanOrEqual(90);
    expect(exact?.five).toBe(100);
  }
});

it("finds nothing for what means nothing", async () => {
  for (const query of ["qwxzv", "xkcdqq", "asdfgh jkl", "zzzzzz", "blorf znik", "?!"]) {
    await expect(titlesFor(query)).resolves.toEqual([]);
  }
});
