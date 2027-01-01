import type { AgentSummary, McpServer, ToolAccount } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { needOf, needsAccounts } from "./needs.ts";

const desk = (kind: "private" | "public", canEdit = true): AgentSummary => ({
  id: "desk",
  name: "Desk",
  face: "",
  access: kind === "public" ? { kind, reads: [], edits: [] } : { kind },
  canEdit,
  canUse: true,
  isNewer: false,
});
const server = (id: string, more: Partial<McpServer> = {}): McpServer => ({
  id,
  name: "mail",
  address: "https://mail.example",
  plugin: null,
  agent: null,
  accounts: [],
  fallback: null,
  ...more,
});
const account = (
  kind: ToolAccount["owner"]["kind"],
  status: ToolAccount["status"] = "ready",
): ToolAccount => ({
  owner: kind === "agent" ? { kind, agentId: "desk" } : { kind },
  status,
  label: "Office",
  revision: "1",
  checkedAt: "2026-01-01T00:00:00.000Z",
  tools: [],
  skills: [],
  skillProblem: null,
});
const state = (is: "ready" | "choose" | "connect") => [{ name: "mail", state: is }];
const nobody = { agent: null, states: [], servers: [], canManage: false };

describe("a server that a skill needs, in the threads of one person", () => {
  it("is there once their own account works", () => {
    const ready = server("one", { accounts: [account("me")] });
    expect(needOf("mail", { ...nobody, servers: [server("two"), ready] })).toBeNull();
    const old = server("one", { accounts: [account("workspace"), account("me", "reconnect")] });
    expect(needOf("mail", { ...nobody, servers: [old] })).toEqual({
      kind: "connect",
      server: old,
      account: account("me", "reconnect"),
    });
  });

  it("has to be added first, by someone who may", () => {
    expect(needOf("mail", nobody)).toEqual({
      kind: "ask",
      text: "Ask an admin to add this server.",
    });
    expect(needOf("mail", { ...nobody, canManage: true })).toEqual({ kind: "add" });
  });

  it("is chosen among several with one name, without those of an agent", () => {
    const servers = [server("one"), server("two")];
    expect(needOf("mail", { ...nobody, servers })).toEqual({ kind: "chooseServer" });
    const ofAgent = server("three", { agent: { id: "desk", name: "Desk", face: "" } });
    expect(needOf("mail", { ...nobody, servers: [server("one"), ofAgent] })).toMatchObject({
      kind: "connect",
      server: { id: "one" },
    });
  });
});

describe("a server that a skill needs, for one agent", () => {
  it("is as the server says", () => {
    const agent = desk("private");
    expect(needOf("mail", { ...nobody, agent, states: state("ready") })).toBeNull();
    expect(needOf("mail", { ...nobody, agent, states: state("choose") })).toEqual({
      kind: "chooseTools",
    });
    // An own account alone does not give the agent its tools.
    const servers = [server("one", { accounts: [account("me")] })];
    expect(needOf("mail", { ...nobody, agent, states: state("connect"), servers })).toMatchObject({
      kind: "connect",
    });
  });

  it("gets the account of a public agent from whoever edits it", () => {
    const servers = [server("one", { accounts: [account("me"), account("agent", "reconnect")] })];
    const known = { ...nobody, states: state("connect"), servers };
    expect(needOf("mail", { ...known, agent: desk("public") })).toMatchObject({
      kind: "connect",
      account: account("agent", "reconnect"),
    });
    expect(needOf("mail", { ...known, agent: desk("public", false) })).toEqual({
      kind: "ask",
      text: "Ask someone who can edit Desk to connect it.",
    });
  });

  it("names whom to ask when this person cannot change the agent", () => {
    const agent = desk("private", false);
    expect(needOf("mail", { ...nobody, agent, states: state("choose") })).toEqual({
      kind: "ask",
      text: "Ask someone who can edit Desk to choose its tools.",
    });
    expect(needOf("mail", { ...nobody, agent })).toEqual({
      kind: "ask",
      text: "Ask someone who can edit Desk to add this server.",
    });
    expect(needOf("mail", { ...nobody, agent: desk("public") })).toEqual({ kind: "add" });
  });
});

it("asks for the accounts only when someone here may connect one", () => {
  const names = ["mail"];
  expect(needsAccounts(names, { agent: null, states: [] })).toBe(true);
  expect(needsAccounts(names, { agent: desk("private", false), states: state("connect") })).toBe(
    true,
  );
  expect(needsAccounts(names, { agent: desk("public"), states: state("connect") })).toBe(true);
  expect(needsAccounts(names, { agent: desk("public", false), states: state("connect") })).toBe(
    false,
  );
  expect(needsAccounts(names, { agent: desk("private"), states: state("ready") })).toBe(false);
  expect(needsAccounts(["other"], { agent: desk("private"), states: state("connect") })).toBe(
    false,
  );
});
