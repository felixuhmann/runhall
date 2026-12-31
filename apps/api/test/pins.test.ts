// What the API offers and what it tells models and people, word for word. A restructure may move
// everything these snapshots are made from, but may not change one of them. A change that is meant
// updates them with `pnpm run pins:update`, and the diff shows what became different.
import { createHash } from "node:crypto";
import { endpoints, routineRunState } from "@company/shared";
import type { HarnessName } from "@company/shared";
import { asSchema } from "ai";
import { expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { toolFamilies } from "../src/app/agent-tools.ts";
import {
  confirmEmail,
  existingAccount,
  finishSignUp,
  invitationEmail,
  resetPassword,
} from "../src/modules/accounts/emails.text.tsx";
import {
  DRAFT_INSTRUCTIONS,
  draftInput,
  draftPrompt,
} from "../src/modules/learning/drafts.text.ts";
import { LOOK_BACK_PROMPT } from "../src/modules/learning/look-back.text.ts";
import type { findDefaultModel } from "../src/modules/models/open-model.service.ts";
import type { readPage } from "../src/modules/pages/pages.service.ts";
import { complete, rewrite } from "../src/modules/pages/writing.service.ts";
import { routineMessage } from "../src/modules/routines/routines.rules.ts";
import { SUMMARY_INSTRUCTIONS, summaryPrompt } from "../src/modules/runs/compaction.text.ts";
import { LAST_STEP } from "../src/modules/runs/history.rules.ts";
import { instructionsFor } from "../src/modules/runs/instructions.text.ts";
import { resultsMessage, taskMessage } from "../src/modules/runs/tasks.text.ts";
import { changeableTools, settingOf, toolsFor, toolsIn } from "../src/modules/tools/registry.ts";
import { deliver } from "../src/platform/mail.ts";
import type { Mailer } from "../src/platform/mail.ts";
import { registered, standIn } from "./bare-app.ts";

// Loading everything takes a while on a busy computer.
vi.setConfig({ testTimeout: 60_000 });

const { sent } = vi.hoisted(() => ({
  sent: [] as Array<{ instructions: string; messages: ReadonlyArray<{ content: unknown }> }>,
}));
// The prompts for writing are private to their service, so the test takes them from its request.
vi.mock(import("../src/modules/models/request.client.ts"), async (original) => ({
  ...(await original()),
  requestModel: (request: (typeof sent)[number]) => {
    sent.push(request);
    return Promise.resolve({ kind: "retry" as const, after: 0 });
  },
}));
vi.mock(import("../src/modules/models/open-model.service.ts"), async (original) => ({
  ...(await original()),
  findDefaultModel: vi.fn<typeof findDefaultModel>(() => Promise.resolve(standIn({ ask: {} }))),
}));
vi.mock(import("../src/modules/pages/pages.service.ts"), async (original) => ({
  ...(await original()),
  readPage: vi.fn<typeof readPage>(() => Promise.resolve(standIn({}))),
}));

const lines = (all: Array<string>) => all.join("\n") + "\n";
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

/** Written out, the schemas of all endpoints take 7.7 MB. */
const hash = (schema: z.ZodType, io: "input" | "output") =>
  createHash("sha256")
    .update(JSON.stringify(z.toJSONSchema(schema, { io, unrepresentable: "any" })))
    .digest("hex")
    .slice(0, 16);

const partsOf = (line: string) => line.slice(line.indexOf(" ") + 1).split("/");
/** Whether one address can fit both. Then the one that was registered first answers. */
function overlap(one: string, other: string) {
  const [first, second] = [partsOf(one), partsOf(other)];
  return (
    one.split(" ", 1)[0] === other.split(" ", 1)[0] &&
    first.length === second.length &&
    first.every((part, index) => {
      const its = second[index] ?? "";
      return part === its || part.startsWith(":") || its.startsWith(":");
    })
  );
}

test("routes", async () => {
  const all = registered();
  const layered = all.map(({ address, layers }) => `${address}: ${layers.join(", ")}`);
  const routes = all.map(({ address }) => address);
  await expect(lines(layered)).toMatchFileSnapshot("pins/routes.txt");
  const pairs = routes.flatMap((first, index) =>
    routes
      .slice(index + 1)
      .filter((later) => overlap(first, later))
      .map((later) => `${first}\n  before ${later}`),
  );
  await expect(lines(pairs.toSorted())).toMatchFileSnapshot("pins/routes-that-overlap.txt");
});

test("contracts", async () => {
  // By address and not by name, because the name of an endpoint is no part of what the server answers.
  const contracts = Object.values(endpoints).map(
    ({ method, path, input, output }) =>
      `${path} ${method} in ${hash(input, "input")} out ${hash(output, "output")}`,
  );
  await expect(lines(contracts.toSorted())).toMatchFileSnapshot("pins/contracts.txt");
});

test("agent tools", async () => {
  const builtIn = toolsIn(toolFamilies);
  // Everything is offered to an agent that has a computer, skills and a model that sees pictures.
  const context: Parameters<typeof toolsFor>[0] = standIn({
    runtime: { computers: {}, docker: {}, tools: builtIn },
    reader: {},
    job: {},
    agentId: "a",
    skills: [{}],
    loads: null,
    serverSkills: [],
    serverAccess: new Map(),
    signal: new AbortController().signal,
    readsPictures: true,
    onDevice: false,
  });
  const allowed: Parameters<typeof toolsFor>[1] = {
    saved: { rules: [], grants: [] },
    place: { userId: null, threads: [], routineId: null },
  };
  const tools = toolsFor(context, allowed, [], []);
  const described = await Promise.all(
    Object.entries(tools).map(async ([name, { description, inputSchema }]) => ({
      name,
      description,
      setting: settingOf(builtIn, [], name),
      input: await asSchema(inputSchema).jsonSchema,
    })),
  );
  await expect(json(described)).toMatchFileSnapshot("pins/tools.json");
  const changeable = {
    withComputers: changeableTools(builtIn, true),
    withoutComputers: changeableTools(builtIn, false),
  };
  await expect(json(changeable)).toMatchFileSnapshot("pins/changeable-tools.json");
});

type Agent = Parameters<typeof instructionsFor>[0];
type Skills = Parameters<typeof instructionsFor>[1];
type About = { issue?: string; sales?: { kind: "deal" | "company"; id: string } };

const THREAD = "0190a8f0-0000-7000-8000-000000000000";
const agentOf = (kind: Agent["kind"], { issue, sales }: About): Agent =>
  standIn({
    kind,
    name: "Cleo",
    instructions: "Be brief.",
    person: "Mira",
    workspace: "Forma",
    issue: issue ?? null,
    sales: sales ?? null,
  });
const SKILLS = [
  { id: "s1", name: "offer", description: "Write an offer.", listed: true },
  { id: "s2", name: "hidden", description: "Nobody lists this.", listed: false },
];

const PLACES: Array<{ kind: Agent["kind"]; isShared: boolean }> = [
  { kind: "private", isShared: false },
  { kind: "public", isShared: true },
  { kind: "public", isShared: false },
];
const ABOUT: Array<About> = [
  {},
  { issue: "FOR-12" },
  { sales: { kind: "deal", id: "d1" } },
  { sales: { kind: "company", id: "c1" } },
];
const COMPUTERS: Array<{ harness: HarnessName | null; wasOnDevice: boolean }> = [
  { harness: null, wasOnDevice: false },
  { harness: null, wasOnDevice: true },
  { harness: "claude", wasOnDevice: false },
  { harness: "codex", wasOnDevice: false },
];

test("system prompts", async () => {
  // Most combinations share most paragraphs. Each is written out once, and a prompt lists its numbers.
  const paragraphs: Array<string> = [];
  const prompts: Array<string> = [];
  const add = (
    place: (typeof PLACES)[number],
    about: About,
    computer: (typeof COMPUTERS)[number],
    computerIn: string | null,
    skills: Skills,
    connected: Array<string> = [],
  ) => {
    const { version, text } = instructionsFor(agentOf(place.kind, about), skills, {
      ...computer,
      computerIn,
      isShared: place.isShared,
      connected,
      clock: {
        now: "2026-01-02T09:00:00.000Z",
        // In a shared thread the agent can work for someone else than the person who began it.
        person: place.isShared ? "Ana" : "Mira",
        timeZone: "Europe/Vienna",
      },
    });
    const numbers = text.split("\n\n").map((paragraph) => {
      if (!paragraphs.includes(paragraph)) {
        paragraphs.push(paragraph);
      }
      return paragraphs.indexOf(paragraph) + 1;
    });
    const given = {
      ...place,
      ...about,
      ...computer,
      computer: computerIn !== null,
      connected: connected.length,
    };
    prompts.push(
      `${JSON.stringify({ ...given, skills: skills.length })}\n  version ${version}: ${numbers.join(" ")}`,
    );
  };
  for (const place of PLACES) {
    for (const about of ABOUT) {
      for (const computer of COMPUTERS) {
        // Only a private agent works on the device of its person.
        if (place.kind === "private" || !computer.harness) {
          add(place, about, computer, null, []);
          add(place, about, computer, THREAD, []);
        }
      }
    }
    const nowhere = { harness: null, wasOnDevice: false };
    add(place, {}, nowhere, null, SKILLS);
    add(place, { issue: "FOR-12" }, nowhere, null, [], ["Mail is data.", "Mail is not connected."]);
  }
  const written = paragraphs.map((text, index) => `--- ${index + 1}\n${text}`);
  await expect(lines([...prompts, "", ...written])).toMatchFileSnapshot("pins/system-prompts.txt");
});

test("other texts for models", async () => {
  const [mira, cleo, copy] = ["u1", "a1", "t1"];
  const names = new Map([
    [mira, "Mira"],
    [cleo, "Cleo"],
  ]);
  const place = { workspaceId: "w1", pageId: "p1", signal: new AbortController().signal };
  const nobody = { id: "u1", name: "Mira", email: "mira@forma.example" };
  await complete(standIn({}), nobody, place, { before: "We send the", after: "on Monday." });
  // It fails, because the model here never answers.
  await rewrite(standIn({}), nobody, place, { text: "Our price", instruction: "Shorter" }).catch(
    () => null,
  );
  const [completing, rewriting] = sent.map(({ instructions, messages }) =>
    [instructions, ...messages.map(({ content }) => String(content))].join("\n\n"),
  );
  const asked = { position: 1, role: "user" as const, content: "What does it cost?" };
  const answered = { position: 2, role: "assistant" as const, content: "Nine euros." };
  const file = { id: "f1", name: "offer.txt", size: 12 };
  const task = {
    taskId: copy,
    title: "Figures",
    text: "Add up May.",
    by: cleo,
    for: mira,
    routineId: null,
    caller: "c1",
    copy: true,
    files: [file],
  };
  const reported = { taskId: copy, agent: cleo, title: "Figures" };
  const routine: Parameters<typeof routineMessage>[0] = {
    routine: { id: "r1", name: "Weekly" },
    text: "Look for late invoices.",
    at: "2026-01-02T09:00:00.000Z",
    timeZone: "Europe/Vienna",
    startedBy: "time",
    happened: null,
    isBack: false,
    isLast: false,
    late: null,
    unavailable: [],
    last: null,
  };
  const last = {
    at: "2026-01-01T09:00:00.000Z",
    text: "None.",
    threadId: "c2",
  };
  const texts = {
    summary: SUMMARY_INSTRUCTIONS,
    "summary, first request": summaryPrompt([asked, answered], 32_000),
    complete: completing,
    rewrite: rewriting,
    draft: DRAFT_INSTRUCTIONS,
    "draft, tool": JSON.stringify(z.toJSONSchema(draftInput), null, 2),
    "draft, request": draftPrompt({
      actions: [{ url: "https://shop.test/", text: "Click “Offers”" }],
      page: "Offers",
      question: "Which month?",
      answer: "May",
    }),
    task: taskMessage(task, names),
    "task, results": resultsMessage(
      {
        done: [{ ...reported, state: "complete", text: "Nine.", files: [file] }],
        waiting: [
          {
            ...reported,
            reason: "request",
            questions: [
              { requestId: "q1", questions: [{ question: "Net?", choices: ["Yes", "No"] }] },
            ],
          },
          { ...reported, reason: { kind: "budget_used_up", provider: "Scripted" }, questions: [] },
        ],
      },
      names,
    ),
    "last step": LAST_STEP,
    "look back": LOOK_BACK_PROMPT,
    routine: routineMessage(routine),
    "routine, again and by hand": routineMessage({
      ...routine,
      startedBy: "hand",
      last: { ...last, state: "done" },
    }),
    "routine, late and without a tool": routineMessage({
      ...routine,
      late: { since: "2026-01-01T09:00:00.000Z", at: "2026-01-02T12:00:00.000Z" },
      unavailable: ["Mail is not connected."],
    }),
    "routine, after an event": routineMessage({
      ...routine,
      startedBy: "event",
      happened: {
        event: "deal_moved",
        at: routine.at,
        by: "Ana Rivera",
        subject: { kind: "deal", id: routine.routine.id, name: "Harbor" },
        from: "Lead",
        to: "Negotiation",
        text: null,
      },
    }),
    "routine, back in its thread": routineMessage({ ...routine, isBack: true }),
    "routine, back in its thread, late and for the last time": routineMessage({
      ...routine,
      isBack: true,
      isLast: true,
      late: { since: routine.at, at: "2026-01-02T12:00:00.000Z" },
    }),
    "routine, how the last run ended": routineRunState.options
      .map((state) => {
        const paragraphs = routineMessage({ ...routine, last: { ...last, state } }).split("\n\n");
        return `${state}: ${paragraphs.find((it) => it.startsWith("Your last run"))}`;
      })
      .join("\n"),
  };
  const written = Object.entries(texts).map(([name, text]) => `##### ${name}\n${text}`);
  await expect(lines([written.join("\n\n")])).toMatchFileSnapshot("pins/model-texts.txt");
});

test("emails", async () => {
  const url = "https://runhall.test/x";
  const invited = {
    inviter: "Mira",
    workspace: "Forma",
    email: "ana@forma.example",
    days: 7,
    url,
  };
  const mails = {
    confirmEmail: confirmEmail({ url }),
    resetPassword: resetPassword({ url }),
    existingAccount: existingAccount({ url }),
    finishSignUp: finishSignUp({ url }),
    invitationEmail: invitationEmail({ ...invited, role: "member" }),
    "invitationEmail-admin": invitationEmail({ ...invited, role: "admin" }),
  };
  for (const [name, email] of Object.entries(mails)) {
    const send = vi.fn<Mailer["send"]>(() => Promise.resolve());
    await deliver({ send }, "ana@forma.example", email);
    const [[message] = []] = send.mock.calls;
    const parts = [message?.subject, message?.text, message?.html].join("\n---\n");
    await expect(lines([parts])).toMatchFileSnapshot(`pins/email-${name}.txt`);
  }
});
