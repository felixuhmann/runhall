import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api, conversation as conversationContract, endpoints, isUnderWay } from "@company/shared";
import type { Conversation, ConversationList } from "@company/shared";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { z } from "zod";
import {
  addPage,
  askingComputer,
  askingHelper,
  askNew,
  browser,
  found,
  helperOf,
  holdAfter,
  invite,
  inviteToken,
  jobsOf,
  join,
  newEmail,
  newView,
  outcome,
  PASSWORD,
  person,
  pickModel,
  problem,
  read,
  requestsAbout,
  say,
  setBudget,
  setPersonBudget,
  startApp,
  stop,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { addRoutine, untilLast } from "./routines.ts";
import { addSkill, pluginFiles, upload } from "./skill-harness.ts";

let owner: Person;
let member: Person;

beforeAll(async () => {
  [owner, member] = await Promise.all([person("Owner"), person("Member")]);
  // The scripted models are on a private address, so the other limit must not apply.
  await work({ limits: { silence: 60_000, privateSilence: 4000, retries: [100, 200] } });
});

async function team(model: string) {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, member);
  await pickModel(owner, workspaceId, model);
  return workspaceId;
}

const untilDraft = (asker: Person, target: Target, text: string) =>
  vi.waitFor(
    async () => {
      const { run } = await read(asker, target);
      expect(run.draft?.text).toContain(text);
    },
    { timeout: 30_000, interval: 50 },
  );

async function* follow(asker: Person, target: Target, lastEventId?: string) {
  const { workspaceId, conversationId } = target;
  const response = await asker.send(
    "GET",
    `/api/workspaces/${workspaceId}/conversations/${conversationId}/stream`,
    null,
    lastEventId ? { "last-event-id": lastEventId } : {},
  );
  expect([response.status, response.headers.get("content-type")]).toEqual([
    200,
    "text/event-stream",
  ]);
  let buffer = "";
  for await (const bytes of response.body ?? []) {
    buffer += Buffer.from(bytes).toString();
    const messages = buffer.split("\n\n");
    buffer = messages.pop() ?? "";
    for (const message of messages) {
      const [, data = "", id = ""] = /^data: (.*)\nid: (\d+)$/u.exec(message) ?? [];
      yield { id, conversation: conversationContract.parse(JSON.parse(data)) };
    }
  }
}

/** Up to the first update in which the run has ended. */
async function* followRun(...given: Parameters<typeof follow>) {
  for await (const update of follow(...given)) {
    yield update;
    if (!isUnderWay(update.conversation.run.status)) {
      return;
    }
  }
}

