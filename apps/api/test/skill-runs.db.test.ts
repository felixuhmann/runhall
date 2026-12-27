import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AskModel, Conversation } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { askNew, outcome, problem, read, untilRun, work } from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  addAgent,
  addSkill,
  edit,
  lastTool,
  listOf,
  markdown,
  requestsOf,
  skillTeam,
  toolsFor,
  unique,
  upload,
  written,
} from "./skill-harness.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;
let model: AskModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam());
  await work();
});

const answered = async (asker: Person, target: Target) => {
  const { events } = await untilRun(asker, target, "complete");
  return events;
};
const answerIn = (events: Conversation["events"]) => JSON.stringify(events.at(-1));

describe("a skill that is switched on", () => {
  it("is in the instructions of every request in the same words, sorted, and loads by name", async () => {
    const [one, two] = ["a" + unique(), "b" + unique()];
    const second = await addSkill(mira, workspaceId, two, { body: "Second" });
    const first = await addSkill(mira, workspaceId, one, { body: "Say “First method”." });
    const agentId = await addAgent(jay, workspaceId, model, [second.skillId, first.skillId]);
    const question = `load ${one} for ${unique()}`;
    const target = await askNew(jay, workspaceId, question, agentId);
    const messages = await answered(jay, target);
    expect(answerIn(messages)).toContain("First method");
    const lists = listOf(question);
    expect(lists.length).toBeGreaterThan(1);
    expect(new Set(lists)).toEqual(
      new Set([`<skills>\n- ${one}: Writes the ${one}\n- ${two}: Writes the ${two}\n</skills>`]),
    );
    expect(JSON.stringify(messages)).toContain(
      JSON.stringify({ id: first.skillId, name: one, version: 1 }).slice(1, -1),
    );
  });

  it("changes for both agents with their next run, stays for the run under way, and comes back", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, { body: "Say “Old text”." });
    const agents = await Promise.all(
      [1, 2].map(() => addAgent(jay, workspaceId, model, [skill.skillId])),
    );
    const ask = async (agentId: string) => {
      const target = await askNew(jay, workspaceId, `load ${name} for ${unique()}`, agentId);
      return JSON.stringify(await answered(jay, target));
    };
    const said = () => Promise.all(agents.map(ask));
    const version = (number: number) => `"name":"${name}","version":${number}`;
    for (const thread of await said()) {
      expect(thread).toContain("Old text");
      expect(thread).toContain(version(1));
    }

    // The model waits with its first reply, so the run loads the skill only after the edit.
    const question = `slowly load ${name} for ${unique()}`;
    const target = await askNew(jay, workspaceId, question, agents[0]);
    await expect.poll(() => requestsOf(question).length, { timeout: 10_000 }).toBeGreaterThan(0);
    await edit(mira, skill, "Say “New text”.");
    expect(requestsOf(question)).toHaveLength(1);
    const underWay = JSON.stringify(await answered(jay, target));
    expect(underWay).toContain("Old text");
    expect(underWay).not.toContain("New text");

    for (const thread of await said()) {
      expect(thread).toContain("New text");
      expect(thread).toContain(version(2));
    }
    await mira.ask(endpoints.restoreSkill, { ...skill, number: "1" }, { base: 2 });
    for (const thread of await said()) {
      expect(thread).toContain("Old text");
      expect(thread).toContain(version(3));
    }
  });

  it("is left out of a list that is full, the same way in every request, and is still found", async () => {
    // A workspace of its own keeps the lists of the other tests short.
    const team = await skillTeam();
    const names = Array.from({ length: 152 }, (_, i) => `m${String(i).padStart(3, "0")}-method`);
    const ids: Array<string> = [];
    // One upload holds at most 100.
    for (const some of [names.slice(0, 100), names.slice(100)]) {
      const from = upload(
        Object.fromEntries(
          some.map((name) => [`${name}/SKILL.md`, markdown(name, `Say “This is ${name}”.`)]),
        ),
      );
      const skills = some.map((path) => ({ id: randomUUID(), base: null, path }));
      await team.mira.ask(
        endpoints.installSkills,
        { workspaceId: team.workspaceId },
        { from, servers: [], isMine: false, skills },
      );
      ids.push(...skills.map(({ id }) => id));
    }
    const agentId = await addAgent(team.jay, team.workspaceId, team.model, ids);
    const last = names.at(-1) ?? "";
    const question = `find ${last} for ${unique()}`;
    const target = await askNew(team.jay, team.workspaceId, question, agentId);
    expect(answerIn(await answered(team.jay, target))).toContain(last);
    const lists = listOf(question);
    expect(lists.length).toBeGreaterThan(1);
    expect(new Set(lists).size).toBe(1);
    expect(lists[0]?.match(/^- /gmu)).toHaveLength(150);
    expect(lists[0]).not.toContain(last);
    expect(JSON.stringify(requestsOf(question)[0]?.messages[0])).toContain(
      "2 more are switched on",
    );
    const loaded = await askNew(team.jay, team.workspaceId, `load ${last}`, agentId);
    expect(answerIn(await answered(team.jay, loaded))).toContain(`This is ${last}`);
  });

  it("keeps the name that a run knows it by when someone renames it meanwhile", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, { body: "Say “Same name”." });
    const agentId = await addAgent(jay, workspaceId, model, [skill.skillId]);
    const question = `slowly load ${name} for ${unique()}`;
    const target = await askNew(jay, workspaceId, question, agentId);
    await expect.poll(() => requestsOf(question).length, { timeout: 10_000 }).toBeGreaterThan(0);
    const input = { ...written(unique(), "Say “Renamed”."), base: 1, reason: "", files: [] };
    await mira.ask(endpoints.saveSkill, skill, input);
    expect(requestsOf(question)).toHaveLength(1);
    expect(answerIn(await answered(jay, target))).toContain("Same name");
  });

  it("is gone while it is archived, and back after that without being switched on again", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, { body: "Say “Still here”." });
    const agentId = await addAgent(jay, workspaceId, model, [skill.skillId]);
    const ask = async () => {
      const question = `load ${name} for ${unique()}`;
      const events = await answered(jay, await askNew(jay, workspaceId, question, agentId));
      return { answer: answerIn(events), list: listOf(question)[0] };
    };
    await mira.ask(endpoints.archiveSkill, skill, null);
    const gone = await ask();
    expect(gone.answer).toContain("There is no skill named");
    expect(gone.list).toBe("");
    await mira.ask(endpoints.unarchiveSkill, skill, null);
    const back = await ask();
    expect(back.answer).toContain("Still here");
    expect(back.list).toContain(name);
  });

  it("reaches every agent when it is on for all", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name);
    const agentId = await addAgent(jay, workspaceId, model);
    const list = async () => {
      const question = "Hello " + unique();
      await answered(jay, await askNew(jay, workspaceId, question, agentId));
      return listOf(question).join("");
    };
    expect(await list()).not.toContain(name);
    await jay.ask(endpoints.setSkillForAll, skill, { forAll: true });
    expect(await list()).toContain(name);
    await jay.ask(endpoints.setSkillForAll, skill, { forAll: false });
    expect(await list()).not.toContain(name);
  });

  it("reaches only runs of its owner when it is Mine", async () => {
    const name = unique();
    const his = await addSkill(jay, workspaceId, name, { isMine: true, body: "Say “Secret”." });
    const agentId = await addAgent(jay, workspaceId, model, [his.skillId]);
    await jay.ask(endpoints.shareAgent, { workspaceId, agentId }, { userIds: [mira.id] });
    const mine = `load ${name} for ${unique()}`;
    const hers = `load ${name} for ${unique()}`;
    const [own, other] = await Promise.all([
      askNew(jay, workspaceId, mine, agentId),
      askNew(mira, workspaceId, hers, agentId),
    ]);
    expect(answerIn(await answered(jay, own))).toContain("Secret");
    const thread = await answered(mira, other);
    expect(answerIn(thread)).toContain(`There is no skill named ${name}`);
    expect(JSON.stringify(requestsOf(hers))).not.toContain(`Writes the ${name}`);
  });

  it("is only a tool when none is switched on, and not to be found without any skill", async () => {
    const question = "Hello " + unique();
    const agentId = await addAgent(jay, workspaceId, model);
    await answered(jay, await askNew(jay, workspaceId, question, agentId));
    expect(toolsFor(question)).toContain("load_skill");
    expect(toolsFor(question)).toContain("find_skills");
    const empty = await skillTeam();
    const alone = "Hello " + unique();
    const helper = await addAgent(empty.jay, empty.workspaceId, empty.model);
    await answered(empty.jay, await askNew(empty.jay, empty.workspaceId, alone, helper));
    expect(toolsFor(alone)).toContain("create_skill");
    expect(toolsFor(alone)).not.toContain("load_skill");
    expect(toolsFor(alone)).not.toContain("find_skills");
  });
});

