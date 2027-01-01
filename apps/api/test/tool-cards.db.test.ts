import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { allow, calls, jay, owner, team } from "./cards.ts";
import { addIssue, addPage, requestsAbout, stored, unrestricted, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";
import { renaming } from "./names.ts";
import tools from "./pins/tools.json" with { type: "json" };
import {
  ask as askAgent,
  askToComeBack,
  FRIDAY,
  office as routineOffice,
  PLAIN,
  save,
  tell,
} from "./routines.ts";

/** Tools that only read. A call of them has no card and leaves nothing behind. */
const READS = new Set([
  "search_pages",
  "read_page",
  "read_step",
  "find_issues",
  "read_issue",
  "find_projects",
  "read_project",
  "find_customers",
  "read_customer",
  "find_deals",
  "read_deal",
  "read_sales_report",
  "list_agents",
  "find_threads",
  "read_thread",
  "find_routines",
  "read_routine",
  "load_skill",
  "find_skills",
]);
/** Tools with tests of their own, because they need a computer, a routine or an answer of a person. */
const ELSEWHERE = new Set([
  "run_command",
  "check_command",
  "stop_command",
  "attach_file",
  "ask_to_take_over",
  "browser_open",
  "browser_read",
  "browser_act",
  "browser_look",
  "screen_look",
  "screen_act",
  "flag_result",
  "ask_person",
]);
/** What an agent asks about unless someone sets it otherwise. The others are set to ask here. */
const ASKS = new Set(tools.flatMap(({ name, setting }) => (setting?.rule === "ask" ? [name] : [])));

interface Call {
  name: string;
  input: object;
}
const call = (name: string, input: object): Call => ({ name, input });
/** Far enough away that no text says how soon it is, and that it is never today. */
const DAY = "2999-03-05";
const FILE = "Trade fair.csv";
/** An ID that nothing has. */
const NOTHING = "0190a8f0-0000-7000-8000-000000000000";

/** Everything the calls name, made by hand. */
async function office() {
  const desk = await team();
  const { workspaceId, agentId, create } = desk;
  /** What stands in a snapshot for each ID. */
  const names = new Map([
    [workspaceId, "workspace"],
    [owner.id, "Mira"],
    [jay.id, "Jay"],
    [agentId, "Research"],
    [NOTHING, "nothing"],
  ]);
  const at = { workspaceId };
  const called = (id: string, name: string) => {
    names.set(id, name);
    return id;
  };
  const company = async (name: string) => {
    const id = called(randomUUID(), name);
    const input = { id, name, website: null, about: null, relationship: "prospect" as const };
    await owner.ask(api.companies.create, at, { ...input, ownerId: owner.id, labelIds: [] });
    return id;
  };
  const contact = async (name: string, companyId: string) => {
    const id = called(randomUUID(), name);
    await owner.ask(api.contacts.create, at, {
      id,
      name,
      role: "Buyer",
      company: { kind: "known", id: companyId },
      emails: [name.split(" ", 1)[0]!.toLowerCase() + "@forma.example"],
      phone: null,
      link: null,
      ownerId: null,
      doNotContact: false,
    });
    return id;
  };
  const { stages } = await owner.ask(api.deals.list, at, null);
  for (const { id, name } of stages) {
    called(id, "stage " + name);
  }
  const deal = async (name: string, companyId: string, contactIds: Array<string> = []) => {
    const id = called(randomUUID(), name);
    await owner.ask(api.deals.create, at, {
      id,
      name,
      description: "Everything about " + name,
      companyId,
      stageId: stages[0]!.id,
      ownerId: owner.id,
      once: 120_000,
      monthly: 9900,
      closesOn: DAY,
      source: null,
      sentById: null,
      contactIds,
      labelIds: [],
    });
    return id;
  };
  const issue = async (title: string, dealId: string | null = null) => {
    const id = called(randomUUID(), title);
    const { number } = await addIssue(owner, workspaceId, { id, title, dealId });
    return String(number);
  };
  const project = async (name: string) => {
    const id = called(randomUUID(), name);
    await owner.ask(api.projects.create, at, {
      id,
      name,
      summary: null,
      leadId: owner.id,
      status: "backlog",
      startOn: null,
      targetOn: null,
      companyId: null,
    });
    return id;
  };
  const label = { id: called(randomUUID(), "Urgent"), name: "Urgent" };
  await owner.ask(api.labels.create, at, label);
  const northstar = await company("Northstar");
  const lumen = await company("Lumen");
  const ren = await contact("Ren Ito", northstar);
  const { id: page } = await addPage(owner, workspaceId, { title: "Prices", body: "Nine euros." });
  called(page, "Prices");
  const portal = await deal("Portal", northstar, [ren]);
  const hosting = await deal("Hosting", northstar, [ren]);
  const gone = await issue("Old invoice");
  await owner.ask(api.issues.trash, { ...at, number: gone }, null);
  const asked = await desk.ask(calls(call("list_agents", {})));
  const other = asked.conversationId;
  // Nobody can settle a thread while an agent works on it or on a task of it.
  await untilRun(owner, asked, "complete");
  return {
    ...desk,
    rename: renaming(names),
    other: called(other, "other thread"),
    called,
    lumen,
    twin: await company("Lumen Ltd"),
    ren,
    kim: await contact("Kim Berg", lumen),
    page,
    portal,
    hosting,
    invoice: await issue("Invoice"),
    call: await issue("Call back", hosting),
    spare: await issue("Spare"),
    note: await issue("Old note"),
    gone,
    launch: await project("Launch"),
    helper: called(await create("Helper"), "Helper"),
  };
}
type Office = Awaited<ReturnType<typeof office>>;

const EVERY_MONDAY = {
  on: "time",
  days: { week: ["monday"] },
  times: { at: ["09:00"] },
  timeZone: "Europe/Vienna",
};

const once = (day: string) => ({ on: "once", at: `${day}T09:00`, timeZone: "Europe/Vienna" });

/** One call of each tool that changes something. Every one gets a card, which a person allows. */
const accepted = (its: Office) => [
  // First, because a card is no longer good once what it named has changed.
  call("import_customers", { action: { what: "import", file: FILE, kind: "contact" } }),
  call("create_issue", {
    title: "Send the offer",
    description: "With the **new** prices.",
    status: "todo",
    priority: "high",
    assignee: "Jay",
    due: DAY,
    labels: ["Urgent"],
    parent: its.spare,
    deal: its.portal,
  }),
  call("change_issue", {
    issue: its.invoice,
    title: "Invoice for May",
    edits: [{ old: "Send it.", new: "Send it today." }],
    status: "in_progress",
    addLabels: ["Urgent"],
    due: DAY,
    project: its.launch,
    relation: { side: "blocks", issue: its.spare, on: true },
  }),
  call("comment_on_issue", { issue: its.spare, text: "Done, see <issue:1>." }),
  call("create_project", { kind: "project", name: "App", lead: "Jay", target: DAY }),
  call("change_project", {
    kind: "project",
    id: its.launch,
    change: { property: "milestone", to: { name: "Beta", due: DAY } },
  }),
  call("post_update", { kind: "project", id: its.launch, health: "at_risk", text: "Late." }),
  call("create_customer", {
    kind: "company",
    name: "Aurora",
    owner: "Jay",
    website: "https://aurora.example",
    about: "Lamps",
    relationship: "partner",
    labels: ["Urgent"],
  }),
  call("create_customer", {
    kind: "contact",
    name: "Ida Lund",
    role: "Buyer",
    company: its.lumen,
    emails: ["ida@lumen.example"],
    phone: "+43 1 234",
  }),
  call("change_customer", {
    kind: "company",
    id: its.lumen,
    change: { property: "about", to: "Lamps and shades" },
  }),
  call("change_customer", {
    kind: "contact",
    id: its.kim,
    change: { property: "email", from: null, to: "kim.berg@lumen.example" },
  }),
  call("create_deal", {
    name: "Shop",
    customer: its.lumen,
    owner: "Mira",
    once: 1500.5,
    monthly: 20,
    closesOn: DAY,
    source: "referral",
    sentBy: its.kim,
    contacts: [its.kim],
    labels: ["Urgent"],
  }),
  call("change_deal", {
    id: its.portal,
    name: "Portal 2",
    monthly: 120,
    owner: "Jay",
    addPages: [its.page],
    addLinks: [{ url: "https://forma.example/offer", title: "Offer" }],
    edits: [{ old: "Everything", new: "All" }],
  }),
  call("log_activity", {
    on: "deal",
    id: its.hosting,
    kind: "call",
    text: "They want it.",
    day: "2026-01-05",
    contacts: [its.ren],
  }),
  call("create_label", { name: "Bug" }),
  call("write_page", { title: "Report", body: "# May\n\nNine.", readers: "everyone" }),
  call("edit_page", { pageId: its.page, edits: [{ old: "Nine", new: "Ten" }] }),
  call("organize_thread", { action: "rename", title: "Figures" }),
  call("save_routine", {
    name: "Late invoices",
    instruction: "Look for late invoices.",
    when: [EVERY_MONDAY],
    who: "everyone",
  }),
  // It comes once, so it answers in this thread.
  call("save_routine", { name: "Look again", instruction: "Look again.", when: [once(DAY)] }),
  call("suggest_routine", {
    name: "Quiet deals",
    instruction: "Look for quiet deals.",
    when: [EVERY_MONDAY],
  }),
  call("create_skill", {
    name: "send-offer",
    description: "Sends an offer.",
    body: "Write short offers.",
    reason: "Offers were long",
  }),
  call("change_own_settings", {
    instructions: [{ old: "Prepare the report.", new: "Prepare the monthly report." }],
    reason: "Mira asked for it",
  }),
  call("close_deal", {
    id: its.hosting,
    to: "won",
    on: "2026-01-05",
    startsOn: "2026-02-01",
    endsOn: DAY,
    project: { name: "Hosting work", lead: "Jay", target: DAY },
    followUps: [{ key: its.call, then: "move" }],
    makeCustomer: true,
  }),
  call("move_to_trash", { kind: "issue", id: its.note }),
  call("restore", { kind: "issue", id: its.gone }),
  call("change_sales_settings", {
    change: { what: "addField", of: "deal", name: "Kind", type: "choice", choices: ["New", "Old"] },
  }),
  call("merge_customers", { kind: "company", stays: its.lumen, other: its.twin }),
  call("message_thread", { threadId: its.other, text: "The figures.", wake: false }),
  call("organize_thread", { threadId: its.other, action: "settle" }),
  call("start_thread", { agentId: its.helper, text: "Say hello." }),
  call("delegate", { tasks: [{ agentId: its.helper, title: "Figures", task: "Wait 1" }] }),
];

/** Calls of the same tools that cannot be done, one for each kind of answer that a tool words itself. */
const refused = (its: Office) => {
  return [
    call("create_issue", { title: " " }),
    call("create_issue", { title: "Offer", assignee: "Nobody", labels: ["None"] }),
    call("change_issue", { issue: "999", title: "New" }),
    call("change_issue", { issue: its.invoice }),
    call("change_issue", { issue: its.invoice, edits: [{ old: "Not there", new: "x" }] }),
    call("change_issue", { issue: its.invoice, parent: its.invoice }),
    call("comment_on_issue", { issue: "999", text: "Done." }),
    call("comment_on_issue", { issue: its.invoice, text: " " }),
    call("create_project", { kind: "project", name: "", lead: "Mira" }),
    call("create_project", { kind: "objective", name: "Grow", lead: "Nobody" }),
    call("change_project", {
      kind: "project",
      id: NOTHING,
      change: { property: "name", to: "New" },
    }),
    call("change_project", {
      kind: "project",
      id: its.launch,
      change: { property: "target", to: "soon" },
    }),
    call("post_update", { kind: "project", id: NOTHING, health: "on_track", text: "Good." }),
    call("create_customer", { kind: "contact", name: "Ida", company: "Lumen" }),
    call("create_customer", { kind: "company", name: "Aurora", labels: ["None"] }),
    call("change_customer", {
      kind: "company",
      id: NOTHING,
      change: { property: "about", to: "Lamps" },
    }),
    call("change_customer", {
      kind: "contact",
      id: its.ren,
      change: { property: "relationship", to: "partner" },
    }),
    call("create_deal", { name: "Shop" }),
    call("create_deal", { name: "Shop", customer: its.lumen, stage: "Nowhere" }),
    call("create_deal", { renews: its.portal }),
    call("change_deal", { id: NOTHING, name: "Shop" }),
    call("change_deal", { id: its.portal, once: 1.005 }),
    call("log_activity", { on: "deal", id: NOTHING, kind: "comment", text: "Hello." }),
    call("log_activity", { on: "deal", id: its.portal, kind: "call", text: "Hi.", day: "soon" }),
    call("create_label", { name: "urgent" }),
    call("create_label", { name: " " }),
    call("write_page", { title: "", body: "x", readers: "everyone" }),
    call("write_page", { title: "Pay", body: "x", readers: { roles: ["None"] } }),
    call("edit_page", { pageId: NOTHING, edits: [{ old: "Nine", new: "Ten" }] }),
    call("edit_page", { pageId: its.page, edits: [{ old: "Eight", new: "Ten" }] }),
    call("organize_thread", { action: "rename" }),
    call("organize_thread", { action: "assign", person: "Nobody" }),
    call("organize_thread", { threadId: NOTHING, action: "settle" }),
    call("save_routine", { routineId: NOTHING, name: "Weekly" }),
    call("save_routine", { name: "Weekly" }),
    call("save_routine", { name: "Once", instruction: "Look.", when: [once("soon")] }),
    call("suggest_routine", { name: "Once", instruction: "Look.", when: [once("soon")] }),
    call("save_routine", {
      name: "Once",
      instruction: "Look.",
      when: [once(DAY)],
      where: "this_computer",
    }),
    call("control_routine", { routineId: NOTHING, action: "pause" }),
    call("create_skill", { name: "No Name", description: "x", body: "x", reason: "x" }),
    call("change_skill", { name: "unknown", old: "a", new: "b", reason: "x" }),
    call("change_own_settings", { reason: "Nothing" }),
    call("change_own_settings", { skills: { on: ["unknown"] }, reason: "x" }),
    call("close_deal", { id: NOTHING, to: "won" }),
    call("close_deal", { id: its.hosting, to: "open" }),
    call("close_deal", {
      id: its.hosting,
      to: "lost",
      followUps: [{ key: its.invoice, then: "cancel" }],
    }),
    call("move_to_trash", { kind: "company", id: NOTHING }),
    call("move_to_trash", { kind: "issue", id: its.gone }),
    call("restore", { kind: "deal", id: NOTHING }),
    call("restore", { kind: "issue", id: its.invoice }),
    call("change_sales_settings", {
      change: { what: "deleteStage", stage: "None", dealsTo: null },
    }),
    call("merge_customers", { kind: "company", stays: its.lumen, other: its.lumen }),
    call("merge_customers", { kind: "company", stays: its.lumen, other: NOTHING }),
    call("import_customers", { action: { what: "import", file: "None.csv", kind: "contact" } }),
    call("import_customers", { action: { what: "undo", importId: NOTHING } }),
    call("message_thread", { threadId: NOTHING, text: "Hello.", wake: true }),
    call("start_thread", { agentId: NOTHING, text: "Hello." }),
    call("delegate", { tasks: [{ agentId: NOTHING, title: "Figures", task: "Add them up." }] }),
    call("tasks", { action: "read", taskId: NOTHING }),
    call("remember", { edits: [{ old: "Not there", new: "x" }] }),
  ];
};

/** Calls that need what the first ones made. */
async function acceptedLater({ workspaceId }: Office) {
  const { routines, imports } = await unrestricted(async (tx) => ({
    routines: await tx.routine.findMany({ where: { workspaceId } }),
    imports: await tx.salesImport.findMany({ where: { workspaceId } }),
  }));
  const routineCalled = (wanted: string) => routines.find(({ name }) => name === wanted)!.id;
  return [
    call("change_skill", { name: "send-offer", old: "short", new: "brief", reason: "Clearer" }),
    call("control_routine", { routineId: routineCalled("Late invoices"), action: "pause" }),
    call("save_routine", { routineId: routineCalled("Look again"), when: [EVERY_MONDAY], runs: 3 }),
    call("import_customers", { action: { what: "undo", importId: imports[0]!.id } }),
    call("tasks", { action: "list" }),
    call("remember", { edits: [{ old: "", new: "Likes short answers." }] }),
  ];
}

const resultOf = z.object({ toolCallId: z.string(), output: z.unknown() });
const callsOf = z.object({
  messages: z.array(
    z.object({
      content: z.array(z.object({ type: z.string(), toolCallId: z.string().optional() })),
    }),
  ),
});

/** What a request to a model says. A call and its answer have the same ID. */
const requestOf = z.object({
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.unknown(),
      tool_calls: z.array(z.object({ id: z.string() })).optional(),
      tool_call_id: z.string().optional(),
    }),
  ),
});
/** The next start of the routine is a real day. Its weekday and its time stay. */
const NEXT_MONDAY = /Next: Monday, [A-Z][a-z]+ \d+, \d{4} at (?=9:00\sAM\.)/gu;

