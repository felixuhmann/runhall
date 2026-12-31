import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { ChangeStart, CreateRoutineInput, Routine, When } from "@company/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { closeRuntime, createRuntime } from "../src/app/create-runtime.ts";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import { lookOnce } from "../src/modules/routines/looks.service.ts";
import {
  addIssue,
  holdAnswer,
  options,
  outcome,
  person,
  read,
  requestsAbout,
  say,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  addFor,
  changeTo,
  comeDue,
  connectMail,
  doing,
  FRIDAY,
  loseModel,
  office,
  question,
  remove,
  routineOf,
  save,
  saved,
  tell,
  troubleOf,
  untilLast,
  untilRuns,
} from "./routines.ts";
import type { Office, ToolCall } from "./routines.ts";

const runtime = createRuntime(options);
afterAll(() => closeRuntime(runtime));
beforeAll(async () => {
  await work();
  await work();
});
const never = new AbortController().signal;

const email = (id: string, subject = "Invoice", from = "Ada") => ({ id, from, subject });

/** An agent with a mailbox, in which there is one email. */
async function postOffice() {
  const at = await office();
  const { server, fill, sent } = await connectMail(at.mira, at);
  const mailbox = fill(email("mail-1"));
  const [tool, sending] = [aliasOf(server.serverId, "read"), aliasOf(server.serverId, "send")];
  const watching = (every = 15, input: ChangeStart["input"] = { subject: "Invoice" }) => ({
    on: "change" as const,
    tool,
    input,
    every,
  });
  const comes = (id: string, subject?: string) => {
    mailbox.messages.unshift(email(id, subject));
  };
  return { ...at, server, sent, mailbox, tool, sending, watching, comes };
}
type PostOffice = Awaited<ReturnType<typeof postOffice>>;

const watches = (routineId: string) =>
  unrestricted((tx) => tx.routineWatch.findMany({ where: { routineId } }));

/** The time of its next look comes. No worker knows of that, so each look is one of this process. */
async function comeToLook(at: Pick<Office, "workspaceId">, routineId: string) {
  for (const { start, nextAt } of await watches(routineId)) {
    const target = { workspaceId: at.workspaceId, routineId, start };
    await expect(lookOnce(runtime, target, never, nextAt)).resolves.toBe(true);
  }
  return watches(routineId);
}

/** What the model heard first in each run of this routine, the oldest first. */
async function heard(at: Office, routine: Routine) {
  const words = routine.runs.toReversed().map(async ({ id }) => {
    const event = await unrestricted((tx) =>
      tx.event.findFirstOrThrow({
        where: { workspaceId: at.workspaceId, runId: id, kind: "routine" },
      }),
    );
    return JSON.stringify(event.content);
  });
  return Promise.all(words);
}
const settled = async (who: Person, at: Office, id: string, count: number) => {
  await untilRuns(
    who,
    at,
    id,
    Array.from({ length: count }, () => "done" as const),
  );
  return routineOf(who, at, id);
};
const refusal = async (at: PostOffice, when: object, more: object = {}) => {
  const [change] = await tell(at.mira, at, [
    save({ name: "Mail", instruction: "Look.", when: [when], ...more }),
  ]);
  expect(change).toMatchObject({ routine: null });
  return change?.text ?? "";
};