describe("the skills of a run", () => {
  it("are found by the names it has them by, also after someone renames one", async () => {
    const word = unique();
    const skill = await addSkill(mira, workspaceId, word + "old");
    const agentId = await addAgent(jay, workspaceId, model, [skill.skillId]);
    const question = `slowly find ${word} for ${unique()}`;
    const target = await askNew(jay, workspaceId, question, agentId);
    await expect.poll(() => requestsOf(question).length, { timeout: 10_000 }).toBeGreaterThan(0);
    const input = { ...written(word + "new"), base: 1, reason: "", files: [] };
    await mira.ask(endpoints.saveSkill, skill, input);
    expect(requestsOf(question)).toHaveLength(1);
    await answered(jay, target);
    expect(lastTool(question)).toContain(word + "old");
    expect(lastTool(question)).not.toContain(word + "new");
  });

  it("have one of each name, the person's own first, wherever it is named", async () => {
    const name = unique();
    // Mira cannot see that Jay has one of this name.
    await addSkill(jay, workspaceId, name, {
      isMine: true,
      description: "Jay wrote it",
      body: "Say “By Jay”.",
    });
    const { skillId } = await addSkill(mira, workspaceId, name, {
      description: "The team wrote it",
      body: "Say “By the team”.",
    });
    for (const [asker, kind, own, other, text] of [
      [jay, "private", "Jay wrote it", "The team wrote it", "By Jay"],
      [mira, "private", "The team wrote it", "Jay wrote it", "By the team"],
      [jay, "public", "The team wrote it", "Jay wrote it", "By the team"],
    ] as const) {
      const agentId = await addAgent(asker, workspaceId, model, [skillId], kind);
      const [find, load] = [`find ${name} for ${unique()}`, `load ${name} for ${unique()}`];
      const [found, loaded] = await Promise.all(
        [find, load].map((question) => askNew(asker, workspaceId, question, agentId)),
      );
      await answered(asker, found!);
      expect(listOf(find)[0]).toContain(own);
      expect(listOf(find)[0]).not.toContain(other);
      expect(lastTool(find)).toContain(own);
      expect(lastTool(find)).not.toContain(other);
      expect(answerIn(await answered(asker, loaded!))).toContain(text);
    }
  });

  it("have the files of the one that someone chose after /, whoever else has its name", async () => {
    const name = unique();
    await addSkill(jay, workspaceId, name, { isMine: true, files: { "a.md": "Say “By Jay”." } });
    const { skillId } = await addSkill(mira, workspaceId, name, {
      files: { "a.md": "Say “By the team”." },
    });
    for (const agentId of [null, await addAgent(jay, workspaceId, model)]) {
      const question = `load ${name} file a.md for ${unique()}`;
      const target = await askNew(jay, workspaceId, question, agentId, [skillId]);
      expect(answerIn(await answered(jay, target))).toContain("By the team");
    }
  });

  it("are in Ask only those that someone started", async () => {
    const [started, other] = [unique(), unique()];
    const { skillId } = await addSkill(jay, workspaceId, started, { isMine: true });
    await addSkill(jay, workspaceId, other, { isMine: true, body: "Say “Not started”." });
    const target = await askNew(jay, workspaceId, `load ${other}`, null, [skillId]);
    expect(answerIn(await answered(jay, target))).toContain(`There is no skill named ${other}`);
  });

  it("can be read when the first one joins a run that began without any", async () => {
    const name = unique();
    const { skillId } = await addSkill(jay, workspaceId, name, {
      files: { "guide.md": "Say “Guided”." },
    });
    const question = `slowly load nothing for ${unique()}`;
    const target = await askNew(jay, workspaceId, question);
    await expect.poll(() => requestsOf(question).length, { timeout: 10_000 }).toBeGreaterThan(0);
    const text = `load ${name} file guide.md`;
    await jay.ask(endpoints.say, target, { id: randomUUID(), text, files: [], skills: [skillId] });
    expect(requestsOf(question)).toHaveLength(1);
    expect(answerIn(await answered(jay, target))).toContain("Guided");
  });
});