async function say({ workspaceId, agentId }: Office, all: Array<Call>) {
  const target = { workspaceId, conversationId: randomUUID() };
  const rows = ["Name,E-Mail", "Eva Holm,eva@lumen.example", "Max Mohr,max@mohr.example"];
  const { id } = await owner.upload(workspaceId, FILE, rows.join("\n"));
  const question = calls(...all);
  await owner.ask(api.conversations.ask, target, {
    agentId,
    question,
    shared: true,
    files: [id],
    skills: [],
  });
  await untilRun(owner, target, "complete");
  return { ...target, question };
}
type Said = Awaited<ReturnType<typeof say>>;

/** Allows every card of a thread, one after the other, as each can change what the next one finds. */
async function allowAll(target: Target) {
  const { conversationId } = target;
  const open = await unrestricted((tx) =>
    tx.request.findMany({ where: { conversationId }, orderBy: { call: "asc" } }),
  );
  for (const { id } of open) {
    await allow(owner, target, { id });
    await vi.waitFor(
      async () => {
        const row = await unrestricted((tx) => tx.request.findFirst({ where: { id } }));
        expect(row?.isDone).not.toBeNull();
      },
      { timeout: 60_000, interval: 50 },
    );
  }
  const undone = await unrestricted((tx) =>
    tx.request.findMany({
      where: { conversationId, isDone: false },
      select: { title: true, result: true },
    }),
  );
  expect(undone).toEqual([]);
  // The model has heard about the last one, too.
  await untilRun(owner, target, "complete");
}

