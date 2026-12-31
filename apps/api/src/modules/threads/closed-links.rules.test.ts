import { describe, expect, it } from "vite-plus/test";
import { idsIn, withoutClosedLinks } from "./closed-links.rules.ts";

const HERE = "aaaaaaaa-0000-4000-8000-000000000001";
const ELSEWHERE = "aaaaaaaa-0000-4000-8000-000000000002";
const OPEN = "bbbbbbbb-0000-4000-8000-000000000001";
const CLOSED = "bbbbbbbb-0000-4000-8000-000000000002";
const BASE = "https://runhall.example.test:8443";

const copied = (text: string, baseUrl = BASE) =>
  withoutClosedLinks(text, {
    baseUrl,
    workspaceId: HERE,
    isOpen: (id) => id === OPEN,
    isHere: (id) => id === OPEN || id === CLOSED,
  });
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
    ["no protocol", `See [Pay bands](runhall.example.test:8443${page(CLOSED)}) first.`],
    ["two slashes", `See [Pay bands](/${page(CLOSED)}) first.`],
    ["a protocol without a host", `See [Pay bands](http:${page(CLOSED)}) first.`],
    ["another host", `See [Pay bands](https://example.com${page(CLOSED)}) first.`],
    [
      "an address without a protocol",
      `See [Pay bands](//runhall.example.test:8443${page(CLOSED)}) first.`,
    ],
    ["a routine", `See [Pay run](routine:${CLOSED}) first.`],
    ["an autolink of a routine", `See <routine:${CLOSED}> first.`],
    ["the path of a routine", `See [Pay run](/w/${HERE}/agents/routines/${CLOSED}) first.`],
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

  it.each([
    `https://runhall.example.test:9999${page(CLOSED)}`,
    `runhall.example.test:8443${page(CLOSED)}`,
    `/${page(CLOSED)}`,
    `page:${CLOSED.replace("-", "&#45;")}`,
    `page:${CLOSED.replace("-", "%2D")}`,
  ])("goes from a reference to %s", (address) => {
    expect(copied(`See [Pay bands][a].\n\n[a]: ${address}`)).toEqual({
      text: "See (link removed).\n\n",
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
    ["an ID with an entity", CLOSED.replace("-", "&#45;")],
    ["an ID with an escape", CLOSED.replaceAll("-", String.raw`\-`)],
    ["an ID partly in bold", CLOSED.replace("bbbb-", "**bbbb**-")],
    ["inline code", `\`[Pay bands]( page:${CLOSED} )\``],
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
    [
      "a block of code",
      `A\n\n\`\`\`md\n[Pay bands][a]\n\n[a]: page:${CLOSED} "Pay bands"\n\`\`\`\n\nB`,
      "A\n\n(link removed)\n\nB",
    ],
    [
      "HTML in a list",
      `- One\n  - <b title="${CLOSED}">Pay</b>\n  - Two`,
      "- One\n  - (link removed)\n  - Two",
    ],
    [
      "a block of HTML in a quote",
      `> <div id="${CLOSED}">Pay</div>\n>\n> - Two`,
      "> (link removed)\n>\n> - Two",
    ],
    ["a footnote", `One[^a].\n\n[^a]: Pay bands ${CLOSED}`, "One[^a].\n\n(link removed)"],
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
    `${BASE}/w/${ELSEWHERE}/projects/${OPEN}`,
    `${BASE}/w/${ELSEWHERE}/projects/objectives/${OPEN}`,
    `/w/${HERE}/projects/${OPEN}/${CLOSED}`,
    `/w/${HERE}/projects/${OPEN}/updates/${CLOSED}`,
    `/w/${HERE}/projects/${OPEN}/settings`,
    `/w/${HERE}/projects/other`,
    `${BASE}/w/${ELSEWHERE}/projects`,
    `${BASE}/w/${ELSEWHERE}/projects/objectives`,
    `${BASE}/w/${ELSEWHERE}/sales/companies/${OPEN}`,
    `/w/${HERE}/sales/contacts/${OPEN}/${CLOSED}`,
    `/w/${HERE}/sales/other`,
    `/w/${HERE}/sales/companies/other`,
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

it.each(["/reset-password?token=secret", "/api/auth/verify-email?token=secret", "", "?token=x"])(
  "removes an address of this installation that is no page, also in code: %s",
  (path) => {
    for (const base of [BASE, BASE.replace("https:", ""), BASE.toUpperCase()]) {
      expect(copied(`A\n\n\`\`\`\n[Go](${base}${path})\n\`\`\`\n\nB`).text).toBe(
        "A\n\n(link removed)\n\nB",
      );
      expect(copied(`A \`${base}${path}\` B`).text).toBe("(link removed)");
    }
    expect(copied(`See [Go](${BASE}${path}).`).text).toBe("See (link removed).");
  },
);

it("knows the port of an address without one", () => {
  const base = "https://runhall.example.test";
  expect(copied(`\`${base}:443/reset-password\``, base).removed).toBe(1);
  expect(copied("`runhall.example.test/reset-password`", base).removed).toBe(1);
  expect(copied(`\`${base}:9000/x\` and me@runhall.example.test`, base).removed).toBe(0);
});

it("keeps links to pages that the agent can open, to issues, to projects and to the web", () => {
  const text = [
    `[Price list](page:${OPEN})`,
    `<page:${OPEN}>`,
    `[Price list](${page(OPEN)})`,
    BASE + page(OPEN),
    `[Fix the invoice](issue:12), ${BASE}/w/${HERE}/issues/12`,
    `[Mobile](/w/${HERE}/projects/${ELSEWHERE}), ${BASE}/w/${HERE}/projects/${ELSEWHERE}?view=board`,
    `[Ten teams](/w/${HERE}/projects/objectives/${ELSEWHERE}), ${BASE}/w/${HERE}/projects/objectives/${ELSEWHERE}/updates`,
    `[Issues](/w/${HERE}/projects/${ELSEWHERE}/issues?view=board), ${BASE}/w/${HERE}/projects/${ELSEWHERE}/updates.`,
    `[Projects](/w/${HERE}/projects), ${BASE}/w/${HERE}/projects?view=at-risk`,
    `[Objectives](/w/${HERE}/projects/objectives), ${BASE}/w/${HERE}/projects/objectives.`,
    `[Northstar](/w/${HERE}/sales/companies/${ELSEWHERE}), ${BASE}/w/${HERE}/sales/contacts/${ELSEWHERE}.`,
    `[Contacts](/w/${HERE}/sales/contacts?view=mine), ${BASE}/w/${HERE}/sales/follow-ups, ${BASE}/w/${HERE}/sales`,
    `[Portal](/w/${HERE}/sales/deals/${ELSEWHERE}), ${BASE}/w/${HERE}/sales/deals?view=open, <deal:${ELSEWHERE}>`,
    "[Docs](https://example.com/w/1/brain/2)",
    "https://runhall.example.test.evil.example/w/x",
    `https://example.com${page(OPEN)}`,
    "[report](report.csv) and /etc/hosts",
    "me@example.com",
    `The number ${ELSEWHERE} is no page.`,
    `**${BASE}${page(OPEN)}**, \`${BASE}${page(OPEN)}#pay\``,
    `| ${BASE}${page(OPEN)} | 12 |\n| - | - |\n| ${page(OPEN)} | 3 |`,
    "The host runhall.example.test:8443 is up, says my-runhall.example.test:8443/x",
    `\`${page(OPEN)}\`, \`page:${OPEN}\` and ${OPEN}`,
  ].join("\n\n");
  expect(copied(text)).toEqual({ text, removed: 0 });
});

it("takes out an image whose description holds a closed link", () => {
  const image = "https://example.com/chart.png";
  expect(copied(`A ![Chart from [Pay bands](page:${CLOSED})](${image}) B`)).toEqual({
    text: "A (link removed) B",
    removed: 1,
  });
  const named = `A ![Chart from [Pay bands][a]](${image}) B\n\n[a]: page:${CLOSED}`;
  expect(copied(named)).toEqual({ text: "A (link removed) B\n\n", removed: 1 });
  const range = `![Range (40k, 60k\\] from [Pay bands][a]]`;
  for (const end of [`(${image})`, "[img]", "[]", ""]) {
    const definitions = `\n\n[a]: page:${CLOSED}\n\n[img]: ${image}`;
    expect(copied(range + end + definitions).text).not.toContain("Pay bands");
  }
  const open = `![Chart from [Price list](page:${OPEN})](${image})`;
  expect(copied(open)).toEqual({ text: open, removed: 0 });
  expect(idsIn(open, BASE)).toContain(OPEN);
  const others = `![Chart][img] ![img][]\n\n[img]: ${image}`;
  expect(copied(`[Pay bands][a] ${others}\n\n[a]: page:${CLOSED}`)).toEqual({
    text: `(link removed) ${others}\n\n`,
    removed: 1,
  });
});

it("keeps an open link that touches other words", () => {
  const text = `See <${BASE}${page(OPEN)}>[1](https://example.com), a[b](${page(OPEN)})c <page:${OPEN}>1`;
  expect(copied(text)).toEqual({ text, removed: 0 });
});

it("leaves out a text whose links it cannot check in time", () => {
  const deep = "[".repeat(20_000);
  expect(copied(`${deep} [Pay bands](page:${CLOSED})`).text).not.toMatch(/Pay|page:/u);
  expect(copied(deep)).toEqual({ text: deep, removed: 0 });
});

it.each([
  ".",
  "[",
  "-",
  "a.",
  "//",
  "page:",
  "&amp;",
  `/w/${HERE}`,
  `${page(OPEN)}/`,
  `${BASE}/`,
  `/w/${HERE}/projects/objectives`,
])("takes little time for 100,000 characters of %s", (part) => {
  const long = `${BASE}${page(OPEN)}${part.repeat(100_000 / part.length)}x`;
  const start = process.threadCpuUsage();
  copied(long);
  copied(`\`\`\`\n${long}\n\`\`\``);
  // Microseconds.
  expect(process.threadCpuUsage(start).user).toBeLessThan(1_000_000);
});

it("finds the IDs in a text as they are read", () => {
  const text = `[A](page:${OPEN.toUpperCase()}) ${page(CLOSED).replaceAll("-", "&#45;")}`;
  expect(new Set(idsIn(text, BASE))).toEqual(new Set([OPEN, HERE, CLOSED]));
});
