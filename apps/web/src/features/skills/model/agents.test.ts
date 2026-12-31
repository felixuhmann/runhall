import type { AgentSummary, SkillSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { agentsFor, describeAgents, describeArchiving, describeUse, switchOf } from "./agents.ts";

const owner = { id: "desk", name: "Desk", face: "" };
const skill: SkillSummary = {
  id: "reports",
  name: "reports",
  description: "Writes reports",
  requires: [],
  agents: [],
  canEdit: true,
  forAll: false,
  isArchived: false,
  isMine: false,
  maker: null,
  owner: null,
  plugin: null,
  source: { kind: "written" },
  version: 1,
  by: "Mira",
  at: "2026-01-01T00:00:00.000Z",
};
const desk: AgentSummary = {
  ...owner,
  access: { kind: "private" },
  canEdit: true,
  canUse: true,
  isNewer: false,
};
const on = [owner];
const publicDesk: AgentSummary = { ...desk, access: { kind: "public", reads: [], edits: [] } };

describe("switching a skill on for an agent", () => {
  it("can be done by whoever edits the agent", () => {
    expect(switchOf(skill, desk)).toEqual({
      isOn: false,
      isLocked: false,
      isUsed: false,
      note: "Private",
    });
    expect(switchOf({ ...skill, agents: on }, publicDesk)).toEqual({
      isOn: true,
      isLocked: false,
      isUsed: true,
      note: "Public",
    });
    expect(switchOf({ ...skill, agents: on }, { ...desk, canEdit: false })).toMatchObject({
      isLocked: true,
      note: "You cannot change this agent.",
    });
  });

  it("is refused for a skill of one person in a public agent, and can still be undone", () => {
    const mine = { ...skill, isMine: true };
    const note = "A public agent uses no skill that is only yours.";
    expect(switchOf(mine, publicDesk)).toMatchObject({ isLocked: true, isUsed: false, note });
    expect(switchOf({ ...mine, agents: on }, publicDesk)).toMatchObject({
      isLocked: false,
      isUsed: false,
      note,
    });
    expect(switchOf(mine, desk)).toMatchObject({ isLocked: false, note: "Private" });
  });

  it("only takes an archived skill away", () => {
    const archived = { ...skill, isArchived: true };
    expect(switchOf(archived, desk)).toMatchObject({ isLocked: true, isUsed: false });
    expect(switchOf({ ...archived, agents: on }, desk)).toMatchObject({
      isLocked: false,
      isUsed: false,
    });
  });

  it("says that every agent has it, unless this one has it by itself", () => {
    const forAll = { ...skill, forAll: true };
    expect(switchOf(forAll, desk)).toMatchObject({
      isOn: false,
      isUsed: true,
      note: "Has it, because every agent does.",
    });
    expect(switchOf({ ...forAll, agents: on }, desk).note).toBe("Private");
  });

  it("never takes it from the agent that learned it or has it alone", () => {
    expect(switchOf({ ...skill, maker: "desk", owner }, desk)).toMatchObject({
      isLocked: true,
      isUsed: true,
      note: "Learned it, so it always has it. Archive the skill to take it away.",
    });
    expect(switchOf({ ...skill, owner, agents: on, canEdit: false }, desk)).toMatchObject({
      isLocked: true,
      note: "It is only for this agent, so it always has it.",
    });
  });
});

it("lists the agents that have it, and those someone can give it to", () => {
  const notEdited = { ...desk, id: "other", canEdit: false };
  const notUsed = { ...desk, id: "third", canUse: false };
  const all = [desk, notEdited, notUsed];
  const idsOf = (of: Partial<SkillSummary>) =>
    agentsFor({ ...skill, ...of }, all).map(({ id }) => id);
  expect(idsOf({})).toEqual(["desk", "third"]);
  expect(idsOf({ isMine: true })).toEqual(["desk"]);
  expect(idsOf({ owner })).toEqual([]);
  expect(idsOf({ owner, agents: on })).toEqual(["desk"]);
});

it("says who can work with it", () => {
  expect(describeAgents({ ...skill, owner })).toBe(
    "No other agent works with it. Make it a team skill to switch it on for others.",
  );
  expect(describeAgents({ ...skill, owner, maker: "desk", canEdit: false })).toBe(
    "Desk learned this, and no other agent works with it.",
  );
  expect(describeAgents({ ...skill, isMine: true })).toContain("in your own threads");
  expect(describeAgents(skill)).toContain("people can start it with /.");
});

it("names or counts who has it", () => {
  const none = { ...skill, agents: [] };
  const two = { ...skill, agents: [...on, ...on] };
  expect(describeUse(none)).toBeNull();
  expect(describeUse({ ...skill, agents: on })).toBe("1 agent");
  expect(describeUse(two)).toBe("2 agents");
  expect(describeUse({ ...two, forAll: true })).toBe("Every agent");
  expect(describeUse({ ...skill, owner })).toBe("Only for Desk");
  expect(describeUse({ ...skill, owner, maker: "desk" })).toBe("Only for Desk, which learned it");
  expect(describeArchiving(none)).toMatch(/^No new message can use it\./u);
  expect(describeArchiving({ ...skill, agents: on })).toMatch(/^1 agent has it switched on\. No/u);
  expect(describeArchiving(two)).toMatch(/^2 agents have it switched on\. No/u);
  expect(describeArchiving({ ...two, forAll: true })).toMatch(
    /^Every agent has it switched on\. /u,
  );
});
