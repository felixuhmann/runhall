import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Page, PageAccessInput } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import {
  accessOf,
  addPage,
  found,
  join,
  person,
  pickModel,
  trashedDaysAgo,
  unrestricted,
  untilRead,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { organize, threadOf } from "./threads.ts";

let mira: Person;
let jay: Person;

beforeAll(async () => {
  [mira, jay] = await Promise.all([person("Mira"), person("Jay")]);
  await work();
});

async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  return workspaceId;
}
const only = (reader: Person): PageAccessInput => ({
  kind: "selected",
  readerIds: [reader.id],
  roleIds: [],
});
const searchFor = (who: Person, workspaceId: string, query: string) =>
  who.ask(endpoints.search, { workspaceId }, { query });
const pagesFor = async (who: Person, workspaceId: string, query: string) =>
  (await searchFor(who, workspaceId, query)).pages.map(({ title }) => title);
const threadsFor = async (who: Person, workspaceId: string, query: string) =>
  (await searchFor(who, workspaceId, query)).threads.map(({ id }) => id);
const save = (workspaceId: string, page: Page, change: { title?: string; body?: string }) =>
  mira.ask(
    endpoints.savePage,
    { workspaceId, pageId: page.id },
    { title: page.title, body: page.body, baseRevision: page.revision, ...change },
  );

const LEAVE = {
  title: "Time off",
  body: "Everyone has 27 vacation days a year. Ask two weeks before.",
};
/** It has none of the words of the page, so only the meaning finds it. */
const PARAPHRASE = "How many holidays do employees get?";

it("finds a page by what it says once the worker has read it, and by its words at once", async () => {
  const workspaceId = await team();
  const page = await addPage(mira, workspaceId, LEAVE);
  await expect(pagesFor(mira, workspaceId, "vacation")).resolves.toEqual(["Time off"]);
  await untilRead();
  for (const query of [PARAPHRASE, "Wie viele Urlaubstage habe ich?", "vacaton", "vaca"]) {
    await expect(pagesFor(mira, workspaceId, query)).resolves.toEqual(["Time off"]);
  }
  await save(workspaceId, page, { title: "Bakery", body: "It bakes rye bread on Friday." });
  // Nothing of the old text is left, not even before the worker has read the new one.
  for (const query of ["vacation", "vacaton", PARAPHRASE]) {
    await expect(pagesFor(mira, workspaceId, query)).resolves.toEqual([]);
  }
  await expect(pagesFor(mira, workspaceId, "rye")).resolves.toEqual(["Bakery"]);
});

it("follows a new title, Trash, a return and the end of a page at once", async () => {
  const workspaceId = await team();
  const page = await addPage(mira, workspaceId, LEAVE);
  await untilRead();
  const named = await save(workspaceId, page, { title: "Holidays" });
  await expect(pagesFor(mira, workspaceId, "holidays")).resolves.toEqual(["Holidays"]);
  await untilRead();
  const at = { workspaceId, pageId: named.id };
  await mira.ask(endpoints.trashPage, at, null);
  for (const query of ["vacation", "holidays", PARAPHRASE]) {
    await expect(pagesFor(mira, workspaceId, query)).resolves.toEqual([]);
  }
  await mira.ask(endpoints.restorePage, at, null);
  for (const query of ["vacation", "holidays", PARAPHRASE]) {
    await expect(pagesFor(mira, workspaceId, query)).resolves.toEqual(["Holidays"]);
  }
  await mira.ask(endpoints.trashPage, at, null);
  await trashedDaysAgo(page.id, 31);
  await unrestricted((tx) => tx.$executeRaw`SELECT purge_expired_pages(), purge_words()`);
  await expect(
    unrestricted(async (tx) => [
      await tx.passage.count({ where: { pageId: page.id } }),
      await tx.word.count({ where: { workspaceId, word: "holidays" } }),
    ]),
  ).resolves.toEqual([0, 0]);
});

it("shows nothing of a page to those who may not open it, whatever they ask", async () => {
  const workspaceId = await team();
  const page = await addPage(mira, workspaceId, { ...LEAVE, access: only(mira) });
  await untilRead();
  const queries = ["vacation", "vacaton", "vaca", PARAPHRASE, '"vacation days"', "27", "time off"];
  const expectFor = async (who: Person, title: Array<string>) => {
    for (const query of queries) {
      await expect(pagesFor(who, workspaceId, query)).resolves.toEqual(title);
    }
  };
  await expectFor(mira, ["Time off"]);
  await expectFor(jay, []);
  const other = await found(mira);
  await expect(pagesFor(mira, other, "vacation")).resolves.toEqual([]);

  // The access changes with the role of the reader, in the same moment.
  const roleId = randomUUID();
  const role = { name: "People", unrestricted: false };
  await mira.ask(endpoints.saveReadRole, { workspaceId, roleId }, { ...role, memberIds: [jay.id] });
  await mira.ask(
    endpoints.setPageAccess,
    { workspaceId, pageId: page.id },
    {
      access: { kind: "selected", readerIds: [mira.id], roleIds: [roleId] },
      base: await accessOf(mira, workspaceId, page.id),
    },
  );
  await expectFor(jay, ["Time off"]);
  await mira.ask(endpoints.saveReadRole, { workspaceId, roleId }, { ...role, memberIds: [] });
  await expectFor(jay, []);
});

