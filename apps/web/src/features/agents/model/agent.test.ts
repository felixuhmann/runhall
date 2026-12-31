import type { Agent } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { describeDeletion, describeSaved, nameSkills, skillsForAll } from "./agent.ts";

const version = (number: number): Agent["newest"] => ({
  number,
  instructions: "Help.",
  model: null,
  skillIds: [],
  tools: [],
  by: "Mira",
  at: "2026-01-01T00:00:00.000Z",
});
const isPublic = { kind: "public" as const, reads: [], edits: [] };
const isPrivate = { kind: "private" as const };
const shares = (...names: Array<string>) =>
  names.map((name) => ({ userId: name, name, version: 1 }));

it("gives a public agent only skills that everyone has", () => {
  const owner = { id: "desk", name: "Desk", face: "" };
  const known = [
    { id: "team", isMine: false, owner: null },
    { id: "mine", isMine: true, owner: null },
    { id: "desk", isMine: false, owner },
  ];
  expect(skillsForAll(["desk", "mine", "team", "unknown"], known)).toEqual(["team"]);
});

it("names the skills of a version", () => {
  const known = [
    { id: "b", name: "Reports" },
    { id: "a", name: "Emails" },
  ];
  expect(nameSkills([], known)).toBe("No skills");
  expect(nameSkills(["b", "a"], known)).toBe("Emails\nReports");
  expect(nameSkills(["c"], known)).toBe("A skill that only its owner sees");
  expect(nameSkills(["c"], undefined)).toBe("1 skill");
  expect(nameSkills(["a", "b"], undefined)).toBe("2 skills");
});

it("says when a change counts for others", () => {
  const saved = { access: isPrivate, newest: version(2), shares: shares("Ana") };
  expect(describeSaved(saved, version(1))).toContain("Teammates get them");
  expect(describeSaved(saved, version(2))).toBe("Changes saved.");
  expect(describeSaved({ ...saved, shares: [] }, version(1))).toBe("Changes saved.");
  const forAll = { ...saved, access: isPublic, shares: [] };
  expect(describeSaved(forAll, version(1))).toContain("Every new message to it uses them.");
});

const deletionFor = (...names: Array<string>) =>
  describeDeletion({ access: isPrivate, shares: shares(...names) });

it("says whose threads go with an agent", () => {
  expect(describeDeletion({ access: isPublic, shares: [] })).toContain(
    "every thread with it are deleted, also the threads of everyone else who uses it. So are",
  );
  expect(deletionFor()).toContain("every thread with it are deleted. So are");
  expect(deletionFor("Ana")).toContain(
    "deleted, also those of the teammate who can use it. So are",
  );
  expect(deletionFor("Ana", "Jay")).toContain("also those of the 2 teammates who can use it.");
});
