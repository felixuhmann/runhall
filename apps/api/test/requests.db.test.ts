import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  owner,
  jay,
  team,
  delegate,
  askPerson,
  MONTH,
  calls,
  cards,
  onlyCard,
  decide,
  allow,
  askAgain,
  untilSaid,
  made,
} from "./cards.ts";
import {
  holdAnswer,
  outcome,
  problem,
  read,
  requestsAbout,
  say,
  setBudget,
  stop,
  stored,
  untilRun,
  usedUp,
} from "./harness.ts";

it("asks with choices, and the next run has the answers under their questions", async () => {
  const { ask, workspaceId } = await team();
  const target = await ask(
    calls(askPerson(MONTH, { question: "For whom?", choices: [] })) + "\nShow tools",
  );
  const card = await onlyCard(target);
  expect(card).toMatchObject({ kind: "question", title: "2 questions", state: "open", by: null });
  await expect(
    jay.ask(api.requests.readContent, { workspaceId, requestId: card.id }, null),
  ).resolves.toEqual({
    kind: "questions",
    questions: [MONTH, { question: "For whom?", choices: [] }],
  });
  const answer = { decision: "answer", answers: ["May", "The board"] } as const;
  for (const wrong of [
    { decision: "answer" as const, answers: ["May"] },
    { decision: "decline" as const, reason: null },
  ]) {
    await expect(
      outcome(owner.call(api.requests.decide, { workspaceId, requestId: card.id }, wrong)),
    ).resolves.toEqual(problem(400, "invalid"));
  }
  await expect(
    decide(jay, target, card, { ...answer, answers: [...answer.answers] }),
  ).resolves.toMatchObject({
    state: "answered",
    by: { name: "Jay" },
    answers: ["May", "The board"],
  });
  const thread = await untilSaid(
    target,
    "Question: Which month?\nAnswer: May\nQuestion: For whom?\nAnswer: The board",
  );
  expect(thread.earlier).toHaveLength(1);
  expect(thread.events.find(({ kind }) => kind === "decided")).toMatchObject({
    requestId: card.id,
    runId: thread.run.id,
  });
  expect(thread.requests).toMatchObject([{ state: "answered" }]);
});

it("asks at most four questions with four choices each", async () => {
  const { ask } = await team();
  const months = ["May", "June", "July", "August"];
  const four = months.map((month) => ({ question: `How was ${month}?`, choices: months }));
  const one = { question: "Which month?", choices: months };
  for (const { questions, count } of [
    { questions: [...four, one], count: 0 },
    { questions: [{ ...one, choices: [...months, "September"] }], count: 0 },
    { questions: four, count: 1 },
  ]) {
    const target = await ask(calls(askPerson(...questions)) + "\nShow tools");
    const { events } = await untilRun(owner, target, "complete");
    await cards(target, count);
    const last = events.at(-1);
    expect(last?.kind === "step" && last.text).toMatch(count ? /on a card/u : /invalid/iu);
  }
});

it("closes an open question with a message to the agent, but no approval and not with a note", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const target = await ask(calls(askPerson(MONTH), delegate("Wait 100")));
  await cards(target, 2);
  await owner.ask(api.conversations.say, target, {
    skills: [],
    id: randomUUID(),
    text: "@Jay look",
    files: [],
    mention: { kind: "person", id: jay.id },
  });
  expect((await read(owner, target)).requests.map(({ state }) => state)).toEqual(["open", "open"]);
  await say(owner, target, "Take May.");
  const thread = await untilSaid(target, "I read your message.");
  expect(thread.requests.map(({ kind, state }) => [kind, state])).toEqual([
    ["question", "closed"],
    ["approval", "open"],
  ]);
  const [question] = thread.requests;
  await expect(
    decide(jay, target, { id: question?.id ?? "" }, { decision: "answer", answers: ["June"] }),
  ).resolves.toMatchObject({ state: "closed", answers: null });
  expect((await stored(workspaceId)).runs).toHaveLength(2);
  expect(JSON.stringify(requestsAbout("Take May.").at(-1)?.body)).toContain(
    "because a person wrote a message instead of answering the card. Read their message.",
  );
});