describe.concurrent("asking", () => {
  it("answers from the pages with a link to the one it used", async () => {
    const workspaceId = await team("researcher");
    const text = "The launch moved to March because the supplier was late.";
    const { id } = await addPage(owner, workspaceId, { title: "Launch plan", body: text });
    const target = await askNew(member, workspaceId, "Why did the launch move?");

    await expect(untilRun(member, target, "complete")).resolves.toEqual({
      id: target.conversationId,
      agent: { id: expect.any(String), name: "Helper", face: "🤖", kind: "private" },
      shared: false,
      tasks: [],
      requests: [],
      names: { [member.id]: "Member" },
      model: { connectionId: expect.any(String), model: "researcher" },
      device: null,
      isLookingBack: false,
      events: [
        {
          position: 1,
          kind: "question",
          for: null,
          text: "Why did the launch move?",
          delegateTo: null,
          files: [],
          by: member.id,
          skills: [],
        },
        {
          position: 2,
          kind: "step",
          text: "",
          lookups: [{ kind: "search", query: "launch", found: 1, inSales: 0, inRoutines: 0 }],
        },
        {
          position: 3,
          kind: "step",
          text: "",
          lookups: [{ kind: "read", page: { id, title: "Launch plan" }, isDone: true }],
        },
        {
          position: 4,
          kind: "step",
          text: `${text} See [Launch plan](page:${id}).`,
          lookups: [],
        },
      ],
      earlier: [],
      run: {
        id: expect.any(String),
        status: "complete",
        reason: null,
        claim: 1,
        waitsForDevice: false,
        draft: null,
        used: { usd: 0.000375, tokens: 75, isAtLeast: false },
      },
    });

    const { log } = await stored(workspaceId);
    expect(log.at(-1)?.content).toEqual({
      messages: [{ role: "assistant", content: [expect.objectContaining({ type: "text" })] }],
      connectionId: expect.any(String),
      model: "researcher",
      instructions: expect.any(Number),
      seen: 3,
      tokens: { input: 20, output: 5 },
      cost: 0.000125,
      milliseconds: expect.any(Number),
      note: null,
      claim: 1,
    });
  });

  it("never shows the model a page that the person who asks cannot read", async () => {
    const workspaceId = await team("researcher");
    const secret = await addPage(owner, workspaceId, {
      title: "Pricing",
      body: "Consulting costs 1350 a day for Quillfeather.",
      access: { kind: "selected", readerIds: [], roleIds: [] },
    });
    const open = `Open ${secret.id}`;
    const search = `What does consulting cost in ${workspaceId.slice(0, 4)}?`;

    const answers = [];
    for (const question of [open, search]) {
      const target = await askNew(member, workspaceId, question);
      answers.push((await untilRun(member, target, "complete")).events.at(-1));
    }
    expect(answers).toMatchObject([
      { text: "The pages do not say." },
      { text: "The pages do not say." },
    ]);
    const sent = JSON.stringify(
      [open, search].flatMap((question) => requestsAbout(question).map(({ body }) => body)),
    );
    expect(sent).toContain("There is no page with this ID.");
    expect(sent).not.toMatch(/Pricing|1350|Quillfeather/u);

    const missing = await askNew(member, workspaceId, `Open ${randomUUID()}`);
    const { events } = await untilRun(member, missing, "complete");
    expect(events[1]).toMatchObject({ lookups: [{ kind: "read", page: null, isDone: true }] });

    const allowed = await askNew(owner, workspaceId, search);
    const answer = (await untilRun(owner, allowed, "complete")).events.at(-1);
    expect(answer).toMatchObject({ text: expect.stringContaining("Quillfeather") });
  });

  it("names the parent and the related pages, as far as the person who asks can read them", async () => {
    const workspaceId = await team("researcher");
    const only = { kind: "selected" as const, readerIds: [], roleIds: [] };
    const parent = await addPage(owner, workspaceId, { title: "Handbook" });
    const open = await addPage(owner, workspaceId, { title: "Refunds" });
    const secret = await addPage(owner, workspaceId, { title: "Pricing", access: only });
    const { id } = await addPage(owner, workspaceId, {
      parentId: parent.id,
      body: `See <page:${open.id}>, [this](page:${open.id}) and <page:${secret.id}>.`,
    });
    await untilRun(member, await askNew(member, workspaceId, `Open ${id}`), "complete");
    const { messages } = z
      .object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })) })
      .parse(requestsAbout(id).at(-1)?.body);
    const result = messages.find(({ role }) => role === "tool")?.content;
    expect(JSON.parse(String(result))).toMatchObject({
      parent: { id: parent.id, title: "Handbook" },
      related: [{ id: open.id, title: "Refunds" }],
    });
  });

  it("hands out a long page in parts", async () => {
    const workspaceId = await team("researcher");
    const { id } = await addPage(owner, workspaceId, { body: "x".repeat(19_999) + "🙂The end" });
    await untilRun(owner, await askNew(owner, workspaceId, `Open ${id}`), "complete");
    const sent = JSON.stringify(requestsAbout(id).at(-1)?.body);
    expect(sent).toContain("The text has 20008 characters. Read on with from: 19999.");
    expect(sent).not.toContain("The end");
  });

  it("creates one question and one run when it is sent twice", async () => {
    const workspaceId = await team("researcher");
    const target = { workspaceId, conversationId: randomUUID() };
    const send = async (asker: Person, question: string) =>
      asker.call(api.conversations.ask, target, await askingHelper(asker, workspaceId, question));
    const twice = await Promise.all([send(member, "Which one?"), send(member, "Which one?")]);
    expect(twice.map(({ status }) => status)).toEqual([200, 200]);
    await untilRun(member, target, "complete");
    expect((await send(member, "Which one?")).status).toBe(200);

    await expect(outcome(send(member, "Another?"))).resolves.toEqual(
      problem(409, "already_created"),
    );
    await expect(outcome(send(owner, "Which one?"))).resolves.toEqual(problem(404, "not_found"));
    const { conversations, runs, log } = await stored(workspaceId);
    expect([conversations.length, runs.length]).toEqual([1, 1]);
    expect(log.filter(({ kind }) => kind === "question")).toHaveLength(1);
    await expect(jobsOf(target)).resolves.toHaveLength(1);
  });

  it("is only seen by the person who asked", async () => {
    const workspaceId = await team("researcher");
    const target = await askNew(member, workspaceId, "Who sees this?");
    const { run } = await read(member, target);
    for (const refused of [
      owner.call(api.conversations.read, target, null),
      owner.call(api.conversations.stream, target, null),
      owner.call(api.runs.stop, target, { runId: run.id }),
    ]) {
      await expect(outcome(refused)).resolves.toEqual(problem(404, "not_found"));
    }
    expect((await untilRun(member, target, "complete")).events).not.toHaveLength(1);
  });

  it("refuses an empty question and one that is too long", async () => {
    const workspaceId = await team("researcher");
    for (const question of [" \n", "x".repeat(10_001), "nul \0"]) {
      const target = { workspaceId, conversationId: randomUUID() };
      await expect(
        outcome(
          member.call(
            api.conversations.ask,
            target,
            await askingHelper(member, workspaceId, question),
          ),
        ),
      ).resolves.toEqual(problem(400, "invalid"));
    }
  });

  it("needs a model, and keeps what was asked before it went", async () => {
    const workspaceId = await team("steps-2");
    const question = "How long is " + workspaceId;
    const held = holdAfter(question, "step 1");
    const target = await askNew(member, workspaceId, question);
    await held.entered;
    const [connection] = (await owner.ask(api.models.readSettings, { workspaceId }, null))
      .connections;
    await owner.ask(
      api.models.removeConnection,
      { workspaceId, connectionId: connection?.id ?? "" },
      null,
    );
    held.release();
    const { run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("model_removed");

    await expect(
      member.ask(api.conversations.ask, target, await askingHelper(member, workspaceId, question)),
    ).resolves.toMatchObject({ run });
    const other = { workspaceId, conversationId: randomUUID() };
    await expect(
      outcome(
        member.call(api.conversations.ask, other, await askingHelper(member, workspaceId, "Why?")),
      ),
    ).resolves.toEqual(problem(409, "model_removed"));
    expect((await stored(workspaceId)).conversations).toHaveLength(1);
  });
});

