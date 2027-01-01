import type { McpServer } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { skillsOf } from "./server-skills.ts";

it("names the account that each skill of a server comes from", () => {
  const skill = { name: "triage", description: "Sorts mail", requires: ["mail"] };
  const account = {
    owner: { kind: "workspace" as const },
    checkedAt: "2026-01-01T00:00:00.000Z",
    status: "ready" as const,
    tools: [],
  };
  const mail: McpServer = {
    id: "mail",
    name: "Mail",
    address: "https://mail.example",
    plugin: null,
    fallback: null,
    agent: { id: "desk", name: "Desk", face: "" },
    accounts: [
      { ...account, label: "Office", revision: "1", skills: [skill], skillProblem: null },
      { ...account, label: "Home", revision: "2", skills: [], skillProblem: "It is too long." },
    ],
  };
  expect(skillsOf([mail, { ...mail, id: "wiki", accounts: [] }])).toEqual({
    skills: [{ ...skill, id: "1triage", from: "Mail · Office", agentId: "desk" }],
    problems: [{ id: "2", from: "Mail · Home", problem: "It is too long." }],
  });
});