it("shows the exact call, keeps the card through a message, and makes the call once it is allowed", async () => {
  const { ask, setRule, create, workspaceId } = await team();
  await setRule("ask");
  const finance = await create("Finance");
  const target = await ask(calls(delegate("Wait 100 for the exact figures", finance)));
  const card = await onlyCard(target);
  expect(card).toMatchObject({ kind: "approval", title: "Hand over a task" });
  await expect(
    owner.ask(api.requests.readContent, { workspaceId, requestId: card.id }, null),
  ).resolves.toEqual({
    kind: "fields",
    fields: [{ name: "Figures · Finance", value: "Wait 100 for the exact figures" }],
  });
  await say(owner, target, "Are you there?");
  const waiting = await untilSaid(target, "I read your message.");
  expect(waiting.requests).toMatchObject([{ state: "open" }]);
  expect(waiting.tasks).toEqual([]);

  await expect(allow(jay, target, card)).resolves.toMatchObject({
    state: "allowed",
    by: { name: "Jay" },
    allowance: "once",
    isStillAllowed: false,
  });
  const done = await untilSaid(target, "Jay allowed call 1 in step 2 (delegate)");
  expect(done.tasks).toMatchObject([{ step: 2, title: "Figures", agent: { id: finance } }]);
  expect(done.requests).toMatchObject([
    { result: expect.stringContaining('Handed over "Figures" to Finance'), isDone: true },
  ]);
  const { log, requests } = await stored(workspaceId);
  expect(log.find(({ kind }) => kind === "task")?.content).toMatchObject({
    text: "Wait 100 for the exact figures",
  });
  const [figures] = delegate("Wait 100 for the exact figures", finance).input.tasks;
  expect(requests[0]?.input).toEqual({ tasks: [{ ...figures, files: [] }] });
});

it("says on the card and to the agent when what it wanted to use is gone by then", async () => {
  const { ask, setRule, create, workspaceId } = await team();
  await setRule("ask");
  const finance = await create("Finance");
  const target = await ask(calls(delegate("Wait 100", finance)));
  const card = await onlyCard(target);
  await owner.ask(api.agents.delete, { workspaceId, agentId: finance }, null);
  await allow(owner, target, card);
  const thread = await untilSaid(target, "but it did not run. You cannot use agent " + finance);
  expect(thread.tasks).toEqual([]);
  expect(thread.requests).toMatchObject([
    { state: "allowed", isDone: false, result: expect.stringContaining("Nothing was changed.") },
  ]);
});

it("changes nothing when it is declined, and gives the agent the reason", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")));
  const card = await onlyCard(target);
  await decide(jay, target, card, { decision: "decline", reason: "Do it yourself." });
  const thread = await untilSaid(target, "Jay did not allow call 1 in step 2 (delegate)");
  expect(JSON.stringify(thread.events.at(-1))).toContain("Do it yourself.");
  expect(thread.requests).toMatchObject([{ state: "declined", reason: "Do it yourself." }]);
  expect(thread.tasks).toEqual([]);
  expect(await made(workspaceId)).toEqual([]);
});

it("asks no more where it was allowed for the thread or always, until someone chooses Ask again", async () => {
  const { ask, setRule, workspaceId, agentId } = await team();
  await setRule("ask");
  const [here, there] = [
    await ask(calls(delegate("Wait 100"))),
    await ask(calls(delegate("Wait 100"))),
  ];
  const card = await onlyCard(here);
  await expect(allow(jay, here, card, "thread")).resolves.toMatchObject({ isStillAllowed: true });
  // A message that comes together with a report would be one message for the model.
  await untilSaid(here, "the work you handed over is done");
  await say(owner, here, calls(delegate("Wait 101")));
  await vi.waitFor(async () => expect((await read(owner, here)).tasks).toHaveLength(2), 15_000);
  expect((await read(owner, here)).requests).toHaveLength(1);
  const other = await onlyCard(there);

  await expect(askAgain(owner, here, card)).resolves.toMatchObject({ isStillAllowed: false });
  await vi.waitFor(
    async () => {
      const { tasks, run } = await read(owner, here);
      expect(tasks.filter((it) => it.open)).toEqual([]);
      expect(run.status).toBe("complete");
    },
    { timeout: 15_000, interval: 100 },
  );
  await say(owner, here, calls(delegate("Wait 102")));
  await vi.waitFor(async () => expect((await read(owner, here)).requests).toHaveLength(2), 15_000);

  await expect(allow(jay, there, other, "always")).resolves.toMatchObject({ isStillAllowed: true });
  const third = await ask(calls(delegate("Wait 103")));
  await vi.waitFor(async () => expect((await read(owner, third)).tasks).toHaveLength(1), 15_000);
  expect((await read(owner, third)).requests).toEqual([]);
  await askAgain(jay, there, other);
  await onlyCard(await ask(calls(delegate("Wait 104"))));
  const agent = await owner.ask(api.agents.read, { workspaceId, agentId }, null);
  expect(agent.newest.number).toBe(1);
});