describe("the files of a skill", () => {
  it("come in parts, a binary one by name only, and nothing outside the folder", async () => {
    const name = unique();
    const lines = Array.from({ length: 4000 }, (_, index) => `Line ${index} of the guide`);
    const { skillId } = await addSkill(mira, workspaceId, name, {
      files: {
        "guide.md": lines.join("\n"),
        "logo.png": new Uint8Array([137, 80, 78, 71, 0, 255]),
      },
    });
    const agentId = await addAgent(jay, workspaceId, model, [skillId]);
    const ask = async (file: string) => {
      const question = `load ${name} file ${file} for ${unique()}`;
      await answered(jay, await askNew(jay, workspaceId, question, agentId));
      return lastTool(question);
    };
    const [guide, logo, outside, missing] = await Promise.all(
      ["guide.md", "logo.png", "../../etc/passwd", "none.md"].map(ask),
    );
    expect(guide).toContain("Line 0 of the guide");
    expect(guide).not.toContain("Line 3999 of the guide");
    expect(guide).toMatch(/from/u);
    expect(logo).toContain("logo.png is not a text file");
    expect(outside).toContain("has no file named ../../etc/passwd");
    expect(missing).toContain("has no file named none.md");
  });
});

describe("finding a skill", () => {
  it("finds one that is not switched on, and loads it", async () => {
    const word = "quokka" + unique();
    const { skillId } = await addSkill(mira, workspaceId, word, { body: "Say “Found it”." });
    const agentId = await addAgent(jay, workspaceId, model);
    const target = await askNew(jay, workspaceId, `find ${word}`, agentId);
    const thread = await answered(jay, target);
    expect(answerIn(thread)).toContain(word);
    expect(JSON.stringify(thread)).toContain(`"found":1`);
    const loaded = await askNew(jay, workspaceId, `load ${word}`, agentId);
    expect(answerIn(await answered(jay, loaded))).toContain("Found it");
    await mira.ask(endpoints.archiveSkill, { workspaceId, skillId }, null);
    const gone = await askNew(jay, workspaceId, `load ${word}`, agentId);
    expect(answerIn(await answered(jay, gone))).toContain("There is no skill named");
    // The run that used it still names it.
    expect(JSON.stringify(await read(jay, loaded))).toContain(`"name":"${word}","version":1`);
  });

  it("never finds the Mine skill of someone else", async () => {
    const word = "wombat" + unique();
    await addSkill(jay, workspaceId, word, { isMine: true });
    const agentId = await addAgent(mira, workspaceId, model);
    const target = await askNew(mira, workspaceId, `find ${word}`, agentId);
    expect(JSON.stringify(await answered(mira, target))).toContain(`"found":0`);
  });
});

