import { describe, expect, it } from "vite-plus/test";
import { idsIn, withoutClosedLinks } from "./links.ts";

const HERE = "aaaaaaaa-0000-4000-8000-000000000001";
const ELSEWHERE = "aaaaaaaa-0000-4000-8000-000000000002";
const OPEN = "bbbbbbbb-0000-4000-8000-000000000001";
const CLOSED = "bbbbbbbb-0000-4000-8000-000000000002";
const BASE = "https://runhall.example.test:8443";

const copied = (text: string, baseUrl = BASE) =>
  withoutClosedLinks(
    text,
    { baseUrl, workspaceId: HERE },
    (id) => id === OPEN,
    (id) => id === OPEN || id === CLOSED,
  );
const page = (id: string, workspace = HERE) => `/w/${workspace}/brain/${id}`;

describe("a link to a page that the agent cannot open", () => {
  it.each([
    ["words", `See [Pay bands](page:${CLOSED}) first.`],
    ["escaped words", `See [Pay \\] bands](page:${CLOSED}) first.`],
    ["nested words", `See [Pay **bands [2026]**](page:${CLOSED} "Pay") first.`],
    ["an address in brackets", `See [Pay bands](<page:${CLOSED}>) first.`],
    ["an autolink", `See <page:${CLOSED}> first.`],
    ["capitals", `See [Pay bands](PAGE:${CLOSED.toUpperCase()}) first.`],
    ["an image", `See ![Pay bands](page:${CLOSED}) first.`],
    ["a path", `See [Pay bands](${page(CLOSED)}) first.`],
    ["an escaped path", `See [Pay bands](/w/${HERE}/br%61in/${CLOSED}) first.`],
    ["a full address", `See [Pay bands](${BASE}${page(CLOSED)}#pay) first.`],
    ["a bare full address", `See ${BASE}${page(CLOSED)}?x=1 first.`],
    [
      "an address without a protocol",
      `See [Pay bands](//runhall.example.test:8443${page(CLOSED)}) first.`,
    ],
    ["another protocol", `See http://runhall.example.test:8443${page(CLOSED)} first.`],
  ])("goes with its words: %s", (_, text) => {
    expect(copied(text)).toEqual({ text: "See (link removed) first.", removed: 1 });
  });

  it("goes from a reference and from its definition", () => {
    const text = `Read [Pay bands][pay] and [pay].\n\n[pay]: page:${CLOSED} "Pay bands"\n\nEnd.`;
    const result = copied(text);
    expect(result.removed).toBe(2);
    expect(result.text).toBe("Read (link removed) and (link removed).\n\n\n\nEnd.");
  });

  it("goes from a reference when any of its definitions is closed", () => {
    const text = `[Pay bands][a]\n\n> [a]: page:${CLOSED}\n\n[a]: https://example.com`;
    expect(copied(text)).toEqual({
      text: "(link removed)\n\n> \n\n[a]: https://example.com",
      removed: 1,
    });
  });

  it("goes wherever it stands, and leaves the rest byte for byte", () => {
    const text = `- Zero\n\t- One\u00A0[A](page:${CLOSED})\r\n> 🙂 [B](page:${OPEN}), [C](page:${CLOSED}).\n\n| a | [D](page:${CLOSED}) |\n| - | - |\n| b | c |\n`;
    expect(copied(text)).toEqual({
      text: text.replaceAll(/\[[ACD]\]\(page:[^)]+\)/gu, "(link removed)"),
      removed: 3,
    });
  });
});