it("keeps Always in a private agent to the person who chose it", async () => {
  const { ask, setRule, create, workspaceId } = await team();
  const helper = await create("Helper", { kind: "private" });
  await owner.ask(api.agents.share, { workspaceId, agentId: helper }, { userIds: [jay.id] });
  await setRule("ask", "on", helper);
  const mine = await ask(calls(delegate("Wait 100")), helper, jay, false);
  const card = await onlyCard(mine, jay);
  await expect(
    outcome(owner.call(api.requests.readContent, { workspaceId, requestId: card.id }, null)),
  ).resolves.toEqual(problem(404, "not_found"));
  await expect(
    outcome(
      owner.call(
        api.requests.decide,
        { workspaceId, requestId: card.id },
        { decision: "decline", reason: null },
      ),
    ),
  ).resolves.toEqual(problem(404, "not_found"));
  await allow(jay, mine, card, "always");
  const again = await ask(calls(delegate("Wait 100")), helper, jay, false);
  await vi.waitFor(async () => expect((await read(jay, again)).tasks).toHaveLength(1), 15_000);
  await onlyCard(await ask(calls(delegate("Wait 100")), helper, owner, false));
  const tool = (await owner.ask(api.agentTools.list, { workspaceId, agentId: helper }, null)).find(
    (it) => it.tool === "delegate",
  );
  expect(tool).toMatchObject({
    rule: "ask",
    set: { by: "Mira" },
    grants: [{ by: "Jay", scope: "person" }],
  });
  await setRule("ask", "ask", helper);
  await expect(read(jay, mine)).resolves.toMatchObject({ requests: [{ isStillAllowed: false }] });
  await onlyCard(await ask(calls(delegate("Wait 100")), helper, jay, false), jay);
});

it("shows the card of a task where the work began, to someone who cannot open the task", async () => {
  const { ask, create, setRule, workspaceId } = await team();
  const roleId = randomUUID();
  await owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name: "Legal", unrestricted: false, memberIds: [] },
  );
  const reads = { kind: "public", reads: [roleId], edits: [] } as const;
  const [boss, legal] = [
    await create("Boss"),
    await create("Lawyer", { ...reads, reads: [roleId], edits: [] }),
  ];
  // Only an agent that reads as much can hand over to it. Jay loses that agent after he asked.
  const target = await ask(calls({ name: "list_agents", input: {} }), boss, jay);
  await untilRun(jay, target, "complete");
  await owner.ask(
    api.agents.setRoles,
    { workspaceId, agentId: legal },
    { reads: [], edits: [], base: { reads: [roleId], edits: [] } },
  );
  await setRule("ask", "on", legal);
  await say(jay, target, calls(delegate(calls(delegate("Wait 100")), legal)));
  const card = await vi.waitFor(
    async () => {
      const thread = await read(jay, target);
      expect(thread.tasks).toMatchObject([
        { state: "waiting", reason: "request", waitingOn: { id: legal } },
      ]);
      expect(thread.run.status).toBe("complete");
      const [first] = thread.requests;
      if (!first) {
        throw new Error("There is no card yet");
      }
      return first;
    },
    { timeout: 15_000, interval: 100 },
  );
  expect(card).toMatchObject({ agent: { name: "Lawyer" }, canAllowAlways: true });
  await owner.ask(
    api.agents.setRoles,
    { workspaceId, agentId: legal },
    { reads: [roleId], edits: [], base: { reads: [], edits: [] } },
  );
  const inside = { workspaceId, conversationId: card.conversationId };
  await expect(outcome(jay.call(api.conversations.read, inside, null))).resolves.toEqual(
    problem(404, "not_found"),
  );
  await expect(read(owner, inside)).resolves.toMatchObject({ requests: [{ id: card.id }] });
  await expect(read(jay, target)).resolves.toMatchObject({ requests: [{ canAllowAlways: false }] });
  await expect(
    outcome(
      jay.call(
        api.requests.decide,
        { workspaceId, requestId: card.id },
        { decision: "allow", allowance: "always" },
      ),
    ),
  ).resolves.toEqual(problem(403, "forbidden"));
  await expect(
    outcome(
      jay.call(
        api.requests.decide,
        { workspaceId, requestId: card.id },
        { decision: "allow", allowance: "thread", conversationId: card.conversationId },
      ),
    ),
  ).resolves.toEqual(problem(400, "invalid"));

  await allow(jay, target, card, "thread");
  await vi.waitFor(
    async () => {
      const thread = await read(jay, target);
      expect(thread.tasks).toMatchObject([{ state: "complete", open: false }]);
      expect(thread.run.status).toBe("complete");
    },
    { timeout: 20_000, interval: 100 },
  );
  for (const [who, where] of [
    [jay, target],
    [owner, inside],
  ] as const) {
    await expect(read(who, where)).resolves.toMatchObject({
      requests: [{ state: "allowed", by: { name: "Jay" } }],
    });
  }
  expect(await made(workspaceId)).toHaveLength(1);
  const { conversations } = await jay.ask(
    api.threads.list,
    { workspaceId },
    { agentId: boss, place: "active", after: null },
  );
  expect(conversations).toMatchObject([{ isWaiting: false }]);
});

