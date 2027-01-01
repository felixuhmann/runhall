// Fills a workspace, opens every address and keeps what the server answered. draw.spec.ts then draws
// from these answers alone, so two commits are compared with the same data at the same time of day.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { z } from "zod";
import { api, FILE_NAME_HEADER } from "../../packages/shared/src/index.ts";
import { databaseUrl, runSql } from "../../scripts/fresh-database.mts";
import {
  MODELS,
  addCompany,
  addContact,
  addDeal,
  addIssue,
  addObjective,
  addPage,
  addProject,
  callApi,
  holdAnswer,
  pickModel,
  test,
  workspaceIn,
} from "../person.ts";
import { ANSWERS, harOf } from "./folder.ts";

/** Long enough to be cut off or to wrap in every narrow place. */
const LONG = "Northstar launch plan of the spring with everyone who works on it";
const DAY = "2031-03-05";
const TEXT = `# Prices

Nine euros, **without** tax. See [the offer](https://example.com/offer) and \`price.csv\`.

- First, look at the list
  - Then at the details
- Then decide

1. Ask
2. Write

> Nobody pays more.

| Plan | Price |
| - | - |
| Small | 9 € |
| ${LONG} | 90 € |

- [ ] Check the numbers
- [x] Ask Ana

\`\`\`ts
const price = 9;
\`\`\`
`;
const fillPath = (path: string, params: Record<string, string>) =>
  path.replaceAll(/:(\w+)/gu, (_, name: string) => params[name] ?? "");
const calls = (...tools: Array<{ name: string; input: object }>) =>
  "Calls: " + JSON.stringify(tools);

const below = (base: string, ...tails: Array<string>) => tails.map((tail) => base + tail);

/**
 * Everything that a screen can show, made with the API. Returns the addresses of all screens, those
 * of threads for a message that does not arrive, and what ends the work that is still under way.
 */