it("puts what stands there as written first", async () => {
  const workspaceId = await team();
  const right = "Plan of the day";
  for (const [query, body, other] of [
    ["112", "In a fire, call 112 and leave the hall.", { title: "1125", body: "Invoice 1125." }],
    ["28 April 2026", "Signed on 28 April 2026.", { title: "April 2026", body: "28 patients." }],
    ["hall 4", "Our stand is in hall 4.", { title: "The hall", body: "The hall has 4 doors." }],
  ] as const) {
    const pages = await Promise.all([
      addPage(mira, workspaceId, { title: right, body }),
      addPage(mira, workspaceId, other),
    ]);
    await untilRead();
    expect(await pagesFor(mira, workspaceId, query)).toHaveProperty("0", right);
    for (const { id: pageId } of pages) {
      await mira.ask(endpoints.trashPage, { workspaceId, pageId }, null);
    }
  }
});

it("finds quoted words only together, in this order and as written", async () => {
  const workspaceId = await team();
  await addPage(mira, workspaceId, { title: "Zoo", body: "walrus penguin" });
  await addPage(mira, workspaceId, { title: "Road", body: "The wet road tests went well." });
  await untilRead();
  for (const query of ['"penguin walrus"', '"wet and tests"', '"wet road test"', '"zoo walrus"']) {
    await expect(pagesFor(mira, workspaceId, query)).resolves.toEqual([]);
  }
  await expect(pagesFor(mira, workspaceId, '"walrus penguin"')).resolves.toEqual(["Zoo"]);
  await expect(pagesFor(mira, workspaceId, '"wet road tests"')).resolves.toEqual(["Road"]);
});

it("forgets a word when only another form of it is left", async () => {
  const workspaceId = await team();
  const page = await addPage(mira, workspaceId, { title: "Bank", body: "One payment" });
  await untilRead();
  await save(workspaceId, page, { body: "Two payments" });
  await untilRead();
  const words = await unrestricted(async (tx) => {
    await tx.$executeRaw`SELECT purge_words()`;
    return tx.word.findMany({ where: { workspaceId, word: { startsWith: "pay" } } });
  });
  expect(words.map(({ word }) => word)).toEqual(["payments"]);
});

/** What someone asked in a thread, and searches that have to find it first. */
const THREADS: Array<[question: string, ...queries: Array<string>]> = [
  [
    "Which supplier delivers the brake pads, and how long do they need?",
    "brake pads supplier",
    "suplier",
    "Wer liefert die Bremsbeläge?",
  ],
  [
    "Write a friendly answer to the customer whose parcel got lost.",
    "lost parcel",
    "the package never arrived",
    "Antwort an Kunden wegen verlorenem Paket",
  ],
  [
    "Plan the trip to the trade fair in Utrecht with hotel and train.",
    "trade fair utr",
    "Utrect",
    "hotel for the exhibition",
  ],
  [
    "Rechne aus, was der Akku im Einkauf kosten darf.",
    "Akku Einkauf",
    "how much may the battery cost",
  ],
  ["Summarise INV-2041 and tell me whether it was paid.", "INV-2041", "was the invoice paid"],
];

it("finds threads by words, typos, beginnings, other languages and what was meant", async () => {
  const workspaceId = await team();
  await pickModel(mira, workspaceId, "steps-0");
  const ids = await Promise.all(
    THREADS.map(async ([question]) => {
      const target = { workspaceId, conversationId: randomUUID() };
      const asked = { agentId: null, shared: false, question, files: [], skills: [] };
      await mira.ask(endpoints.ask, target, asked);
      await untilRun(mira, target, "complete");
      return target.conversationId;
    }),
  );
  await untilRead();
  const missed = [];
  for (const [index, [, ...queries]] of THREADS.entries()) {
    for (const query of queries) {
      const [first] = await threadsFor(mira, workspaceId, query);
      if (first !== ids[index]) {
        missed.push(query);
      }
      // These threads are Only me.
      await expect(threadsFor(jay, workspaceId, query)).resolves.toEqual([]);
    }
  }
  expect(missed).toEqual([]);
  await expect(threadsFor(mira, workspaceId, "qwxzv")).resolves.toEqual([]);

  // A new name counts at once, and what people wrote still does.
  const target = { workspaceId, conversationId: ids[4] ?? "" };
  await organize(mira, target, { action: "rename", title: "Heron", base: null });
  await expect(threadOf(mira, target)).resolves.toMatchObject({ title: "Heron" });
  for (const query of ["heron", "INV-2041"]) {
    const [first] = await threadsFor(mira, workspaceId, query);
    expect(first).toBe(target.conversationId);
  }
});