describe.concurrent("leaving and returning", () => {
  it("goes on without the browser and resumes after the last event it saw", async () => {
    const workspaceId = await team("steps-8-every-150");
    const question = "What did I miss in " + workspaceId;
    const held = holdAfter(question, "step 4");
    const target = await askNew(member, workspaceId, question);

    const seen: Conversation["events"] = [];
    let lastEventId = "";
    for await (const { id, conversation } of follow(member, target)) {
      seen.push(...conversation.events);
      lastEventId = id;
      if (seen.length >= 3) {
        break;
      }
    }

    const returned = { ...member, ...browser(startApp()) };
    const { email } = member;
    await returned.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    expect((await read(returned, target)).run.status).toBe("running");
    held.release();
    const later = [];
    for await (const { conversation } of followRun(returned, target, lastEventId)) {
      later.push(...conversation.events);
    }
    const { events, run } = await read(returned, target);
    expect([run.status, events.length]).toEqual(["complete", 10]);
    expect(events.map(({ position }) => position)).toEqual(
      Array.from({ length: 10 }, (_, index) => index + 1),
    );
    expect([...seen, ...later]).toEqual(events);
  });

  it("still follows a thread of one person in which nothing went on", async () => {
    const workspaceId = await team("steps-2");
    const target = await askNew(member, workspaceId, "What is new?");
    const { events } = await untilRun(member, target, "complete");
    const later: Conversation["events"] = [];
    for await (const { id, conversation } of follow(member, target)) {
      if (Number(id) === events.length) {
        // A look at the quiet thread comes before the next words.
        await sleep(2500);
        await say(member, target, "And now?");
        continue;
      }
      later.push(...conversation.events);
      if (conversation.run.status === "complete") {
        break;
      }
    }
    expect(later).toEqual((await read(member, target)).events.slice(events.length));
    expect(later[0]).toMatchObject({ kind: "question", text: "And now?" });
  });

  it("streams the text while the model writes it", async () => {
    const workspaceId = await team("slow-researcher");
    const drafts: Array<string> = [];
    const events = [];
    const question = "What is slow in " + workspaceId;
    // The model goes on once each part was seen, so none of them can be missed.
    const held = ["Thought 2.", "Thought 4.", "Thought 6."].map((until) => ({
      until,
      ...holdAfter(question, until),
    }));
    const target = await askNew(member, workspaceId, question);
    for await (const { conversation } of followRun(member, target)) {
      events.push(...conversation.events);
      const text = conversation.run.draft?.text;
      if (text && text !== drafts.at(-1) && drafts.push(text) === 3) {
        await stop(member, target);
      }
      for (const { until, release } of held) {
        if (text?.includes(until)) {
          release();
        }
      }
    }
    expect(drafts.length).toBeGreaterThanOrEqual(3);
    expect(drafts.filter((text, index) => !text.startsWith(drafts[index - 1] ?? ""))).toEqual([]);
    expect(events.at(-1)).toMatchObject({
      kind: "stopped",
      text: expect.stringContaining(drafts[2] ?? ""),
    });
  });

  it("ends the stream and the run when the person leaves the workspace", async () => {
    const workspaceId = await team("steps-100-every-150");
    const question = "Am I still here " + workspaceId;
    const [first, second] = ["step 1", "step 3"].map((step) => holdAfter(question, step));
    const target = await askNew(member, workspaceId, question);
    let updates = 0;
    for await (const _ of follow(member, target)) {
      updates += 1;
      first?.release();
      if (updates === 2) {
        await owner.ask(api.people.remove, { workspaceId, userId: member.id }, null);
        second?.release();
      }
    }
    await expect(outcome(member.call(api.conversations.read, target, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const { conversations, runs, log } = await stored(workspaceId);
    expect([conversations, runs, log]).toEqual([[], [], []]);
    await vi.waitFor(() => expect(jobsOf(target)).resolves.toMatchObject([{ state: "completed" }]));
    expect(requestsAbout(question).length).toBeLessThan(20);
  });
});

// One after the other, because each looks at what the API printed.
describe("asking when the database refuses", () => {
  it.each([
    ["conversation", "RAISE EXCEPTION 'refused'"],
    ["pgboss.job", "RAISE EXCEPTION 'refused'"],
    ["pgboss.job", "RETURN NULL"],
  ])(
    "saves the question and its job together or not at all when %s answers with %s",
    async (table, refuse) => {
      const printed = vi.spyOn(console, "error").mockImplementation(() => undefined);
      onTestFinished(() => {
        printed.mockRestore();
      });
      const workspaceId = await team("researcher");
      const asked = await askingHelper(member, workspaceId, "Together?");
      const name = "refuse_" + randomUUID().replaceAll("-", "");
      const holds =
        table === "conversation" ? "NEW.workspace_id::text" : "NEW.data->>'workspaceId'";
      // Deferred, a conversation is refused only when the transaction commits.
      const [kind, when] =
        table === "conversation"
          ? ["CONSTRAINT TRIGGER", "AFTER INSERT ON conversation DEFERRABLE INITIALLY DEFERRED"]
          : ["TRIGGER", "BEFORE INSERT ON pgboss.job"];
      await unrestricted(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF ${holds} = '${workspaceId}' THEN ${refuse}; END IF;
            RETURN NEW;
          END $$`);
        await tx.$executeRawUnsafe(
          `CREATE ${kind} ${name} ${when} FOR EACH ROW EXECUTE FUNCTION ${name}()`,
        );
      });
      const target = { workspaceId, conversationId: randomUUID() };
      const response = await member.call(api.conversations.ask, target, asked);
      await unrestricted((tx) => tx.$executeRawUnsafe(`DROP FUNCTION ${name} CASCADE`));

      expect(response.status).toBe(500);
      expect(printed).toHaveBeenCalledTimes(1);
      await expect(jobsOf(target)).resolves.toEqual([]);
      await expect(stored(workspaceId)).resolves.toMatchObject({ conversations: [], log: [] });
    },
  );
});

describe("access that ends between two steps", () => {
  it.each([["stops the run"], ["leaves the workspace"]])(
    "sends nothing more to the model when the person %s",
    async (what) => {
      const workspaceId = await team("steps-3");
      const question = "Is there a second request in " + workspaceId;
      const held = holdAfter(question, "step 1");
      const target = await askNew(member, workspaceId, question);
      await held.entered;
      await unrestricted(async (tx) => {
        await tx.$executeRaw`LOCK TABLE model_connection IN ACCESS EXCLUSIVE MODE`;
        held.release();
        await untilBlocked(tx);
        await (what === "stops the run"
          ? stop(member, target)
          : owner.ask(api.people.remove, { workspaceId, userId: member.id }, null));
      });
      await vi.waitFor(() =>
        expect(jobsOf(target)).resolves.toMatchObject([{ state: "completed" }]),
      );
      expect(requestsAbout(question)).toHaveLength(1);
    },
  );

  it("sends nothing more to a browser that signed out", async () => {
    const workspaceId = await team("steps-10-every-200");
    const question = "Who is watching " + workspaceId;
    const [first, second] = ["step 1", "step 3"].map((step) => holdAfter(question, step));
    const target = await askNew(member, workspaceId, question);
    const { email } = member;
    const returned = { ...member, ...browser(startApp()) };
    await returned.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    let updates = 0;
    for await (const _ of follow(returned, target)) {
      updates += 1;
      first?.release();
      if (updates === 2) {
        await returned.send("POST", "/api/auth/sign-out", {});
        second?.release();
      }
    }
    expect(updates).toBeLessThan(5);
    await stop(member, target);
  });
});

describe.concurrent("stopping", () => {
  it("cancels the request and keeps the text so far", async () => {
    const workspaceId = await team("slow-researcher");
    const question = "What takes so long in " + workspaceId;
    holdAfter(question, "Thought 2.");
    const target = await askNew(member, workspaceId, question);
    await untilDraft(member, target, "Thought 2.");

    const stopped = await stop(member, target);
    expect(stopped.run).toMatchObject({
      status: "stopped",
      reason: null,
      draft: null,
      used: { isAtLeast: true },
    });
    expect(stopped.events.at(-1)).toMatchObject({
      kind: "stopped",
      text: expect.stringMatching(/^Thought 1\. Thought 2\./u),
    });
    await vi.waitFor(() => {
      expect(requestsAbout(question).at(-1)?.isCancelled).toBe(true);
    });
    await expect(stop(member, target)).resolves.toEqual(stopped);
  });

  it("changes nothing once the answer is there", async () => {
    const workspaceId = await team("researcher");
    const target = await askNew(member, workspaceId, "Is it done?");
    const complete = await untilRun(member, target, "complete");
    await expect(stop(member, target)).resolves.toEqual(complete);
  });

  it("does not reach a follow-up when it arrives late", async () => {
    const workspaceId = await team("steps-1");
    const target = await askNew(member, workspaceId, "Is it done?");
    const { run } = await untilRun(member, target, "complete");
    const next = "And now, " + workspaceId;
    const held = holdAfter(next, "Done");
    await say(member, target, next);
    const late = await member.ask(api.runs.stop, target, { runId: run.id });
    expect(late.run.status).toMatch(/queued|running/u);
    held.release();
    expect((await untilRun(member, target, "complete")).earlier).toEqual([run]);
  });
});

/** The messages in the newest model request about this, without the instructions. */
const lastSent = (question: string) =>
  z
    .object({ messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })) })
    .parse(requestsAbout(question).at(-1)?.body)
    .messages.slice(1);

describe.concurrent("a follow-up", () => {
  it("gets what came before, and a new conversation gets none of it", async () => {
    const workspaceId = await team("researcher");
    const body = "The launch moved because of the supplier. Noor decided.";
    await addPage(owner, workspaceId, { title: "Launch plan", body });
    const [first, second] = [
      "Why did the launch move " + workspaceId.slice(0, 5),
      "Who decided that?",
    ];
    const target = await askNew(member, workspaceId, first);
    const { events, run } = await untilRun(member, target, "complete");

    const asked = await say(member, target, second);
    expect(asked).toMatchObject({ earlier: [run], run: { status: "queued", used: null } });
    expect(asked.events).toEqual([
      ...events,
      {
        position: events.length + 1,
        kind: "question",
        for: null,
        delegateTo: null,
        text: second,
        files: [],
        by: member.id,
        skills: [],
      },
    ]);
    const complete = await untilRun(member, target, "complete");
    expect(complete.events.slice(0, events.length)).toEqual(events);
    expect(complete.earlier).toEqual([run]);
    // The search for the longest word of the question finds the same page.
    expect(complete.run.used).toEqual({ usd: 0.000375, tokens: 75, isAtLeast: false });

    const sent = lastSent(first);
    const place = sent.findIndex(({ content }) => content === second);
    expect(sent[0]).toMatchObject({ role: "user", content: first });
    expect(sent.slice(1, place).map(({ role }) => role)).toEqual([
      "assistant",
      "tool",
      "assistant",
      "tool",
      "assistant",
    ]);
    expect(sent[place - 1]).toMatchObject({ content: expect.stringContaining(body) });

    const other = "Is this new " + workspaceId;
    await untilRun(member, await askNew(member, workspaceId, other), "complete");
    const { body: fresh } = requestsAbout(other)[0] ?? {};
    expect(JSON.stringify(fresh)).not.toMatch(/supplier|Who decided/u);
  });

  it("goes on from what a stopped run had written", async () => {
    const workspaceId = await team("slow-researcher");
    const first = "What takes so long in " + workspaceId;
    holdAfter(first, "Thought 2.");
    const target = await askNew(member, workspaceId, first);
    await untilDraft(member, target, "Thought 2.");
    const stopped = await stop(member, target);
    await say(member, target, "Shorter?");
    const { earlier } = await untilRun(member, target, "complete");
    expect(earlier).toEqual([stopped.run]);
    const sent = lastSent(first);
    const place = sent.findIndex(({ content }) => content === "Shorter?");
    expect(sent[place - 1]).toMatchObject({
      role: "assistant",
      content: expect.stringMatching(/^Thought 1\. Thought 2\./u),
    });
  });

  it("starts one run, also when it is sent twice or together with another", async () => {
    const workspaceId = await team("steps-0");
    const first = "First in " + workspaceId;
    const target = await askNew(member, workspaceId, first);
    await untilRun(member, target, "complete");
    const held = holdAfter(first, "Done");
    const id = randomUUID();
    await Promise.all([
      say(member, target, "Second?", id),
      say(member, target, "Second?", id),
      say(member, target, "Third?"),
    ]);
    await expect(
      outcome(
        member.call(api.conversations.say, target, { files: [], skills: [], id, text: "Fourth?" }),
      ),
    ).resolves.toEqual(problem(409, "already_created"));
    held.release();
    const complete = await untilRun(member, target, "complete");
    await expect(say(member, target, "Second?", id)).resolves.toEqual(complete);
    const said = complete.events.filter(({ kind }) => kind !== "step");
    expect(said.map(({ kind }) => kind)).toEqual(["question", "question", "message"]);
    expect((await stored(workspaceId)).runs).toHaveLength(2);
    await expect(jobsOf(target)).resolves.toHaveLength(2);
  });

  it("is answered when it is sent at the moment the answer completes", async () => {
    const workspaceId = await team("steps-0");
    const first = "Is it ready in " + workspaceId;
    const held = holdAfter(first, "Done");
    const target = await askNew(member, workspaceId, first);
    await held.entered;
    const id = randomUUID();
    // The worker waits to save the answer, and both tries wait behind it.
    const sending = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM run WHERE workspace_id = ${workspaceId}::uuid FOR UPDATE`;
      held.release();
      await untilBlocked(tx);
      const tries = [1, 2].map(() => say(member, target, "One more thing", id));
      await sleep(300);
      return { tries };
    });
    await Promise.all(sending.tries);
    const { events } = await untilRun(member, target, "complete");
    const said = events.filter((event) => "text" in event && event.text === "One more thing");
    expect(said).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "Done after 0 steps." });
    expect(lastSent(first).at(-1)).toMatchObject({ role: "user", content: "One more thing" });
  });

  it("takes many at the same moment", async () => {
    const workspaceId = await team("steps-0-every-100");
    const target = await askNew(member, workspaceId, "Who is first?");
    await untilRun(member, target, "complete");
    const texts = Array.from({ length: 40 }, (_, index) => `Me, ${index}`);
    await Promise.all(
      texts.map(async (text, index) => {
        await sleep((index % 10) * 2 + Math.floor(index / 10) * 400);
        await say(member, target, text);
      }),
    );
    const { events } = await untilRun(member, target, "complete");
    const said = events.flatMap((event) => ("text" in event ? [event.text] : []));
    expect(texts.map((text) => said.filter((it) => it === text).length)).toEqual(
      texts.map(() => 1),
    );
  });

  it("needs a model, and changes nothing without one", async () => {
    const workspaceId = await team("researcher");
    const target = await askNew(member, workspaceId, "Is there a model?");
    const complete = await untilRun(member, target, "complete");
    const { connections } = await owner.ask(api.models.readSettings, { workspaceId }, null);
    await owner.ask(
      api.models.removeConnection,
      { workspaceId, connectionId: connections[0]?.id ?? "" },
      null,
    );
    const input = { files: [], skills: [], id: randomUUID(), text: "And now?" };
    await expect(outcome(member.call(api.conversations.say, target, input))).resolves.toEqual(
      problem(409, "model_removed"),
    );
    await expect(read(member, target)).resolves.toEqual({ ...complete, model: null });
  });

  it("tells a browser that missed the end of the first run how it ended", async () => {
    const workspaceId = await team("steps-2-every-200");
    const target = await askNew(member, workspaceId, "Who missed it?");
    const { events, run } = await untilRun(member, target, "complete");
    await say(member, target, "And this?");
    const updates = [];
    for await (const { conversation } of followRun(member, target, "2")) {
      updates.push(conversation);
    }
    expect(updates[0]?.earlier).toEqual([run]);
    expect(updates[0]?.events.slice(0, 2)).toEqual(events.slice(2));
    expect(updates.at(-1)).toMatchObject({ earlier: [run], run: { status: "complete" } });
  });
});