it("counts the first of two decisions, tells both whose it was, and takes a repeated one once", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  for (let round = 0; round < 5; round += 1) {
    const target = await ask(calls(delegate("Wait 50")));
    const card = await onlyCard(target);
    const answers = await Promise.all([
      allow(owner, target, card),
      decide(jay, target, card, { decision: "decline", reason: null }),
      allow(owner, target, card),
    ]);
    expect(new Set(answers.map(({ state, by }) => `${state} ${by?.name}`)).size).toBe(1);
    await untilSaid(target, answers[0].state === "allowed" ? "allowed call" : "did not allow call");
    const { log, tasks } = await stored(workspaceId);
    const own = log.filter(({ conversationId }) => conversationId === target.conversationId);
    expect(own.filter(({ kind }) => kind === "decided")).toHaveLength(1);
    expect(tasks.filter((it) => it.callerConversationId === target.conversationId)).toHaveLength(
      answers[0].state === "allowed" ? 1 : 0,
    );
  }
});

it("answers every call of a step, and makes no second card for the same call", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const same = delegate("Wait 100");
  const target = await ask(
    calls(
      { name: "list_agents", input: {} },
      same,
      { name: "tasks", input: { action: "list" } },
      same,
    ),
  );
  const card = await onlyCard(target);
  await say(owner, target, calls(same, delegate("Wait 200")));
  await vi.waitFor(
    async () => expect((await read(owner, target)).requests).toHaveLength(2),
    15_000,
  );
  await untilRun(owner, target, "complete");
  await allow(owner, target, card);
  await untilSaid(target, "allowed call 2 in step 2 (delegate)");
  expect((await stored(workspaceId)).tasks).toHaveLength(1);
  await expect(read(owner, target)).resolves.toMatchObject({
    requests: [{ state: "allowed" }, { state: "open" }],
  });
});

it("carries out in the same run what is allowed while the agent still writes", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const words = `Wait 100 ${randomUUID()}`;
  const held = holdAnswer(words, "tool");
  const target = await ask(calls(delegate(words)));
  try {
    await held.entered;
    const [card] = (await read(owner, target)).requests;
    await allow(owner, target, { id: card?.id ?? "" });
  } finally {
    held.release();
  }
  await untilSaid(target, "allowed call");
  const { runs, tasks } = await stored(workspaceId);
  expect(tasks).toMatchObject([{ callerRunId: runs[0]?.id }]);
  expect(await made(workspaceId)).toHaveLength(1);
});