describe("a closed address or ID that is no link", () => {
  const thread = `/w/${HERE}/agents/${OPEN}/threads/${CLOSED}`;
  it.each([
    ["an address", `page:${CLOSED}`],
    ["emphasis", `_page:${CLOSED}_`],
    ["a path", page(CLOSED)],
    ["a thread without a protocol", `runhall.example.test:8443${thread}`],
    ["an escaped address", `page\\:${CLOSED}`],
    ["an address after a bracket", `[ ${BASE}${page(CLOSED)}`],
    ["an ID", CLOSED.toUpperCase()],
    ["HTML", `<a href="page:${CLOSED}">Pay bands</a>`],
    ["HTML with a path", `<a href="${page(CLOSED)}">Pay bands</a>`],
    ["a link without a protocol", `[Pay bands](runhall.example.test:8443${page(CLOSED)})`],
    ["a link with two slashes", `[Pay bands](/${page(CLOSED)})`],
    ["a link with a protocol and no host", `[Pay bands](http:${page(CLOSED)})`],
    ["a link to another host", `[Pay bands](https://example.com${page(CLOSED)})`],
    ["an ID behind an open address", `${page(OPEN)}?from=${CLOSED}`],
    ["the words of an open link", `[page:${CLOSED}](page:${OPEN})`],
  ])("takes the paragraph around it along: %s", (_, address) => {
    expect(copied(`Before.\n\nPay bands is at ${address}, *see*.\n\nAfter.`)).toEqual({
      text: "Before.\n\n(link removed)\n\nAfter.",
      removed: 1,
    });
  });

  it.each([
    ["a heading", `# Pay bands page:${CLOSED}\n\nAfter.`, "(link removed)\n\nAfter."],
    [
      "a list item",
      `- One\n- Pay bands page:${CLOSED}\n  - Two`,
      "- One\n- (link removed)\n  - Two",
    ],
    [
      "a table row",
      `| a | b |\n| - | - |\n| Pay bands | page:${CLOSED} |\n| c | d |`,
      "| a | b |\n| - | - |\n(link removed)\n| c | d |",
    ],
    ["code", `Run \`[Pay bands]( page:${CLOSED} )\` now.`, "Run (link removed) now."],
    [
      "a block of code",
      `A\n\n\`\`\`md\n[Pay bands][a]\n\n[a]: page:${CLOSED} "Pay bands"\n\`\`\`\n\nB`,
      "A\n\n(link removed)\n\nB",
    ],
    ["HTML", `A\n\n<div>\nPay bands page:${CLOSED}\n</div>\n\nB`, "A\n\n(link removed)\n\nB"],
  ])("takes %s along", (_, text, left) => {
    expect(copied(text)).toEqual({ text: left, removed: 1 });
  });

  it("counts what is gone once for each place", () => {
    const link = `[Pay bands](page:${CLOSED})`;
    const text = `${link}, page:${CLOSED} and ${CLOSED}.\n\n${link} and ${link}.`;
    expect(copied(text)).toEqual({
      text: "(link removed)\n\n(link removed) and (link removed).",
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
    expect(copied(`A [Secret](${address}).\n\nOr ${BASE}/join/${HERE}/x.`)).toEqual({
      text: "A (link removed).\n\nOr (link removed).",
      removed: 2,
    });
    expect(copied(`Secret at ${address}`).text).toMatch(/^(?:Secret at )?\(link removed\)$/u);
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
    `https://example.com${page(OPEN)}`,
    "[report](report.csv) and /etc/hosts",
    "me@example.com",
    `The number ${ELSEWHERE} is no page.`,
    `\`${page(OPEN)}\`, \`page:${OPEN}\` and ${OPEN}`,
  ].join("\n\n");
  expect(copied(text)).toEqual({ text, removed: 0 });
});

it("leaves out a text whose links it cannot check in time", () => {
  const deep = "[".repeat(20_000);
  expect(copied(`${deep} [Pay bands](page:${CLOSED})`).text).not.toMatch(/Pay|page:/u);
  expect(copied(deep)).toEqual({ text: deep, removed: 0 });
});

it("finds the IDs in a text", () => {
  expect(idsIn(`[A](page:${OPEN.toUpperCase()}) ${page(CLOSED)}`)).toEqual([OPEN, HERE, CLOSED]);
});