const list = async (asker: Person, workspaceId: string, after: ConversationList["next"] = null) =>
  asker.ask(
    api.threads.list,
    { workspaceId },
    { agentId: await helperOf(asker, workspaceId), place: "active", after },
  );

describe.concurrent("the list of conversations", () => {
  it("has the newest activity first, with the first question and the status", async () => {
    const workspaceId = await team("steps-0");
    await expect(list(member, workspaceId)).resolves.toEqual({
      conversations: [],
      counts: { active: 0, snoozed: 0, settled: 0 },
      next: null,
    });
    const long = "Why? " + "x".repeat(300);
    const one = await askNew(member, workspaceId, long);
    await untilRun(member, one, "complete");
    await pickModel(owner, workspaceId, "quotes-and-fails");
    const two = await askNew(member, workspaceId, "Two?");
    await untilRun(member, two, "paused");
    const at = expect.any(String);
    const mine = {
      agent: { id: expect.any(String), name: "Helper", face: "🤖" },
      title: null,
      issueNumber: null,
      sales: null,
      routine: null,
      returns: [],
      shared: false,
      starter: "Member",
      device: null,
      waitsForDevice: false,
      isYours: true,
      owners: [{ userId: member.id, name: "Member" }],
      isWaiting: false,
      at,
      place: { kind: "active" },
      revision: expect.any(Number),
    };
    const second = {
      id: two.conversationId,
      question: "Two?",
      status: "paused",
      model: "quotes-and-fails",
      ...mine,
    };
    const first = {
      id: one.conversationId,
      question: long.slice(0, 200),
      model: "steps-0",
      ...mine,
    };
    await expect(list(member, workspaceId)).resolves.toEqual({
      conversations: [second, { ...first, status: "complete" }],
      counts: { active: 2, snoozed: 0, settled: 0 },
      next: null,
    });

    await pickModel(owner, workspaceId, "silent");
    await say(member, one, "And then?");
    const { conversations } = await list(member, workspaceId);
    expect(conversations).toEqual([
      { ...first, status: expect.stringMatching(/^(?:queued|running)$/u) },
      second,
    ]);
  });

  it("comes in pages", async () => {
    const workspaceId = await team("steps-0");
    const targets = await Promise.all(
      Array.from({ length: 23 }, (_, index) => askNew(member, workspaceId, `Question ${index}`)),
    );
    await Promise.all(targets.map((target) => untilRun(member, target, "complete")));
    const first = await list(member, workspaceId);
    const second = await list(member, workspaceId, first.next);
    expect([first.conversations.length, second.conversations.length]).toEqual([20, 3]);
    expect(second.next).toBeNull();
    const all = [...first.conversations, ...second.conversations];
    expect(new Set(all.map(({ id }) => id))).toEqual(
      new Set(targets.map(({ conversationId }) => conversationId)),
    );
    const times = all.map(({ at }) => at);
    expect(times).toEqual(times.toSorted().toReversed());
  });

  it("has only what the person asked in this workspace", async () => {
    const [workspaceId, other] = [await team("steps-0"), await team("steps-0")];
    const own = await askNew(owner, workspaceId, "Mine?");
    await askNew(member, workspaceId, "Secret?");
    await askNew(owner, other, "Elsewhere?");
    const { conversations } = await list(owner, workspaceId);
    expect(conversations.map(({ id }) => id)).toEqual([own.conversationId]);
  });
});