describe.concurrent("a routine that waits for something new", () => {
  it("asks no model while the mailbox stays the same, and runs once for a new email", async () => {
    const at = await postOffice();
    const words = `Sort ${randomUUID()}.`;
    const id = await addFor(at.mira, at, [at.watching()], { instruction: words });
    // Saving looks twice, and one request of a person had those words.
    expect(at.sent()).toBe(2);
    const asked = requestsAbout(words).length;
    await comeToLook(at, id);
    await comeToLook(at, id);
    expect(at.sent()).toBe(4);
    expect(requestsAbout(words)).toHaveLength(asked);
    await expect(saved(id)).resolves.toEqual([]);

    at.comes("mail-2", "Salary of Ada");
    await comeToLook(at, id);
    const routine = await settled(at.mira, at, id, 1);
    expect(routine.runs).toMatchObject([{ startedBy: "change", news: 1, happened: null }]);
    const requests = requestsAbout(words).slice(asked);
    expect(requests).toHaveLength(1);
    const request = JSON.stringify(requests[0]?.body);
    expect(request).toContain("mail-2");
    expect(request).not.toContain("mail-1");
    await comeToLook(at, id);
    await expect(saved(id)).resolves.toHaveLength(1);

    // What was read is only in the thread of the run, and there only for its agent.
    const thread = await read(at.mira, {
      workspaceId: at.workspaceId,
      conversationId: routine.runs[0]?.conversationId ?? "",
    });
    expect(thread.events[0]).toMatchObject({ kind: "routine", startedBy: "change", news: 1 });
    const { workspaceId } = at;
    const shown = JSON.stringify([
      routine,
      thread.events[0],
      await at.mira.ask(api.routines.list, { workspaceId }, null),
      await at.mira.ask(api.inbox.list, { workspaceId }, null),
      await watches(id),
    ]);
    expect(shown).not.toMatch(/Salary|mail-2/u);
  });

  it("says how people know the tool, and that it looks every so often", async () => {
    const at = await postOffice();
    const [change] = await tell(at.mira, at, [
      save({ name: "Mail", instruction: "Look.", when: [at.watching(60)] }),
    ]);
    expect(change?.text).toContain("When Mail · read shows something new, every hour");
    expect(change?.text).toContain("counts as seen");
    const routine = await routineOf(at.mira, at, change?.routine?.id ?? "");
    expect(routine).toMatchObject({
      state: "on",
      nextAt: null,
      when: [{ on: "change", name: "Mail · read", input: { subject: "Invoice" }, every: 60 }],
    });
  });

  it("offers what can be watched, and what it is asked, to whoever can use the agent", async () => {
    const at = await postOffice();
    const list = (who: Person) => who.ask(api.routines.listWatchable, at.agentOf(), null);
    const subject = {
      name: "subject",
      title: "Subject",
      about: "The subject of the email to the customer.",
      kind: "text",
      choices: [],
      isRequired: true,
    };
    await expect(list(at.jay)).resolves.toEqual([
      { tool: at.tool, name: "Mail · read", fields: [subject] },
    ]);
    const target = { ...at.agentOf(), tool: at.tool };
    await at.mira.ask(api.agentTools.set, target, { rule: "ask", base: "on" });
    await expect(list(at.jay)).resolves.toEqual([]);
    const stranger = await person();
    const { status } = await stranger.call(api.routines.listWatchable, at.agentOf(), null);
    expect(status).toBe(404);
  });

  it("is not saved with a tool that writes, asks first, fails or never says the same twice", async () => {
    const at = await postOffice();
    await expect(refusal(at, { ...at.watching(), tool: at.sending })).resolves.toMatch(
      /only reads/u,
    );
    await expect(refusal(at, { ...at.watching(), tool: "create_issue" })).resolves.toMatch(
      /cannot look with create_issue/u,
    );
    await expect(refusal(at, at.watching(15, {}))).resolves.toMatch(/subject/u);
    at.mailbox.answer = "clock";
    await expect(refusal(at, at.watching())).resolves.toMatch(/differ.*asked/u);
    at.mailbox.answer = "refuse";
    // Its agent may read what the server says.
    await expect(refusal(at, at.watching())).resolves.toMatch(/Ada Secret.*Nothing was saved/u);
    await expect(
      at.mira.ask(api.routines.list, { workspaceId: at.workspaceId }, null),
    ).resolves.toEqual([]);
    expect(at.sent()).toBe(3);
  });

  it("is saved in the form by the same rules, and says there nothing that the server said", async () => {
    const at = await postOffice();
    const place = { workspaceId: at.workspaceId };
    const input = (every?: number, asked?: Record<string, string>): CreateRoutineInput => ({
      id: randomUUID(),
      agentId: at.agentId,
      name: "Mail",
      instruction: "Look.",
      // Only the server says how people know the tool.
      when: [{ ...at.watching(every, asked), name: "Someone’s name" }],
      isShared: true,
      runsLeft: null,
      computer: null,
      alsoHear: [],
    });
    const wanted = input();
    const refusedWith = async (body: CreateRoutineInput) => {
      const [status, text] = await outcome(at.jay.call(api.routines.create, place, body));
      expect([status, text]).toEqual([422, expect.stringContaining('"field":"when"')]);
      expect(text).not.toMatch(/Ada|Secret|asked/u);
      return text;
    };
    at.mailbox.answer = "refuse";
    await expect(refusedWith(wanted)).resolves.toContain("The server refused to answer.");
    at.mailbox.answer = "clock";
    await expect(refusedWith(wanted)).resolves.toContain("Two looks in a row differ");
    at.mailbox.answer = "ok";
    await expect(refusedWith(input(15, {}))).resolves.toContain("subject");

    const asked = at.sent();
    const added = await at.jay.ask(api.routines.create, place, wanted);
    expect(added).toMatchObject({ when: [{ name: "Mail · read" }], state: "on", nextAt: null });
    await at.jay.ask(api.routines.create, place, wanted);
    expect(at.sent()).toBe(asked + 2);

    // Another interval looks at the same thing, so what it saw stays and nobody asks the server.
    const target = { ...place, routineId: added.id };
    const save = (when: Array<When>, revision: number) =>
      at.jay.ask(api.routines.edit, target, { revision, changes: { when } });
    const [before] = await watches(added.id);
    const rarer = await save(input(60).when, added.revision);
    expect(rarer.when).toMatchObject([{ name: "Mail · read", every: 60 }]);
    expect(at.sent()).toBe(asked + 2);
    await expect(watches(added.id)).resolves.toMatchObject([{ seen: before?.seen }]);
    await comeToLook(at, added.id);
    at.comes("mail-2");
    await comeToLook(at, added.id);
    const { revision } = await settled(at.jay, at, added.id, 1);

    // One that no longer looks forgets what it saw.
    await save([FRIDAY], revision);
    await expect(watches(added.id)).resolves.toEqual([]);
  });

  it("looks with a tool of Runhall too", async () => {
    const at = await postOffice();
    await addIssue(at.jay, at.workspaceId, { title: "Red door" });
    const id = await addFor(at.mira, at, [
      { on: "change", tool: "find_issues", input: {}, every: 15 },
    ]);
    await addIssue(at.jay, at.workspaceId, { title: "Blue door" });
    await comeToLook(at, id);
    const routine = await settled(at.mira, at, id, 1);
    const [event] = await heard(at, routine);
    expect(event).toContain("Blue door");
    expect(event).not.toContain("Red door");
  });
});