/** What the model of a thread had heard about each call at its last request. */
function heardIn({ question }: Said) {
  // Quoted as in the request, where the question is one text in a JSON.
  const last = requestsAbout(JSON.stringify(question).slice(1, -1)).at(-1);
  const { messages } = requestOf.parse(last?.body);
  const ids = messages.flatMap(({ tool_calls: made = [] }) => made.map(({ id }) => id));
  const told = messages.flatMap(({ role, content }) => (role === "user" ? [String(content)] : []));
  return (call: number) => ({
    atOnce: messages.find((message) => message.tool_call_id === ids[call - 1])?.content,
    afterwards: told.filter((text) => text.includes(` allowed call ${call} in step `)),
  });
}

/** What each call of a thread asked on its card and what came back, with names in place of IDs. */
async function answersTo(its: Office, target: Said, all: Array<Call>) {
  const { log, requests } = await stored(its.workspaceId);
  const cards = new Map(
    requests
      .filter(({ conversationId }) => conversationId === target.conversationId)
      .map((row) => [row.call, row]),
  );
  const step = log.find(
    ({ conversationId, kind }) => conversationId === target.conversationId && kind === "step",
  );
  const results = log.flatMap(({ conversationId, kind, content }) =>
    conversationId === target.conversationId && kind === "result" ? [resultOf.parse(content)] : [],
  );
  const ids = callsOf
    .parse(step?.content)
    .messages.flatMap(({ content }) =>
      content.flatMap((part) =>
        part.toolCallId && part.type === "tool-call" ? [part.toolCallId] : [],
      ),
    );
  const heard = heardIn(target);
  return all.map(({ name, input }, index) => {
    const card = cards.get(index + 1);
    const result = results.find(({ toolCallId }) => toolCallId === ids[index]);
    const { atOnce, afterwards } = heard(index + 1);
    // A card that a person allowed is one message, and a call without a card gets its answer at once.
    expect([name, afterwards.length]).toEqual([name, card ? 1 : 0]);
    return {
      tool: name,
      input,
      card: card ? { title: card.title, content: card.content, plan: card.plan } : null,
      output: card ? card.result : result?.output,
      heard: [atOnce, ...afterwards],
    };
  });
}