describe.concurrent("a worker that lost its run", () => {
  it("cannot take it back with a job that reached it late", async () => {
    const workspaceId = await team("steps-1");
    const question = "Who has " + workspaceId;
    const held = holdAfter(question, "step 1");
    const target = await askNew(member, workspaceId, question);
    await held.entered;
    const late = "late " + target.conversationId;
    await unrestricted(
      (tx) => tx.$executeRaw`
        INSERT INTO pgboss.job (name, data, policy, singleton_key)
        SELECT name, data, policy, ${late} FROM pgboss.job
        WHERE singleton_key LIKE ${"%" + target.conversationId}`,
    );
    await vi.waitFor(
      async () => {
        const states = (await jobsOf(target)).map(({ state }) => state);
        expect(states.toSorted()).toEqual(["active", "completed"]);
      },
      { timeout: 30_000 },
    );
    expect((await stored(workspaceId)).runs).toMatchObject([{ status: "running", claim: 1 }]);
    await stop(member, target);
  });

  it.each([
    ["another worker took it", { claim: { increment: 1 } }],
    ["the person stopped it", { status: "stopped" as const }],
  ])("cannot save its step after %s", async (_, data) => {
    const workspaceId = await team("steps-1");
    const question = "Who writes in " + workspaceId;
    const held = holdAfter(question, "step 1");
    const target = await askNew(member, workspaceId, question);
    await held.entered;
    const before = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM run WHERE workspace_id = ${workspaceId}::uuid FOR UPDATE`;
      held.release();
      await untilBlocked(tx);
      await tx.run.updateMany({ where: { workspaceId }, data });
      return tx.event.count({ where: { workspaceId } });
    });
    await vi.waitFor(() => expect(jobsOf(target)).resolves.toMatchObject([{ state: "completed" }]));
    expect((await read(member, target)).events).toHaveLength(before);
  });
});

it.concurrent("keeps what a model says without the characters PostgreSQL cannot store", async () => {
  const workspaceId = await team("sends-nul");
  const target = await askNew(member, workspaceId, "What is NUL?");
  const { events } = await untilRun(member, target, "complete");
  expect(events.at(-1)).toMatchObject({ kind: "step", text: "Done." });
});

describe.concurrent("a run that cannot go on", () => {
  it.each([
    ["never answers", "silent", ""],
    ["falls silent", "stalls", "Let me see"],
    ["ends without a word", "says-nothing", ""],
    ["runs out of room", "ends-with-length", "The launch date is"],
    ["breaks off with an error", "ends-with-error", "The launch date is"],
  ])("pauses when the model %s, and keeps what there is", async (_, model, text) => {
    const workspaceId = await team(model);
    const target = await askNew(member, workspaceId, "Hello?");
    const { events, run } = await untilRun(member, target, "paused");
    expect(events).toHaveLength(1);
    expect(run).toMatchObject({ reason: "model_failed" });
    expect(run.draft?.text ?? "").toBe(text);
  });

  it("pauses when the model never stops writing", async () => {
    const workspaceId = await team("never-ends");
    const target = await askNew(member, workspaceId, "Will this end?");
    const { run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("model_failed");
    // The model would have sent 2.4 million characters.
    expect(run.draft?.text.length).toBeLessThan(600_000);
  });
});

it("deletes a workspace with everything in it, and nothing of another one", async () => {
  const [workspaceId, other] = [await found(owner), await found(owner, "Other")];
  await join(owner, workspaceId, member);
  await invite(owner, workspaceId, newEmail());
  const token = await inviteToken(owner, workspaceId, newEmail());
  const parent = await addPage(member, workspaceId);
  const roleId = randomUUID();
  await owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [member.id] },
  );
  await addPage(owner, workspaceId, {
    parentId: parent.id,
    access: { kind: "selected", readerIds: [member.id], roleIds: [roleId] },
  });
  const model = await pickModel(owner, workspaceId, "teammate");
  await setBudget(owner, workspaceId, { unit: "usd", amount: 5 });
  const agentId = randomUUID();
  const { skillId } = await addSkill(owner, workspaceId, "payroll", { files: { "a.md": "A" } });
  await owner.ask(
    api.agents.create,
    { workspaceId, agentId },
    {
      skillIds: [skillId],
      name: "Finance",
      face: "🧮",
      instructions: "Prepare payroll.",
      model,
      access: { kind: "private" },
    },
  );
  await owner.ask(api.agents.share, { workspaceId, agentId }, { userIds: [member.id] });
  const note = { text: "Likes short answers", baseRevision: 0 };
  await member.ask(api.agents.saveNote, { workspaceId, agentId }, note);
  const question =
    'Calls: [{"name":"delegate","input":{"tasks":[{"title":"Check","task":"Check."}]}}]';
  await untilRun(member, await askNew(member, workspaceId, question, agentId), "complete");
  const delegate = { workspaceId, agentId, tool: "delegate" };
  await owner.ask(api.agentTools.set, delegate, { rule: "ask", base: "on" });
  const asks = await askNew(member, workspaceId, question, agentId);
  await untilRun(member, asks, "complete");
  for (const { id: requestId } of (await read(member, asks)).requests) {
    const always = { decision: "allow", allowance: "always" } as const;
    await member.ask(api.requests.decide, { workspaceId, requestId }, always);
  }
  await untilRun(member, asks, "complete");
  const file = await member.upload(workspaceId, "wages.csv", "1");
  const sent = await askNew(member, workspaceId, "Who?", agentId, [], [file.id]);
  await untilRun(member, sent, "complete");
  // This one waits to be sent.
  await member.upload(workspaceId, "draft.csv", "1");
  await member.ask(api.computers.wake, { workspaceId, agentId }, null);
  const helpdesk = { workspaceId, agentId: randomUUID() };
  await owner.ask(api.agents.create, helpdesk, {
    skillIds: [],
    name: "Helpdesk",
    face: "🛟",
    instructions: "Help.",
    model,
    access: { kind: "public", reads: [], edits: [] },
  });
  const thread = { workspaceId, conversationId: randomUUID() };
  const words = {
    agentId: helpdesk.agentId,
    shared: true,
    question: "Who? Continue.",
    files: [],
    skills: [],
  };
  await member.ask(api.conversations.ask, thread, words);
  await untilRun(member, thread, "complete");
  const { revision: base } = await member.ask(api.threads.read, thread, null);
  await member.ask(api.threads.organize, thread, { action: "settle", base });
  const routineId = await addRoutine(member, helpdesk);
  await member.ask(endpoints.startRoutine, { workspaceId, routineId }, { runId: randomUUID() });
  await untilLast(member, helpdesk, routineId, "done");
  await owner.ask(
    api.skills.install,
    { workspaceId },
    {
      from: upload(pluginFiles("post", { stamps: "Go" }, ["mailbox"])),
      audience: { kind: "team" },
      skills: [{ path: "skills/stamps", id: randomUUID(), base: null }],
      servers: [{ name: "mailbox", base: null }],
    },
  );
  for (const place of [workspaceId, other]) {
    const label = { id: randomUUID(), name: "Wages" };
    await owner.ask(api.labels.create, { workspaceId: place }, label);
    await owner.ask(api.views.create, { workspaceId: place }, newView());
    const issue = {
      title: "Pay Jay",
      body: "",
      status: "todo" as const,
      priority: "none" as const,
      assigneeId: null,
      dueOn: null,
      labelIds: [label.id],
      assignment: null,
      dealId: null,
      companyId: null,
    };
    const { number } = await owner.ask(
      api.issues.create,
      { workspaceId: place },
      { ...issue, id: randomUUID(), parent: null },
    );
    await owner.ask(
      api.issues.create,
      { workspaceId: place },
      { ...issue, id: randomUUID(), parent: number },
    );
    await owner.ask(
      api.issues.change,
      { workspaceId: place, number: String(number) },
      { property: "priority", from: "none", to: "high" },
    );
    await owner.ask(
      api.issues.comment,
      { workspaceId: place, number: String(number) },
      { id: randomUUID(), parentId: null, body: "Paid?" },
    );
    const plan = {
      name: "Pay everyone",
      summary: null,
      leadId: null,
      status: "in_progress" as const,
      startOn: null,
      targetOn: null,
      dealId: null,
      companyId: null,
    };
    const { id: projectId } = await owner.ask(
      api.projects.create,
      { workspaceId: place },
      { ...plan, id: randomUUID() },
    );
    const { id: objectiveId } = await owner.ask(
      api.objectives.create,
      { workspaceId: place },
      { ...plan, id: randomUUID() },
    );
    await owner.ask(
      api.objectives.change,
      { workspaceId: place, objectiveId },
      { property: "project", projectId, isServed: true },
    );
    await owner.ask(
      api.projects.postUpdate,
      { workspaceId: place, projectId },
      { id: randomUUID(), health: "at_risk", body: "We wait." },
    );
    const companyId = randomUUID();
    const { id: contactId } = await owner.ask(
      api.contacts.create,
      { workspaceId: place },
      {
        id: randomUUID(),
        name: "Ren Ito",
        role: null,
        company: { kind: "new", id: companyId, name: "Northstar" },
        emails: ["ren@northstar.example"],
        phone: null,
        link: null,
        ownerId: owner.id,
        doNotContact: false,
      },
    );
    await owner.ask(
      api.companies.change,
      { workspaceId: place, companyId },
      { property: "mainContact", from: null, to: contactId },
    );
    await owner.ask(
      api.companies.change,
      { workspaceId: place, companyId },
      { property: "label", labelId: label.id, isOn: true },
    );
    const { stages } = await owner.ask(api.deals.list, { workspaceId: place }, null);
    const dealId = randomUUID();
    const [fieldId, choiceId] = [randomUUID(), randomUUID()];
    await owner.ask(
      api.salesFields.changeSettings,
      { workspaceId: place },
      {
        change: "addField",
        id: fieldId,
        kind: "deal",
        name: "Type of work",
        type: "choice",
        choices: [{ id: choiceId, name: "App" }],
      },
    );
    await owner.ask(
      api.deals.create,
      { workspaceId: place },
      {
        id: dealId,
        name: "Payroll",
        description: "",
        companyId,
        stageId: stages[0]!.id,
        ownerId: owner.id,
        once: 1_200_000,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [contactId],
        labelIds: [label.id],
      },
    );
    await owner.ask(
      api.deals.change,
      { workspaceId: place, dealId },
      { property: "field", fieldId, from: null, to: choiceId },
    );
    await owner.ask(
      api.devices.allow,
      { workspaceId: place },
      { ...(await askingComputer()), userId: owner.id },
    );
  }
  await setPersonBudget(owner, workspaceId, member, { unit: "usd", amount: 20 });
  await addPage(owner, other);
  const untouched = await stored(other);
  const before = Object.entries(await stored(workspaceId));
  expect(before.filter(([, rows]) => !rows || (Array.isArray(rows) && !rows.length))).toEqual([]);

  await owner.ask(api.workspaces.delete, { workspaceId }, null);
  const after = Object.entries(await stored(workspaceId));
  expect(after.filter(([, rows]) => rows && !(Array.isArray(rows) && !rows.length))).toEqual([]);
  await expect(stored(other)).resolves.toEqual(untouched);

  const gone = problem(404, "not_found");
  await expect(outcome(member.call(api.workspaces.read, { workspaceId }, null))).resolves.toEqual(
    gone,
  );
  await expect(
    outcome(member.call(api.accounts.previewInvitation, {}, { workspaceId, token })),
  ).resolves.toEqual(gone);
  // Repeating it after a lost answer changes nothing.
  await expect(outcome(owner.call(api.workspaces.delete, { workspaceId }, null))).resolves.toEqual(
    gone,
  );
});