describe.concurrent("nothing is lost and nothing comes twice", () => {
  it("waits while its run works, and then tells all that came meanwhile", async () => {
    const at = await postOffice();
    const words = `Work ${randomUUID()}.`;
    const id = await addFor(at.mira, at, [at.watching()], { instruction: words });
    const free = holdAnswer(words);
    at.comes("mail-2");
    await comeToLook(at, id);
    await untilLast(at.mira, at, id, "working");
    at.comes("mail-3");
    const asked = at.sent();
    await comeToLook(at, id);
    expect(at.sent()).toBe(asked);
    at.comes("mail-4");
    free.release();
    await settled(at.mira, at, id, 1);
    await comeToLook(at, id);
    const [, second] = await heard(at, await settled(at.mira, at, id, 2));
    expect(second).toMatch(/mail-4.*mail-3/u);
    expect(second).not.toContain("mail-2");
  });

  it("runs beside one that waits for an answer, which stays", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching(), FRIDAY], {
      instruction: doing(question),
    });
    for (const mail of ["mail-2", "mail-3"]) {
      at.comes(mail);
      await comeToLook(at, id);
      await untilLast(at.mira, at, id, "waits");
    }
    await untilRuns(at.mira, at, id, ["waits", "waits"]);
    // The time makes room only for itself.
    await comeDue(id);
    await untilRuns(at.mira, at, id, ["waits", "waits", "waits"]);
    const { endsWithNext } = await routineOf(at.mira, at, id);
    expect(endsWithNext).toBe(false);
  });

  it("looks at nothing while it is paused, and tells once what came until someone resumes it", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching()]);
    await changeTo(at.mira, at, id, "pause");
    at.comes("mail-2");
    at.comes("mail-3");
    const asked = at.sent();
    const [watch] = await watches(id);
    await unrestricted((tx) =>
      tx.routineWatch.updateMany({ where: { routineId: id }, data: { nextAt: new Date(0) } }),
    );
    const target = { workspaceId: at.workspaceId, routineId: id, start: watch?.start ?? "" };
    await expect(runtime.database.clock.dueLooks(new Date(), [], 1000)).resolves.not.toContainEqual(
      expect.objectContaining({ routineId: id }),
    );
    await expect(lookOnce(runtime, target, never)).resolves.toBe(false);
    expect(at.sent()).toBe(asked);

    await changeTo(at.mira, at, id, "resume");
    // Its time is now, so a worker looks.
    const routine = await settled(at.mira, at, id, 1);
    expect(routine.runs).toMatchObject([{ news: 2 }]);
  });

  it("looks at nothing in Trash, once finished, or for a person who can no longer use its agent", async () => {
    const at = await postOffice();
    const [trashed, once] = [
      await addFor(at.mira, at, [at.watching()]),
      await addFor(at.mira, at, [at.watching(15, { subject: "Offer" })], { runs: 1 }),
    ];
    await remove(at.mira, at, trashed);
    at.comes("mail-2");
    await comeToLook(at, once);
    await expect(settled(at.mira, at, once, 1)).resolves.toMatchObject({
      state: "finished",
      runsLeft: 0,
    });
    const asked = at.sent();
    for (const routineId of [trashed, once]) {
      const [watch] = await watches(routineId);
      const { workspaceId } = at;
      const target = { workspaceId, routineId, start: watch?.start ?? "" };
      const later = new Date(Date.now() + 60 * 60_000);
      await expect(lookOnce(runtime, target, never, later)).resolves.toBe(false);
    }
    expect(at.sent()).toBe(asked);
  });

  it("starts one run when two workers look at the same time", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching()]);
    at.comes("mail-2");
    const [watch] = await watches(id);
    const target = { workspaceId: at.workspaceId, routineId: id, start: watch?.start ?? "" };
    const later = new Date(Date.now() + 60 * 60_000);
    const asked = at.sent();
    const did = await Promise.all(
      Array.from({ length: 4 }, () => lookOnce(runtime, target, never, later)),
    );
    expect(did.filter(Boolean)).toHaveLength(1);
    expect(at.sent()).toBe(asked + 1);
    await expect(settled(at.mira, at, id, 1)).resolves.toMatchObject({ runs: [{ news: 1 }] });
  });

  it("throws away a look that began before someone paused it or gave it another start", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching()]);
    const [watch] = await watches(id);
    at.comes("mail-2");
    const target = { workspaceId: at.workspaceId, routineId: id, start: watch?.start ?? "" };
    const later = new Date(Date.now() + 60 * 60_000);
    const reading = Promise.withResolvers<void>();
    const answered = Promise.withResolvers<void>();
    at.mailbox.before = async () => {
      reading.resolve();
      await answered.promise;
    };
    const looking = lookOnce(runtime, target, never, later);
    await reading.promise;
    await changeTo(at.mira, at, id, "pause");
    answered.resolve();
    await looking;
    await expect(saved(id)).resolves.toEqual([]);
    at.mailbox.before = null;
    await changeTo(at.mira, at, id, "resume");
    // Its time is now, so a worker looks.
    await settled(at.mira, at, id, 1);
  });

  it("keeps what it saw when only its instruction changes, and begins anew with another input", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching(60)]);
    const [first] = await watches(id);
    const asked = at.sent();
    at.comes("mail-2");
    const [change] = await tell(at.mira, at, [
      save({ routineId: id, instruction: "Look well.", when: [at.watching(30)] }),
    ]);
    expect(change?.text).not.toContain("counts as seen");
    // Known already, so a server that is away now stops nobody from changing the rest.
    expect(at.sent()).toBe(asked);
    const [kept] = await watches(id);
    expect(kept).toMatchObject({ start: first?.start, seen: first?.seen });
    expect(kept?.nextAt.getTime()).toBeLessThan(first?.nextAt.getTime() ?? 0);
    await tell(at.mira, at, [
      save({ routineId: id, when: [at.watching(30, { subject: "Offer" })] }),
    ]);
    await expect(watches(id)).resolves.toMatchObject([
      { start: expect.not.stringMatching(first?.start ?? "") },
    ]);
    await comeToLook(at, id);
    await expect(saved(id)).resolves.toEqual([]);
    await tell(at.mira, at, [save({ routineId: id, when: [FRIDAY] })]);
    await expect(watches(id)).resolves.toEqual([]);
  });
});