it("never carries out what was allowed before Stop, and leaves open cards of the thread", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const words = `Wait 100 ${randomUUID()}`;
  const held = holdAnswer(words, "tool");
  const target = await ask(calls(delegate(words), delegate("Wait 200")));
  try {
    await held.entered;
    const [card] = (await read(owner, target)).requests;
    await allow(owner, target, { id: card?.id ?? "" });
    await stop(owner, target);
  } finally {
    held.release();
  }
  const stopped = await read(owner, target);
  expect(stopped).toMatchObject({
    run: { status: "stopped" },
    requests: [
      { state: "allowed", result: "Stopped before this ran. Nothing was changed.", isDone: false },
      { state: "open" },
    ],
  });
  await say(owner, target, "Go on");
  await untilSaid(target, "I read your message.");
  expect((await stored(workspaceId)).tasks).toEqual([]);
  // A card that outlived Stop still works.
  await allow(jay, target, { id: stopped.requests[1]?.id ?? "" });
  await untilSaid(target, "Jay allowed call");
  expect((await stored(workspaceId)).tasks).toHaveLength(1);
});

it("closes the cards of a task with Stop, and tells its caller", async () => {
  const { ask, create, setRule, workspaceId } = await team();
  const helper = await create("Helper");
  await setRule("ask", "on", helper);
  const target = await ask(calls(delegate(calls(delegate("Wait 100")), helper)));
  const waiting = await vi.waitFor(
    async () => {
      const thread = await read(owner, target);
      expect(thread.requests).toHaveLength(1);
      expect(thread.tasks).toMatchObject([{ state: "waiting", reason: "request" }]);
      return thread;
    },
    { timeout: 15_000, interval: 100 },
  );
  const [task] = waiting.tasks;
  const [card] = waiting.requests;
  await owner.ask(api.tasks.stop, { ...target, taskId: task?.id ?? "" }, null);
  await untilSaid(target, "· stopped");
  await expect(read(owner, target)).resolves.toMatchObject({
    tasks: [{ state: "stopped" }],
    requests: [{ state: "closed", by: null }],
  });
  await expect(allow(owner, target, { id: card?.id ?? "" })).resolves.toMatchObject({
    state: "closed",
  });
  expect((await stored(workspaceId)).tasks).toHaveLength(1);
});

it("runs an allowed call without a budget, then pauses", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")));
  const card = await onlyCard(target);
  await setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 });
  await allow(owner, target, card);
  const paused = await untilRun(owner, target, "paused");
  expect(paused).toMatchObject({
    run: { reason: usedUp() },
    requests: [{ result: expect.stringContaining("Handed over") }],
  });
  await setBudget(owner, workspaceId, null);
  await say(owner, target, null);
  await vi.waitFor(async () => expect(await made(workspaceId)).toHaveLength(1), { timeout: 5000 });
});

it("runs an allowed call before a failed request could pause the run", async () => {
  const { ask, setRule, workspaceId, agentId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")), agentId, owner, false);
  const card = await onlyCard(target);
  const words = `Task Pause here ${randomUUID()}`;
  const held = holdAnswer(words);
  await say(owner, target, words);
  try {
    await held.entered;
    await allow(owner, target, card);
  } finally {
    held.release();
  }
  await untilSaid(target, "allowed call");
  expect(await made(workspaceId)).toHaveLength(1);
});

it("goes on with a paused run when someone decides", async () => {
  const { ask, setRule, workspaceId, agentId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")), agentId, owner, false);
  const card = await onlyCard(target);
  const slow = "Task " + randomUUID();
  const held = holdAnswer(slow);
  await say(owner, target, slow);
  await held.entered;
  // The message needs another step, and that finds no budget.
  await setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 });
  await say(owner, target, "What about June?");
  held.release();
  await untilRun(owner, target, "paused");
  await setBudget(owner, workspaceId, null);
  await decide(owner, target, card, { decision: "decline", reason: null });
  const { requests } = await untilRun(owner, target, "complete");
  expect(requests).toMatchObject([{ state: "declined" }]);
  expect(JSON.stringify(requestsAbout(slow).at(-1)?.body)).toContain("did not allow call");
});

it("takes a switched off tool from the agent at once, also when a card is open", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")));
  const card = await onlyCard(target);
  await setRule("off", "ask");
  await allow(owner, target, card, "always");
  await untilSaid(target, "This tool is switched off for you.");
  await expect(read(owner, target)).resolves.toMatchObject({
    requests: [{ isStillAllowed: false }],
  });
  const marker = randomUUID();
  await untilRun(owner, await ask(calls(delegate(marker))), "complete");
  const { body } = requestsAbout(marker)[0] ?? {};
  expect(JSON.stringify(body)).not.toContain('"name":"delegate","description"');
  expect((await stored(workspaceId)).tasks).toEqual([]);
});

