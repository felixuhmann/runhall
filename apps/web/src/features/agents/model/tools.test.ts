import type { ToolAccount } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { describeGrant, describeServer, isOffered } from "./tools.ts";

const account = (
  kind: "me" | "workspace",
  status: ToolAccount["status"] = "ready",
): ToolAccount => ({
  owner: { kind },
  status,
  label: "Office",
  revision: "1",
  checkedAt: "2026-01-01T00:00:00.000Z",
  tools: [{ name: "send", fingerprint: "a", description: "", readOnly: false }],
  skills: [],
  skillProblem: null,
});
const address = "https://mail.example";
const desk = { id: "desk", name: "Desk", face: "" };

it("offers a chosen tool only while it is as it was", () => {
  const send = { name: "send", fingerprint: "a" };
  expect(isOffered(send, account("me"))).toBe(true);
  expect(isOffered({ ...send, fingerprint: "b" }, account("me"))).toBe(false);
  expect(isOffered({ ...send, name: "read" }, account("me"))).toBe(false);
  expect(isOffered(send, account("me", "reconnect"))).toBe(false);
  expect(isOffered(send, undefined)).toBe(false);
});

it("names the account of the workspace, or that a public agent has none", () => {
  const server = { address, agent: null, accounts: [] };
  expect(describeServer({ ...server, accounts: [account("workspace")] }, true)).toBe(
    "Workspace default · Office",
  );
  expect(describeServer({ ...server, accounts: [account("workspace", "reconnect")] }, false)).toBe(
    "Workspace default · Office · Reconnect needed",
  );
  expect(describeServer(server, true)).toBe("No workspace default");
  expect(describeServer(server, false)).toBe(address);
  expect(describeServer({ ...server, agent: desk }, true)).toBe(address);
  expect(describeServer({ ...server, accounts: [account("me")] }, true)).toBe(address);
});

it("says how far a permission reaches", () => {
  const scopes = ["everyone", "person", "routine", "thread"] as const;
  expect(scopes.map((scope) => describeGrant({ by: "Mira", scope }))).toEqual([
    "Always allowed by Mira, for everyone",
    "Always allowed by Mira, for their own threads",
    "Allowed by Mira in one routine",
    "Allowed by Mira in one thread",
  ]);
});