describe.concurrent("no loop", () => {
  it("does not start again for the email that its own run sent, and does for the reply", async () => {
    const at = await postOffice();
    at.mailbox.keepsSent = true;
    await at.mira.ask(
      api.agentTools.set,
      { ...at.agentOf(), tool: at.sending },
      { rule: "on", base: "ask" },
    );
    const id = await addFor(at.mira, at, [at.watching()]);
    // The thread that adds it would send one too.
    const call: ToolCall = { name: at.sending, input: { subject: "Thanks" } };
    await unrestricted((tx) =>
      tx.routine.updateMany({ where: { id }, data: { instruction: doing(call) } }),
    );
    at.comes("mail-2");
    await comeToLook(at, id);
    await settled(at.mira, at, id, 1);
    expect(at.mailbox.messages).toMatchObject([
      { from: "Cleo" },
      { id: "mail-2" },
      { id: "mail-1" },
    ]);
    await comeToLook(at, id);
    await comeToLook(at, id);
    await expect(saved(id)).resolves.toHaveLength(1);

    at.comes("mail-3", "Re: Thanks");
    await comeToLook(at, id);
    const [, second] = await heard(at, await settled(at.mira, at, id, 2));
    expect(second).toContain("mail-3");
    expect(second).not.toContain("sent-");
  });
});