it("lets only editors change tools, one at a time, and never asks before reading", async () => {
  const { workspaceId, agentId } = await team();
  const target = { workspaceId, agentId, tool: "delegate" };
  await expect(outcome(jay.call(api.agentTools.list, target, null))).resolves.toEqual(
    problem(403, "forbidden"),
  );
  await expect(
    outcome(jay.call(api.agentTools.set, target, { rule: "off", base: "on" })),
  ).resolves.toEqual(problem(403, "forbidden"));
  const tools = await owner.ask(api.agentTools.list, target, null);
  expect(tools.map(({ tool, rule }) => [tool, rule])).toEqual([
    ["search_pages", "on"],
    ["read_page", "on"],
    ["find_issues", "on"],
    ["read_issue", "on"],
    ["create_issue", "on"],
    ["change_issue", "on"],
    ["comment_on_issue", "on"],
    ["find_projects", "on"],
    ["read_project", "on"],
    ["create_project", "on"],
    ["change_project", "on"],
    ["post_update", "on"],
    ["find_customers", "on"],
    ["read_customer", "on"],
    ["create_customer", "on"],
    ["change_customer", "on"],
    ["find_deals", "on"],
    ["read_deal", "on"],
    ["create_deal", "on"],
    ["change_deal", "on"],
    ["log_activity", "on"],
    ["read_sales_report", "on"],
    ["create_label", "on"],
    ["delegate", "on"],
    ["write_page", "on"],
    ["edit_page", "on"],
    ["organize_thread", "on"],
    ["find_threads", "on"],
    ["read_thread", "on"],
    ["message_thread", "on"],
    ["start_thread", "on"],
    ["find_routines", "on"],
    ["read_routine", "on"],
    ["save_routine", "on"],
    ["control_routine", "on"],
    ["suggest_routine", "on"],
    ["create_skill", "on"],
    ["change_skill", "on"],
    ["change_own_settings", "on"],
    ["run_command", "on"],
    ["attach_file", "on"],
    ["browser_open", "on"],
    ["browser_read", "on"],
    ["browser_act", "on"],
    ["browser_look", "on"],
    ["screen_look", "on"],
    ["screen_act", "on"],
    ["close_deal", "ask"],
    ["move_to_trash", "ask"],
    ["restore", "ask"],
    ["change_sales_settings", "ask"],
    ["merge_customers", "ask"],
    ["import_customers", "ask"],
  ]);
  for (const [tool, rule] of [
    ["read_page", "ask"],
    ["ask_person", "off"],
    ["remember", "ask"],
    ["nothing", "off"],
  ] as const) {
    await expect(
      outcome(owner.call(api.agentTools.set, { ...target, tool }, { rule, base: "on" })),
    ).resolves.toEqual(problem(400, "invalid"));
  }
  await owner.ask(api.agentTools.set, target, { rule: "off", base: "on" });
  await owner.ask(api.agentTools.set, target, { rule: "off", base: "on" });
  await expect(
    outcome(owner.call(api.agentTools.set, target, { rule: "ask", base: "on" })),
  ).resolves.toEqual(problem(409, "changed_elsewhere"));
});

it("changes its note without a card, because others in the thread would read the words there", async () => {
  const { ask, agentId, setRule, workspaceId } = await team();
  for (const tool of ["delegate", "write_page", "edit_page"]) {
    await setRule("ask", "on", agentId, tool);
  }
  const input = { edits: [{ old: "", new: "Likes lists" }] };
  const target = await ask(calls({ name: "remember", input }));
  await cards(target, 0);
  await expect(
    owner.ask(api.agents.readNote, { workspaceId, agentId }, null),
  ).resolves.toMatchObject({
    text: "Likes lists",
  });
  await expect(stored(workspaceId)).resolves.toMatchObject({ requests: [] });
  // The question of this test has the words as well.
  const [, ...seen] = (await read(jay, target)).events;
  expect(JSON.stringify(seen)).not.toContain("Likes lists");
});
