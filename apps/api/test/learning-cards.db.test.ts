import { api, endpoints } from "@company/shared";
import type { ToolRule } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { allow, calls, cards, onlyCard, owner, jay, team } from "./cards.ts";
import { read, say, stored, unrestricted, untilBlocked, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";
import { changing, creating, lessonsIn, loading, skillsNamed, undo } from "./learning-harness.ts";
import type { Call } from "./learning-harness.ts";
import { addSkill, edit, unique } from "./skill-harness.ts";

/** A public agent that only Mira may edit, with one of its learning tools on Ask. */
async function asking(tool: string) {
  const known = await team();
  const rule = (next: ToolRule, base: ToolRule = "on") =>
    known.setRule(next, base, known.agentId, tool);
  await rule("ask");
  return { ...known, rule };
}
const contentOf = ({ workspaceId }: Target, card: { id: string }) =>
  owner.ask(endpoints.requestContent, { workspaceId, requestId: card.id }, null);
const agentOf = (workspaceId: string, agentId: string) =>
  owner.ask(api.agents.read, { workspaceId, agentId }, null);
const settings = (input: object): Call => ({
  name: "change_own_settings",
  input: { reason: "Mira asked", ...input },
});
/** The card once its allowed call was handled. */
const result = async (target: Target, id: string) => {
  await vi.waitFor(
    async () => {
      const { requests, run } = await read(owner, target);
      expect(requests.find((it) => it.id === id)?.isDone).not.toBeNull();
      expect(run.status).toBe("complete");
    },
    { timeout: 15_000, interval: 100 },
  );
  return (await read(owner, target)).requests.find((it) => it.id === id);
};

it("shows a new skill whole and saves exactly that, with View and Undo as always", async () => {
  const { ask, workspaceId } = await asking("create_skill");
  const name = unique();
  const files = [{ path: "terms.md", text: "Net means after tax." }];
  const { input } = creating(name, "Sort by amount.");
  const target = await ask(calls({ name: "create_skill", input: { ...input, files } }));
  const card = await onlyCard(target);
  expect(card).toMatchObject({ tool: "Create skills", title: `Save the skill “${name}”` });
  await expect(contentOf(target, card)).resolves.toEqual({
    kind: "fields",
    fields: [
      { name: "Why", value: "Asked to save it" },
      { name: "Who can read it", value: "Everyone who can use Research" },
      { name: "Description", value: `Writes the ${name}` },
      { name: "Instructions", value: "Sort by amount." },
      { name: "terms.md", value: "Net means after tax." },
    ],
  });
  await expect(skillsNamed(workspaceId, name)).resolves.toEqual([]);

  await allow(jay, target, card);
  await expect(result(target, card.id)).resolves.toMatchObject({ isDone: true });
  const [lesson] = lessonsIn((await read(owner, target)).events);
  expect(lesson).toMatchObject({ name, change: { of: "skill", from: null, to: 1 } });
  const [skill, ...more] = await skillsNamed(workspaceId, name);
  expect(more).toEqual([]);
  expect(skill?.versions.map(({ body }) => body)).toEqual(["Sort by amount."]);
  expect((await undo(owner, target, lesson?.position)).status).toBe(200);
  expect((await skillsNamed(workspaceId, name))[0]?.archivedAt).not.toBeNull();
});

it("changes the passage on the card, and keeps what someone wrote around it meanwhile", async () => {
  const { ask, workspaceId } = await asking("change_skill");
  const name = unique();
  const made = await ask(calls(creating(name, "Sort by date.\nBe brief.")));
  await untilRun(owner, made, "complete");
  const [learned] = lessonsIn((await read(owner, made)).events);
  const skillId = learned?.change.of === "skill" ? learned.change.skillId : "";

  await say(owner, made, calls(changing(name, "date", "amount")));
  const card = await onlyCard(made);
  await expect(contentOf(made, card)).resolves.toEqual({
    kind: "changes",
    fields: [
      { name: "Why", value: "The numbers come first" },
      { name: "Who can read it", value: "Everyone who can use Research" },
    ],
    text: "Instructions",
    edits: [{ old: "date", new: "amount" }],
    skillIds: [skillId],
  });
  await edit(jay, { workspaceId, skillId }, "Sort by date.\nBe polite.");
  await allow(owner, made, card);
  await expect(result(made, card.id)).resolves.toMatchObject({ isDone: true });
  const bodies = async () =>
    (await skillsNamed(workspaceId, name)).map(({ versions }) => versions.map(({ body }) => body));
  const saved = [
    "Sort by date.\nBe brief.",
    "Sort by date.\nBe polite.",
    "Sort by amount.\nBe polite.",
  ];
  await expect(bodies()).resolves.toEqual([saved]);

  // The passage is gone by the time someone allows it.
  await say(owner, made, calls(changing(name, "polite", "kind")));
  const [, second] = await cards(made, 2);
  await edit(jay, { workspaceId, skillId }, "Sort by name.");
  await allow(owner, made, second ?? { id: "" });
  const refused = await result(made, second?.id ?? "");
  expect(refused?.isDone).toBe(false);
  expect(refused?.result).toContain("Nothing changed. The text is now:\nSort by name.");
  await expect(bodies()).resolves.toEqual([[...saved, "Sort by name."]]);
});

it("says that a team skill gets a copy, and asks anew once there is one", async () => {
  const { workspaceId, agentId, setRule, ask } = await asking("change_skill");
  const name = unique();
  const { skillId } = await addSkill(owner, workspaceId, name, { body: "One.\nTwo." });
  const switched = { workspaceId, skillId, agentId };
  await owner.ask(endpoints.switchSkill, switched, { isOn: true });
  const target = await ask(calls(changing(name, "One.", "First.")));
  const first = await onlyCard(target);
  await expect(contentOf(target, first)).resolves.toMatchObject({
    fields: expect.arrayContaining([
      { name: "Saved in", value: "A copy of its own. The skill of the team stays." },
    ]),
    skillIds: [skillId],
  });
  await setRule("on", "ask", agentId, "change_skill");
  await say(owner, target, calls(changing(name, "Two.", "Second.")));
  await untilRun(owner, target, "complete");
  await allow(owner, target, first);
  const refused = await result(target, first.id);
  expect(refused).toMatchObject({ isDone: false });
  expect(refused?.result).toContain("What the card named has changed since");
  const skills = await skillsNamed(workspaceId, name);
  expect(new Set(skills.map(({ versions }) => versions.at(-1)?.body))).toEqual(
    new Set(["One.\nSecond.", "One.\nTwo."]),
  );
});

it("changes its own settings for the editor who asked, whoever allows it", async () => {
  const { workspaceId, agentId, ask } = await asking("change_own_settings");
  const name = unique();
  const skill = await addSkill(owner, workspaceId, name);
  const change = settings({
    name: { old: "Research", new: "Desk" },
    instructions: [{ old: "report", new: "weekly report" }],
    skills: { on: [name] },
  });
  const refused = await ask(calls(change) + "\nShow tools", agentId, jay);
  const { events, requests } = await untilRun(jay, refused, "complete");
  expect(requests).toEqual([]);
  expect(JSON.stringify(events)).toContain("Jay may not change your settings. Nothing changed.");

  const target = await ask(calls(change));
  const card = await onlyCard(target);
  await expect(contentOf(target, card)).resolves.toEqual({
    kind: "changes",
    fields: [
      { name: "Why", value: "Mira asked" },
      { name: "Who can read it", value: "Everyone who can use Research" },
      { name: "Name now", value: "Research" },
      { name: "New name", value: "Desk" },
      { name: "Skills to switch on", value: name },
    ],
    text: "Instructions",
    edits: [{ old: "report", new: "weekly report" }],
    skillIds: [skill.skillId],
  });
  await allow(jay, target, card);
  await expect(result(target, card.id)).resolves.toMatchObject({ isDone: true });
  await expect(agentOf(workspaceId, agentId)).resolves.toMatchObject({
    name: "Desk",
    newest: { number: 2, instructions: "Prepare the weekly report.", skillIds: [skill.skillId] },
  });
});

it("does not switch on another skill that took the name since", async () => {
  const { workspaceId, agentId, ask } = await asking("change_own_settings");
  const name = unique();
  const { skillId } = await addSkill(owner, workspaceId, name);
  const target = await ask(calls(settings({ skills: { on: [name] } })));
  const card = await onlyCard(target);
  await owner.ask(endpoints.archiveSkill, { workspaceId, skillId }, null);
  await addSkill(owner, workspaceId, name);
  await allow(owner, target, card);
  const refused = await result(target, card.id);
  expect(refused?.result).toContain("What the card named has changed since");
  expect((await agentOf(workspaceId, agentId)).newest).toMatchObject({ number: 1, skillIds: [] });
});

it("keeps the name that someone gave the agent while the card waited", async () => {
  const { workspaceId, agentId, ask } = await asking("change_own_settings");
  const { face, newest } = await agentOf(workspaceId, agentId);
  const target = await ask(calls(settings({ name: { old: "Research", new: "Desk" } })));
  const card = await onlyCard(target);
  const base = { version: 1, name: "Research", face };
  const { instructions, model } = newest;
  if (!model) {
    throw new Error("The agent has no model");
  }
  await owner.ask(
    api.agents.save,
    { workspaceId, agentId },
    { name: "Billing", face, model, instructions, skillIds: [], base },
  );
  await allow(owner, target, card);
  const refused = await result(target, card.id);
  expect(refused).toMatchObject({ isDone: false });
  expect(refused?.result).toContain("Your name is Billing by now. Nothing changed.");
  expect((await agentOf(workspaceId, agentId)).name).toBe("Billing");
});

it("does not switch on a team skill that a copy took the place of since", async () => {
  const { workspaceId, agentId, ask } = await asking("change_own_settings");
  const name = unique();
  await addSkill(owner, workspaceId, name, { body: "One." });
  const target = await ask(calls(settings({ skills: { on: [name] } })));
  const card = await onlyCard(target);
  await untilRun(
    owner,
    await ask(calls(loading(name), changing(name, "One.", "Two."))),
    "complete",
  );
  await expect(skillsNamed(workspaceId, name)).resolves.toHaveLength(2);
  await allow(owner, target, card);
  const refused = await result(target, card.id);
  expect(refused?.result).toContain(`The skill ${name} is on already. Nothing changed.`);
  expect((await agentOf(workspaceId, agentId)).newest.number).toBe(1);
});

it("asks each time in an Only me thread, because everyone who can use the agent reads it", async () => {
  const { workspaceId, agentId, ask } = await team();
  const name = unique();
  const readers = { name: "Who can read it", value: "Everyone who can use Research" };
  const target = await ask(calls(creating(name, "My quote is 7319.")), agentId, owner, false);
  const card = await onlyCard(target);
  expect(card).toMatchObject({ tool: "Create skills", asksEachTime: true });
  await expect(contentOf(target, card)).resolves.toMatchObject({
    fields: expect.arrayContaining([readers, { name: "Instructions", value: "My quote is 7319." }]),
  });
  for (const allowance of ["thread", "always"] as const) {
    await expect(allow(owner, target, card, allowance)).rejects.toThrow();
  }
  await expect(skillsNamed(workspaceId, name)).resolves.toEqual([]);
  await allow(owner, target, card);
  await expect(result(target, card.id)).resolves.toMatchObject({ isDone: true });

  await say(owner, target, calls(changing(name, "7319", "7320")));
  const [, second] = await cards(target, 2);
  expect(second).toMatchObject({ title: `Change the skill “${name}”`, asksEachTime: true });
  await say(owner, target, calls(settings({ instructions: [{ old: "", new: "Be brief." }] })));
  const [, , third] = await cards(target, 3);
  expect(third).toMatchObject({ title: "Change its own settings", asksEachTime: true });
  await expect(contentOf(target, third ?? card)).resolves.toMatchObject({
    fields: expect.arrayContaining([readers]),
  });
  expect((await agentOf(workspaceId, agentId)).newest.number).toBe(1);

  // In a shared thread the settings count.
  const shared = await ask(calls(creating(unique(), "Go")));
  await expect(cards(shared, 0)).resolves.toEqual([]);
  expect(lessonsIn((await read(owner, shared)).events)).toHaveLength(1);
});

it("asks in an Only me thread also after someone allowed it always", async () => {
  const { ask, agentId } = await asking("create_skill");
  const shared = await ask(calls(creating(unique(), "Go")));
  const card = await onlyCard(shared);
  expect(card.asksEachTime).toBe(false);
  await allow(owner, shared, card, "always");
  await cards(await ask(calls(creating(unique(), "Go"))), 0);
  await onlyCard(await ask(calls(creating(unique(), "Go")), agentId, owner, false));
});

it("takes turns with a rule and a call that names the agent, without waiting in a circle", async () => {
  const { workspaceId, agentId, ask, create, setRule } = await team();
  const other = await create("Other");
  const change = await ask("Hello");
  await untilRun(owner, change, "complete");
  const named = await ask("Hello", other);
  await untilRun(owner, named, "complete");
  await unrestricted(async (tx) => {
    // The change has the lock on its agent and waits here to save the version.
    await tx.$executeRaw`LOCK TABLE "agent_version" IN EXCLUSIVE MODE`;
    await say(
      owner,
      change,
      calls(
        settings({
          name: { old: "Research", new: "Desk" },
          instructions: [{ old: "", new: "Go." }],
        }),
      ),
    );
    await untilBlocked(tx);
    const task = { title: "Named", task: "Wait 100", agentId };
    await say(owner, named, calls({ name: "delegate", input: { tasks: [task] } }));
    await untilBlocked(tx, 2);
    void setRule("off", "on", agentId, "change_own_settings");
    await untilBlocked(tx, 3);
  });
  await vi.waitFor(
    async () => {
      const { toolRules, tasks } = await stored(workspaceId);
      expect(toolRules).toMatchObject([{ tool: "change_own_settings", rule: "off" }]);
      expect(tasks.filter(({ title }) => title === "Named")).toHaveLength(1);
      expect((await agentOf(workspaceId, agentId)).name).toBe("Desk");
    },
    { timeout: 15_000, interval: 100 },
  );
});