describe("starting a skill with /", () => {
  it("gives the model its text after the words, also in Ask and when it is not switched on", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, {
      body: "Say “By the book”.",
      files: { "a.md": "A" },
    });
    for (const agentId of [null, await addAgent(jay, workspaceId, model)]) {
      const question = "For June " + unique();
      const target = await askNew(jay, workspaceId, question, agentId, [skill.skillId]);
      const thread = await answered(jay, target);
      expect(answerIn(thread)).toContain("By the book");
      expect(thread[0]).toMatchObject({
        skills: [{ id: skill.skillId, name, version: 1 }],
      });
      const content = String(requestsOf(question)[0]?.messages.at(-1)?.content);
      expect(content.indexOf(question)).toBeLessThan(content.indexOf(`<skill name="${name}"`));
      expect(content).toContain("- a.md (1 bytes)");
    }
  });

  it("keeps the text it started with when the skill changes, and takes the new one next time", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, { body: "Say “One”." });
    const target = await askNew(jay, workspaceId, "Go " + unique(), null, [skill.skillId]);
    expect(answerIn(await answered(jay, target))).toContain("One");
    await edit(mira, skill, "Say “Two”.");
    const text = "Again " + unique();
    await jay.ask(endpoints.say, target, {
      id: randomUUID(),
      text,
      files: [],
      skills: [skill.skillId],
    });
    const thread = await answered(jay, target);
    expect(answerIn(thread)).toContain("Two");
    const contents = requestsOf(text)
      .at(-1)
      ?.messages.filter(({ role }) => role === "user")
      .map(({ content }) => String(content));
    expect(contents?.[0]).toContain("Say “One”.");
    expect(contents?.at(-1)).toContain("Say “Two”.");
  });

  it("refuses one that is archived or that the person cannot see, and starts nothing", async () => {
    const hidden = await addSkill(mira, workspaceId, unique(), { isMine: true });
    const archived = await addSkill(mira, workspaceId, unique());
    await mira.ask(endpoints.archiveSkill, archived, null);
    const known = await askNew(jay, workspaceId, "Hello " + unique());
    await answered(jay, known);
    for (const { skillId } of [hidden, archived]) {
      const target = { workspaceId, conversationId: randomUUID() };
      const input = {
        question: "Go",
        shared: false,
        agentId: null,
        files: [],
        skills: [skillId],
      };
      await expect(outcome(jay.call(endpoints.ask, target, input))).resolves.toEqual(
        problem(409, "skill_gone"),
      );
      await expect(outcome(jay.call(endpoints.conversation, target, null))).resolves.toEqual(
        problem(404, "not_found"),
      );
      await expect(
        outcome(
          jay.call(endpoints.say, known, {
            id: randomUUID(),
            text: "Go",
            files: [],
            skills: [skillId],
          }),
        ),
      ).resolves.toEqual(problem(409, "skill_gone"));
    }
  });

  it("takes the own Mine skill with a private agent, never with a public one", async () => {
    const { skillId } = await addSkill(jay, workspaceId, unique(), {
      isMine: true,
      body: "Say “Mine”.",
    });
    const agentId = await addAgent(jay, workspaceId, model, [], "public");
    const input = { question: "Go", shared: false, agentId, files: [], skills: [skillId] };
    await expect(
      outcome(jay.call(endpoints.ask, { workspaceId, conversationId: randomUUID() }, input)),
    ).resolves.toEqual(problem(409, "skill_gone"));
    const helper = await addAgent(jay, workspaceId, model);
    const target = await askNew(jay, workspaceId, "Go " + unique(), helper, [skillId]);
    expect(answerIn(await answered(jay, target))).toContain("Mine");
  });

  it("answers a repeated message once, with the text it had", async () => {
    const skill = await addSkill(mira, workspaceId, unique());
    const target = { workspaceId, conversationId: randomUUID() };
    const input = {
      question: "Go",
      shared: false,
      agentId: null,
      files: [],
      skills: [skill.skillId],
    };
    await jay.ask(endpoints.ask, target, input);
    await edit(mira, skill, "Changed");
    await mira.ask(endpoints.archiveSkill, skill, null);
    await jay.ask(endpoints.ask, target, input);
    const { events } = await untilRun(jay, target, "complete");
    expect(events[0]).toMatchObject({ skills: [{ version: 1 }] });
  });
});

it("still uses everything a public agent has with the team's skills only", async () => {
  const name = unique();
  const { skillId } = await addSkill(mira, workspaceId, name, { body: "Say “For all”." });
  const agentId = await addAgent(jay, workspaceId, model, [skillId], "public");
  const target = await askNew(mira, workspaceId, `load ${name}`, agentId);
  expect(answerIn(await answered(mira, target))).toContain("For all");
  const own = unique();
  await mira.ask(
    endpoints.createSkill,
    { workspaceId, skillId: randomUUID() },
    { ...written(own), isMine: true, files: [] },
  );
  const other = await askNew(mira, workspaceId, `load ${own}`, agentId);
  expect(answerIn(await answered(mira, other))).toContain(`There is no skill named ${own}`);
});