describe.concurrent("never without a word", () => {
  it("tells of a server that is away only after five looks, and it goes away again", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching(120)]);
    at.mailbox.answer = "down";
    for (let count = 1; count <= 4; count += 1) {
      const [watch] = await comeToLook(at, id);
      expect(watch).toMatchObject({ failures: count, problem: null });
      expect((watch?.nextAt.getTime() ?? 0) - Date.now()).toBeLessThan(16 * 60_000);
    }
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    const [watch] = await comeToLook(at, id);
    expect((watch?.nextAt.getTime() ?? 0) - Date.now()).toBeGreaterThan(100 * 60_000);
    const trouble = [{ kind: "unavailable", cannotLook: true }];
    await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject(trouble);
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ state: "on", trouble });

    at.mailbox.answer = "ok";
    at.comes("mail-2");
    await comeToLook(at, id);
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    await settled(at.mira, at, id, 1);
  });

  it("tells at once that the account is signed out, and nothing that a server said", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching()]);
    at.mailbox.answer = "refuse";
    for (let count = 1; count <= 5; count += 1) {
      await comeToLook(at, id);
    }
    const [refused] = await troubleOf(at.mira, at, id);
    expect(refused).toMatchObject({
      cannotLook: true,
      reasons: [expect.stringMatching(/refused/u)],
    });
    expect(JSON.stringify([refused, await watches(id)])).not.toContain("Ada");

    at.mailbox.answer = "ok";
    await comeToLook(at, id);
    const { serverId, workspaceId } = at.server;
    const [account] = await unrestricted((tx) => tx.connection.findMany({ where: { serverId } }));
    await at.mira.ask(
      api.toolServers.changeAccount,
      { workspaceId, serverId },
      {
        owner: { kind: "workspace" },
        revision: account?.revision ?? "",
        action: { kind: "revoke" },
      },
    );
    await comeToLook(at, id);
    await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject([
      { kind: "unavailable", cannotLook: true, reasons: [expect.stringMatching(/Mail/u)] },
    ]);
  });

  it("pauses after runs that failed, and still tells afterwards what came meanwhile", async () => {
    const at = await postOffice();
    const id = await addFor(at.mira, at, [at.watching()]);
    await loseModel(at);
    for (let count = 2; count <= 6; count += 1) {
      at.comes(`mail-${count}`);
      await comeToLook(at, id);
      await untilLast(at.mira, at, id, "failed");
    }
    at.comes("mail-7");
    const asked = at.sent();
    await comeToLook(at, id);
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ state: "paused" });
    expect(at.sent()).toBe(asked);
    await changeTo(at.mira, at, id, "resume");
    // Its time is now, so a worker looks.
    await vi.waitFor(async () => expect(await saved(id)).toHaveLength(6));
  });

  it("does not hold up the clock while a server does not answer", async () => {
    const at = await postOffice();
    const slow = await addFor(at.mira, at, [at.watching()]);
    const timed = await addFor(at.mira, at, [FRIDAY]);
    at.mailbox.answer = "silent";
    await unrestricted((tx) =>
      tx.routineWatch.updateMany({ where: { routineId: slow }, data: { nextAt: new Date(0) } }),
    );
    const asked = at.sent();
    await vi.waitFor(() => expect(at.sent()).toBeGreaterThan(asked), { timeout: 30_000 });
    await comeDue(timed);
    await untilLast(at.mira, at, timed, "done");
    await expect(saved(slow)).resolves.toEqual([]);
  });
});

