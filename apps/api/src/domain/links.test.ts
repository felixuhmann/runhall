import { describe, expect, it } from "vite-plus/test";
import { pagesNamedIn, withoutClosedLinks } from "./links.ts";

const HERE = "aaaaaaaa-0000-4000-8000-000000000001";
const ELSEWHERE = "aaaaaaaa-0000-4000-8000-000000000002";
const OPEN = "bbbbbbbb-0000-4000-8000-000000000001";
const CLOSED = "bbbbbbbb-0000-4000-8000-000000000002";
const BASE = "https://runhall.example.test:8443";

const copied = (text: string, baseUrl = BASE) =>
  withoutClosedLinks(text, { baseUrl, workspaceId: HERE }, (id) => id === OPEN);
const page = (id: string, workspace = HERE) => `/w/${workspace}/brain/${id}`;

describe("a link to a page that the agent cannot open", () => {
  it.each([
    ["words", `See [Pay bands](page:${CLOSED}) first.`],
    ["escaped words", `See [Pay \\] bands](page:${CLOSED}) first.`],
    ["nested words", `See [Pay **bands [2026]**](page:${CLOSED} "Pay") first.`],
    ["an address in brackets", `See [Pay bands](<page:${CLOSED}>) first.`],
    ["an autolink", `See <page:${CLOSED}> first.`],
    ["a bare address", `See page:${CLOSED} first.`],
    ["capitals", `See [Pay bands](PAGE:${CLOSED.toUpperCase()}) first.`],
    ["an image", `See ![Pay bands](page:${CLOSED}) first.`],
    ["a path", `See [Pay bands](${page(CLOSED)}) first.`],
    ["a bare path", `See ${page(CLOSED)} first.`],
    ["an escaped path", `See [Pay bands](/w/${HERE}/br%61in/${CLOSED}) first.`],
    ["a full address", `See [Pay bands](${BASE}${page(CLOSED)}#pay) first.`],
    ["a bare full address", `See ${BASE}${page(CLOSED)}?x=1 first.`],
    [
      "an address without a protocol",
      `See [Pay bands](//runhall.example.test:8443${page(CLOSED)}) first.`,
    ],
    ["another protocol", `See http://runhall.example.test:8443${page(CLOSED)} first.`],
    ["code", `See page:${CLOSED} first.`],
  ])("goes with its words: %s", (_, text) => {
    expect(copied(text)).toEqual({ text: "See (link removed) first.", removed: 1 });
  });

  it("goes with its words from code too", () => {
    const link = `![Pay [2026] bands](page:${CLOSED} "Pay")`;
    for (const [before, after] of [
      ["Run `", "` now."],
      ["```\n", "\n```"],
      ["\t- ", ""],
    ] as const) {
      expect(copied(before + link + after)).toEqual({
        text: `${before}!(link removed)${after}`,
        removed: 1,
      });
    }
  });

  it("goes from a reference and from its definition", () => {
    const text = `Read [Pay bands][pay] and [pay].\n\n[pay]: page:${CLOSED} "Pay bands"\n\nEnd.`;
    const result = copied(text);
    expect(result.removed).toBe(2);
    expect(result.text).toBe("Read (link removed) and (link removed).\n\n\n\nEnd.");
  });

  it("goes wherever it stands, and leaves the rest byte for byte", () => {
    const text = `- Zero\n\t- One\u00A0[A](page:${CLOSED})\r\n> 🙂 [B](page:${OPEN}), [C](page:${CLOSED}).\n\n| a | [D](page:${CLOSED}) |\n| - | - |\n| b | c |\n`;
    expect(copied(text)).toEqual({
      text: text.replaceAll(/\[[ACD]\]\(page:[^)]+\)/gu, "(link removed)"),
      removed: 3,
    });
  });
});

it("removes every other address of this installation", () => {
  for (const address of [
    `/w/${HERE}/agents/${OPEN}/threads/${CLOSED}`,
    `${BASE}/w/${ELSEWHERE}/issues/12`,
    `/join/${HERE}/secret`,
    `/api/workspaces/${HERE}/files/${OPEN}`,
    page(OPEN, ELSEWHERE),
    BASE + page(OPEN, ELSEWHERE),
  ]) {
    expect(copied(`A [Secret](${address}) and ${address}.`)).toEqual({
      text: "A (link removed) and (link removed).",
      removed: 2,
    });
  }
});

it("keeps links to pages that the agent can open, to issues and to the web", () => {
  const text = [
    `[Price list](page:${OPEN})`,
    `<page:${OPEN}>`,
    `[Price list](${page(OPEN)})`,
    BASE + page(OPEN),
    `[Fix the invoice](issue:12), ${BASE}/w/${HERE}/issues/12`,
    "[Docs](https://example.com/w/1/brain/2)",
    "https://runhall.example.test.evil.example/w/x",
    `https://example.com${page(CLOSED)}`,
    "[report](report.csv) and /etc/hosts",
    "me@example.com",
    `The ID ${CLOSED} alone is no link.`,
  ].join("\n\n");
  expect(copied(text)).toEqual({ text, removed: 0 });
});

it("leaves out a text whose links it cannot check in time", () => {
  const deep = "[".repeat(20_000);
  expect(copied(`${deep} [Pay bands](page:${CLOSED})`).text).not.toMatch(/Pay|page:/u);
  expect(copied(deep)).toEqual({ text: deep, removed: 0 });
});

it("finds the pages that a text names", () => {
  expect(pagesNamedIn(`[A](page:${OPEN.toUpperCase()}) ${page(CLOSED)}`)).toEqual([
    OPEN,
    HERE,
    CLOSED,
  ]);
});