async function fill(mira: Page, ana: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  const at = { workspaceId };
  const { user: me } = await callApi(mira, api.accounts.me, {}, null);
  const { user: teammate } = await callApi(ana, api.accounts.me, {}, null);
  const label = { id: randomUUID(), name: "Urgent" };
  await callApi(mira, api.labels.create, at, label);
  await callApi(
    mira,
    api.people.saveReadRole,
    { ...at, roleId: randomUUID() },
    {
      name: "Finance",
      unrestricted: false,
      memberIds: [me.id],
    },
  );
  await callApi(mira, api.people.invite, at, { email: "lee@forma.example", role: "admin" });

  await mira.goto(workspace + "/brain");
  await expect(mira.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const home = new URL(mira.url()).pathname;
  const page = await addPage(mira, "Prices", TEXT);
  const pageId = page.split("/").at(-1) ?? "";
  await addPage(mira, LONG, LONG, "Prices");

  const project = await addProject(mira, workspace, {
    name: "Mobile launch",
    summary: LONG,
    leadId: me.id,
    status: "in_progress",
    startOn: "2026-01-05",
    targetOn: DAY,
  });
  await addProject(mira, workspace, { name: LONG });
  const onProject = { ...at, projectId: project.id };
  await callApi(mira, api.projects.change, onProject, {
    property: "milestone",
    id: randomUUID(),
    from: null,
    to: { name: "Beta", dueOn: DAY },
  });
  await callApi(mira, api.projects.change, onProject, {
    property: "link",
    to: { kind: "web", url: "https://example.com/plan", title: "Plan" },
  });
  const update = { id: randomUUID(), health: "at_risk" as const, body: "The **test** is late." };
  await callApi(mira, api.projects.postUpdate, onProject, update);
  const objective = await addObjective(mira, workspace, [project.id], {
    summary: LONG,
    targetOn: DAY,
  });
  await callApi(
    mira,
    api.objectives.postUpdate,
    { ...at, objectiveId: objective.id },
    { ...update, id: randomUUID(), health: "on_track" },
  );
  const oldProject = await addProject(mira, workspace, { name: "Old project" });
  await callApi(mira, api.projects.trash, { ...at, projectId: oldProject.id }, null);

  const company = await addCompany(mira, workspace, {
    name: "Northstar",
    website: "https://northstar.example",
    about: LONG,
    ownerId: me.id,
    labelIds: [label.id],
  });
  await addCompany(mira, workspace, { name: LONG, relationship: "partner" });
  const contact = await addContact(mira, workspace, {
    name: "Ren Ito",
    emails: ["ren@northstar.example"],
    role: "Head of buying",
    phone: "+49 40 123456",
    company: { kind: "known", id: company.id },
  });
  await addContact(mira, workspace, { name: LONG, doNotContact: true });
  const gone = await addContact(mira, workspace, { name: "Kim Berg" });
  await callApi(mira, api.contacts.trash, { ...at, contactId: gone.id }, null);
  await callApi(mira, api.salesFields.changeSettings, at, {
    change: "addField",
    id: randomUUID(),
    kind: "deal",
    name: "Kind of work",
    type: "text",
    choices: [],
  });
  const deal = await addDeal(mira, workspace, {
    name: "Customer portal",
    description: TEXT,
    companyId: company.id,
    ownerId: me.id,
    once: 1_200_000,
    monthly: 9900,
    closesOn: DAY,
    source: "referral",
    contactIds: [contact.id],
    labelIds: [label.id],
  });
  await addDeal(mira, workspace, { name: LONG, companyId: company.id, once: 99_999_999_999 });
  const won = await addDeal(mira, workspace, { name: "Hosting", companyId: company.id });
  await callApi(
    mira,
    api.deals.close,
    { ...at, dealId: won.id },
    {
      to: "won",
      id: randomUUID(),
      on: "2026-01-05",
      once: null,
      monthly: 9900,
      startsOn: "2026-01-05",
      endsOn: "2027-01-31",
      project: { kind: "none" },
      followUps: [],
      customerFrom: "prospect",
      saw: { once: null, monthly: null, startsOn: null, endsOn: null, projectId: null },
    },
  );
  const lost = await addDeal(mira, workspace, { name: "Shop", companyId: company.id });
  await callApi(
    mira,
    api.deals.close,
    { ...at, dealId: lost.id },
    {
      to: "lost",
      id: randomUUID(),
      on: "2026-01-05",
      reason: "price",
      note: "Too much",
      followUps: [],
    },
  );
  for (const about of [
    { kind: "deal" as const, id: deal.id },
    { kind: "company" as const, id: company.id },
  ]) {
    await callApi(mira, api.salesActivity.log, at, {
      kind: "call",
      id: randomUUID(),
      about,
      body: "They want it by May.",
      day: "2026-01-05",
      contactIds: [contact.id],
    });
    await callApi(ana, api.salesActivity.log, at, {
      kind: "comment",
      id: randomUUID(),
      about,
      parentId: null,
      body: `Can you look, <person:${me.id}>?`,
    });
  }
  const importId = randomUUID();
  const fileId = randomUUID();
  const file = await mira.request.put(fillPath(api.files.upload.path, { ...at, fileId }), {
    headers: { origin: new URL(mira.url()).origin, [FILE_NAME_HEADER]: "Trade%20fair.csv" },
    data: "Name,Email\nMax Mohr,max@mohr.example\nIda Lund,ida@lund.example\n,",
  });
  expect(file.status()).toBe(200);
  await callApi(mira, api.salesImports.start, at, {
    id: importId,
    kind: "contact",
    fileId,
    columns: ["name", "email"],
    stages: {},
  });

  const issue = await addIssue(mira, workspace, {
    title: "Fix the invoice",
    body: TEXT,
    status: "in_progress",
    priority: "urgent",
    assigneeId: me.id,
    dueOn: DAY,
    labelIds: [label.id],
  });
  await addIssue(mira, workspace, { title: LONG, parent: 1, assigneeId: teammate.id });
  await addIssue(mira, workspace, { title: "Call back", dealId: deal.id, dueOn: "2026-01-05" });
  for (const status of ["backlog", "in_review", "done", "canceled"] as const) {
    await addIssue(mira, workspace, { title: "Work that is " + status, status });
  }
  await addIssue(mira, workspace, { title: "Old issue" });
  await callApi(mira, api.issues.trash, { ...at, number: "8" }, null);
  const question = { id: randomUUID(), parentId: null, body: `What now, <person:${me.id}>?` };
  await callApi(ana, api.issues.comment, { ...at, number: "1" }, question);
  await callApi(
    ana,
    api.issues.comment,
    { ...at, number: "1" },
    {
      id: randomUUID(),
      parentId: question.id,
      body: "It is **late**.",
    },
  );

  const skillId = randomUUID();
  await callApi(
    mira,
    api.skills.create,
    { ...at, skillId },
    {
      name: "write-an-offer",
      description: LONG,
      body: TEXT,
      audience: { kind: "team" },
      files: [{ path: "prices.md", content: "Nine euros.", isExecutable: false }],
    },
  );
  const model = await pickModel(mira, workspace, "teammate");
  const agentId = randomUUID();
  await callApi(
    mira,
    api.agents.create,
    { ...at, agentId },
    {
      name: "Research",
      face: "📊",
      instructions: "Prepare a report.",
      model,
      skillIds: [skillId],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  await callApi(
    mira,
    api.agentTools.set,
    { ...at, agentId, tool: "create_label" },
    { rule: "ask", base: "on" },
  );
  const ask = async (text: string, status: string) => {
    const target = { ...at, conversationId: randomUUID() };
    const input = { agentId, shared: true, question: text, files: [], skills: [] };
    await callApi(mira, api.conversations.ask, target, input);
    await expect
      .poll(async () => (await callApi(mira, api.conversations.read, target, null)).run.status, {
        timeout: 60_000,
      })
      .toBe(status);
    return target.conversationId;
  };
  const thread = await ask(
    calls(
      { name: "search_pages", input: { query: "prices" } },
      { name: "read_page", input: { pageId } },
      { name: "change_issue", input: { issue: "2", priority: "high" } },
      { name: "write_page", input: { title: "Report", body: "Nine.", readers: "everyone" } },
      { name: "flag_result", input: { line: "The report is ready." } },
    ),
    "complete",
  );
  const handedOver = await ask(
    calls({
      name: "delegate",
      input: { tasks: [{ title: "Check the figures", task: "Wait 1. Check May." }] },
    }),
    "complete",
  );
  await expect
    .poll(
      async () => {
        const target = { ...at, conversationId: handedOver };
        const { run, tasks } = await callApi(mira, api.conversations.read, target, null);
        return run.status === "complete" && tasks.every(({ open }) => !open);
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  const waiting = await ask(
    calls(
      { name: "create_label", input: { name: "Late" } },
      {
        name: "ask_person",
        input: { questions: [{ question: "Which month?", choices: ["May", "June"] }] },
      },
    ),
    "complete",
  );
  const { requests } = await callApi(
    mira,
    api.conversations.read,
    { ...at, conversationId: waiting },
    null,
  );
  // A run that Runhall missed is news of its routine. Its day is ten away, so that no other is due.
  const when = [
    {
      on: "time",
      days: { month: [((new Date().getUTCDate() + 9) % 28) + 1] },
      times: { at: ["09:00"] },
      timeZone: "UTC",
    },
  ];
  const routine = { name: "Weekly summary", instruction: LONG, when };
  await ask(calls({ name: "save_routine", input: routine }), "complete");
  const [saved] = await callApi(mira, api.routines.listOfAgent, { ...at, agentId }, null);
  await runSql(databaseUrl("runhall_test_e2e"), {
    text: `UPDATE routine SET next_at = now() - interval '13 hours' WHERE workspace_id = $1`,
    values: [workspaceId],
  });
  // A worker looks at the clock every ten seconds.
  await expect
    .poll(async () => (await callApi(mira, api.inbox.list, at, null)).routines.length, {
      timeout: 60_000,
    })
    .toBe(1);
  // One that answers in the thread where someone asked for it, came back there and will again.
  const back = { name: "Look again", instruction: TEXT, when, runs: 3, answersIn: "this_thread" };
  const cameBack = await ask(calls({ name: "save_routine", input: back }), "complete");
  const routines = await callApi(mira, api.routines.listOfAgent, { ...at, agentId }, null);
  const returning = routines.find(({ name }) => name === back.name)?.id ?? "";
  const ofReturning = { ...at, routineId: returning };
  await callApi(mira, api.routines.start, ofReturning, { runId: randomUUID() });
  await expect
    .poll(async () => (await callApi(mira, api.routines.read, ofReturning, null)).runs[0]?.state, {
      timeout: 60_000,
    })
    .toBe("done");
  const { id: deviceRequest } = await callApi(
    mira,
    api.devices.request,
    {},
    {
      name: "MacBook of Mira",
      platform: "macos",
      keyHash: "0".repeat(64),
      folder: "~/.runhall/devices",
    },
  );

  // An answer that is still on its way, on a model that stops in the middle of it.
  const slow = { ...at, connectionId: randomUUID() };
  const connection = { name: "Slow", address: MODELS + "/v1", key: null };
  await callApi(mira, api.models.saveConnection, slow, connection);
  await callApi(mira, api.models.add, slow, { name: "slow-researcher" });
  const held = await holdAnswer("What is slow?", { until: "Thought 3." });
  const answering = { ...at, conversationId: randomUUID() };
  await callApi(mira, api.conversations.ask, answering, {
    agentId,
    shared: true,
    question: "What is slow?",
    files: [],
    skills: [],
    model: { connectionId: slow.connectionId, model: "slow-researcher" },
  });
  await expect
    .poll(
      async () => JSON.stringify(await callApi(mira, api.conversations.read, answering, null)),
      { timeout: 60_000 },
    )
    .toContain("Thought 3.");

  const agent = `${workspace}/agents/${agentId}`;
  const paths = [
    "/workspaces",
    "/workspaces/new",
    "/connect/" + deviceRequest,
    "/nowhere",
    ...below(workspace, "/welcome", "/nowhere", "/inbox", `/inbox/news/${thread}`),
    ...requests.map(({ id }) => `${workspace}/inbox/requests/${id}`),
    ...below(
      workspace + "/inbox",
      "/routines/" + saved?.id,
      "/issues/1",
      "/companies/" + company.id,
      "/deals/" + deal.id,
    ),
    issue,
    ...below(
      workspace + "/issues",
      "",
      "?view=all",
      "?view=all&layout=board",
      "?view=backlog",
      "?view=mine",
      "?view=trash",
      "/2",
      "/999",
    ),
    ...below(
      workspace + "/projects",
      "",
      "?view=trash",
      "/objectives",
      `/objectives/${objective.id}`,
      `/objectives/${objective.id}/updates`,
      `/${project.id}`,
      `/${project.id}/issues`,
      `/${project.id}/updates`,
    ),
    ...below(
      `${workspace}/sales/companies`,
      "",
      "/import",
      ...below("/" + company.id, "", "/deals", "/projects", "/issues", "/contacts"),
    ),
    ...below(`${workspace}/sales/contacts`, "", "/import", "/" + contact.id),
    ...below(
      `${workspace}/sales/deals`,
      "",
      "?layout=table",
      "/import",
      "/" + deal.id,
      "/" + won.id,
      "/" + lost.id,
    ),
    ...below(
      workspace + "/sales",
      "/follow-ups",
      "/follow-ups?view=all&group=due",
      "/renewals",
      "/reports",
      "/trash",
      "/imports/" + importId,
    ),
    ...below(
      workspace + "/settings",
      "",
      "/members",
      "/roles",
      "/models",
      "/spending",
      "/sales",
      "/usage",
      "/devices",
      "/installation",
    ),
    home,
    ...below(page, "", "/history", "/history/1"),
    workspace + "/brain/trash",
    ...below(
      agent,
      "",
      "?routine=" + saved?.id,
      "?routine=" + returning,
      "/note",
      ...below("/settings", "", "/roles", "/tools", "/versions", "/computer"),
      ...[thread, handedOver, waiting, cameBack, answering.conversationId].map(
        (id) => "/threads/" + id,
      ),
    ),
    ...below(workspace + "/agents", "", "/threads/" + thread),
    ...below(
      workspace + "/connections",
      "/mcp-servers",
      "/plugins",
      "/plugins/new",
      ...below("/skills", "", "/new", "/new/write", "/new/upload"),
      ...below("/skills/" + skillId, "", "/agents", "/versions"),
    ),
  ];
  return { paths, unsent: [`${agent}/threads/${thread}`], held };
}

/** What someone without an account sees. */
const outside = (workspace: string) => [
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password?token=none",
  "/reset-password",
  "/verify-email?token=none",
  `/join/${workspaceIn(workspace)}/none`,
];

const har = z.looseObject({
  log: z.looseObject({
    entries: z.array(z.looseObject({ response: z.looseObject({ status: z.number() }) })),
  }),
});
/** A request that the screen cancelled is saved without an answer, and the drawing would wait for it. */
function dropUnanswered(file: string) {
  const saved = har.parse(JSON.parse(readFileSync(file, "utf8")));
  saved.log.entries = saved.log.entries.filter(({ response }) => response.status > 0);
  writeFileSync(file, JSON.stringify(saved));
}

/** Opens each address once and saves every answer, so that a second visit needs no server. */
async function visit(
  browser: Browser,
  who: string,
  paths: Array<string>,
  session?: Awaited<ReturnType<BrowserContext["storageState"]>>,
) {
  const context = await browser.newContext({ ...(session && { storageState: session }) });
  await context.routeFromHAR(harOf(who), {
    url: "**/api/**",
    update: true,
    updateContent: "embed",
  });
  // A stream has no end to wait for. Without its answer the screen shows what it has loaded.
  await context.route("**/api/**/stream", () => undefined);
  const page = await context.newPage();
  for (const path of paths) {
    await page.goto(path);
    // oxlint-disable-next-line playwright/no-networkidle -- every answer has to be in the recording
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
  }
  await context.close();
  dropUnanswered(harOf(who));
}

test("keeps the answers for every screen", async ({ browser, team: { mira, ana, workspace } }) => {
  test.setTimeout(600_000);
  const { paths, unsent, held } = await fill(mira, ana, workspace);
  mkdirSync(ANSWERS, { recursive: true });
  await visit(browser, "member", paths, await mira.context().storageState());
  await held.release();
  await visit(browser, "guest", outside(workspace));
  const recorded = {
    at: new Date().toISOString(),
    visits: [
      { who: "member", paths, unsent },
      { who: "guest", paths: outside(workspace), unsent: [] },
    ],
  };
  expect(paths.length).toBeGreaterThan(80);
  writeFileSync(ANSWERS + "/recorded.json", JSON.stringify(recorded, null, 2));
});