describe.concurrent("a routine that answers in its thread", () => {
  it("comes back there with what is new, and not while other work goes on", async () => {
    const at = await postOffice();
    const words = `Later ${randomUUID()}.`;
    const input = {
      name: "Mail",
      instruction: "Look.",
      when: [at.watching()],
      answersIn: "this_thread",
    };
    const target = { workspaceId: at.workspaceId, conversationId: randomUUID() };
    await at.mira.ask(api.conversations.ask, target, {
      files: [],
      skills: [],
      agentId: at.agentId,
      shared: false,
      question: `Please.\nCalls: ${JSON.stringify([save(input)])}`,
    });
    await untilRun(at.mira, target, "complete");
    const [{ id } = { id: "" }] = await at.mira.ask(
      api.routines.list,
      { workspaceId: at.workspaceId },
      null,
    );
    const free = holdAnswer(words);
    await say(at.mira, target, words);
    at.comes("mail-2");
    const asked = at.sent();
    await comeToLook(at, id);
    expect(at.sent()).toBe(asked);
    free.release();
    await untilRun(at.mira, target, "complete");
    await comeToLook(at, id);
    const { runs } = await settled(at.mira, at, id, 1);
    expect(runs).toMatchObject([{ conversationId: target.conversationId, news: 1 }]);
  });
});
