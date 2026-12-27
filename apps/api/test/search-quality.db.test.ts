import { endpoints } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import { addPage, found, person, untilRead, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import { PAGES } from "./questions.ts";
import { DISTRACTORS } from "./search-pages.ts";
import { QUERIES } from "./search-queries.ts";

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
  await untilRead();
}, 60_000);

const percent = (part: number, whole: number) => Math.round((100 * part) / whole);

it("puts the right page among the first five", async () => {
  const table: Record<string, { first: number; five: number; missed: string }> = {};
  let five = 0;
  let all = 0;
  for (const [kind, queries] of Object.entries(QUERIES)) {
    const places = [];
    for (const [query, ...wanted] of queries) {
      const titles = await titlesFor(query);
      places.push({ query, at: titles.findIndex((title) => wanted.includes(title)) });
    }
    const missed = places.filter(({ at }) => at < 0 || at >= 5);
    table[kind] = {
      first: percent(places.filter(({ at }) => at === 0).length, places.length),
      five: percent(places.length - missed.length, places.length),
      missed: missed.map(({ query }) => query).join(" | "),
    };
    five += places.length - missed.length;
    all += places.length;
  }
  console.table(table);
  expect(table["exact"]?.five).toBe(100);
  expect(percent(five, all)).toBeGreaterThanOrEqual(95);
});

it("finds nothing for what means nothing", async () => {
  for (const query of ["qwxzv", "xkcdqq", "asdfgh jkl", "zzzzzz", "blorf znik", "?!"]) {
    await expect(titlesFor(query)).resolves.toEqual([]);
  }
});