const names = (all: Array<Call>) => new Set(all.map(({ name }) => name));
const snapshot = (value: unknown) =>
  JSON.stringify(value, null, 2).replaceAll(NEXT_MONDAY, "Next: Monday, <day> at ") + "\n";

// It takes seconds on an idle computer and minutes on a busy one.
it(
  "the cards and answers of every tool that writes stay the same",
  { timeout: 600_000 },
  async () => {
    const its = await office();
    const first = accepted(its);
    const no = refused(its);
    const changing = new Set([...first.map(({ name }) => name), "change_skill", "control_routine"]);
    for (const name of changing) {
      if (!ASKS.has(name)) {
        await its.setRule("ask", "on", its.agentId, name);
      }
    }

    // The refused ones first, as they change nothing.
    const refusals = await answersTo(its, await say(its, no), no);
    expect(refusals.filter(({ card }) => card !== null)).toEqual([]);

    const target = await say(its, first);
    await allowAll(target);
    const later = await acceptedLater(its);
    const second = await say(its, later);
    await allowAll(second);
    const cards = [
      ...(await answersTo(its, target, first)),
      ...(await answersTo(its, second, later)),
    ];

    const writing = tools
      .map(({ name }) => name)
      .filter((name) => !READS.has(name) && !ELSEWHERE.has(name))
      .toSorted();
    expect([...names([...first, ...later])].toSorted()).toEqual(writing);
    expect([...names(no)].toSorted()).toEqual(writing);
    await expect(its.rename(snapshot(cards))).toMatchFileSnapshot("pins/tool-cards.json");
    await expect(its.rename(snapshot(refusals))).toMatchFileSnapshot("pins/tool-refusals.json");
  },
);

it("a routine says why it cannot answer in a task, and that it has no run left", async () => {
  const at = await routineOffice();
  const { id } = await askToComeBack(at.jay, at);
  await unrestricted((tx) =>
    tx.routine.update({
      where: { workspaceId_id: { workspaceId: at.workspaceId, id } },
      data: { state: "finished", runsLeft: 0, nextAt: null },
    }),
  );
  const [again] = await tell(at.jay, at, [save({ routineId: id, when: [FRIDAY] })]);
  expect(again?.text).toBe("It has no run left. Give runs too. Nothing was saved.");

  const inTask = save({
    name: "Task",
    instruction: PLAIN,
    when: [FRIDAY],
    answersIn: "this_thread",
  });
  const task = { title: "Add", task: `Task now.\nCalls: ${JSON.stringify([inTask])}` };
  await askAgent(at.jay, at, [{ name: "delegate", input: { tasks: [task] } }]);
  await vi.waitFor(
    async () => {
      const { log } = await stored(at.workspaceId);
      expect(JSON.stringify(log)).toContain(
        "This is a task or a run, and nobody would see an answer here later. Let it answer in new_threads. Nothing was saved.",
      );
    },
    { timeout: 40_000, interval: 100 },
  );
});
