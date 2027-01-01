import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import { afterAll, beforeEach, expect, it, onTestFinished } from "vite-plus/test";
import { closeRuntime, createRuntime } from "../src/app/create-runtime.ts";
import type { RuntimeOptions } from "../src/app/create-runtime.ts";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import { readFor } from "../src/modules/tools/reading.service.ts";
import type { Reads } from "../src/modules/tools/reading.service.ts";
import { modelServer, options, unrestricted } from "./harness.ts";
import { connectMail, office } from "./routines.ts";
import type { Office } from "./routines.ts";

const runtime = createRuntime(options);
afterAll(() => closeRuntime(runtime));
const mail = modelServer.mail;
let at: Office;
let serverId: string;
let sent: () => number;

beforeEach(async () => {
  mail.reset();
  at = await office();
  const connected = await connectMail(at.mira, at);
  ({ sent } = connected);
  ({ serverId } = connected.server);
});

const never = new AbortController().signal;
const reads = (more: Partial<Reads> = {}): Reads => ({
  workspaceId: at.workspaceId,
  agentId: at.agentId,
  reader: { agentId: at.agentId, privateTo: null },
  routineId: null,
  tool: aliasOf(serverId, "read"),
  input: { subject: "Invoice" },
  ...more,
});
const look = (more?: Partial<Reads>) => readFor(runtime, reads(more), never);
const setRule = (tool: string, rule: "on" | "ask" | "off", base: "on" | "ask" | "off") =>
  at.mira.ask(api.agentTools.set, { ...at.agentOf(), tool }, { rule, base });
const threads = () =>
  unrestricted((tx) => tx.conversation.count({ where: { workspaceId: at.workspaceId } }));

it("reads once with a connected tool, without a thread or a model", async () => {
  const asked = modelServer.requests.length;
  expect(await look()).toMatchObject({
    kind: "read",
    shown: { data: null, blocks: ["Delivered"] },
    name: "Mail · read",
    serverId,
  });
  expect(sent()).toBe(1);
  expect(await threads()).toBe(0);
  expect(modelServer.requests).toHaveLength(asked);
});

it("refuses a tool that can change something, or whose rule is not On", async () => {
  const sending = await look({ tool: aliasOf(serverId, "send") });
  expect(sending).toMatchObject({ kind: "not_read", because: "not_allowed" });
  await setRule(aliasOf(serverId, "read"), "ask", "on");
  expect(await look()).toMatchObject({
    because: "not_allowed",
    reason: expect.stringContaining("On"),
  });
  await setRule(aliasOf(serverId, "read"), "off", "ask");
  expect(await look()).toMatchObject({ because: "not_allowed" });
  expect(sent()).toBe(0);
});

it("looks at the rule again right before it sends", async () => {
  mail.onList = () => setRule(aliasOf(serverId, "read"), "off", "on").then(() => undefined);
  expect(await look()).toMatchObject({ because: "not_allowed" });
  expect(sent()).toBe(0);
});

it("says that the account is signed out, also when the call finds it out", async () => {
  const key = await unrestricted((tx) => tx.connection.findFirstOrThrow({ where: { serverId } }));
  mail.reject = `company-${serverId}`;
  expect(await look()).toMatchObject({
    because: "signed_out",
    reason: expect.stringContaining("Company mail"),
  });
  const after = await unrestricted((tx) =>
    tx.connection.findFirstOrThrow({ where: { serverId, id: key.id } }),
  );
  expect(after.sealed).toBeNull();
  // The next look asks no server.
  const { lists } = mail;
  expect(await look()).toMatchObject({ because: "signed_out" });
  expect(mail.lists).toBe(lists);
});

it("says that the tool changed, was taken from the agent or is gone with its server", async () => {
  mail.schema = "Another meaning";
  expect(await look()).toMatchObject({
    because: "gone",
    reason: expect.stringContaining("changed"),
  });
  expect(await look({ tool: aliasOf(randomUUID(), "read") })).toMatchObject({ because: "gone" });
  await at.mira.ask(api.toolServers.remove, { workspaceId: at.workspaceId, serverId }, null);
  expect(await look()).toMatchObject({ because: "gone" });
  expect(sent()).toBe(0);
});

it.each([
  ["error", "refused"],
  ["rpc", "refused"],
  ["slow", "refused"],
  ["drop", "away"],
  ["down", "away"],
  ["offline", "away"],
  ["large", "too_much"],
])("says why it could not read when the server answers with %s", async (answer, because) => {
  mail.answer = answer;
  const found = await look();
  expect(found).toMatchObject({ kind: "not_read", because });
  expect(JSON.stringify(found)).not.toContain(`company-${serverId}`);
  expect(found.kind === "not_read" && found.reason.length).toBeLessThanOrEqual(300);
});

it("does not send what the tool does not take", async () => {
  expect(await look({ input: { subject: 5 } })).toMatchObject({ because: "invalid" });
  expect(await look({ input: "Invoice" })).toMatchObject({ because: "invalid" });
  expect(await look({ tool: "find_issues", input: { status: ["nothing"] } })).toMatchObject({
    because: "invalid",
  });
  expect(sent()).toBe(0);
});

/** One with other limits, only for this test. */
function impatient(limits: NonNullable<RuntimeOptions["limits"]>) {
  const other = createRuntime({ ...options, limits });
  onTestFinished(() => closeRuntime(other));
  return other;
}

it("ends when a server takes too long, or when the worker stops", async () => {
  mail.answer = "silent";
  expect(await readFor(impatient({ toolTotal: 1500 }), reads(), never)).toMatchObject({
    because: "too_long",
  });
  const before = sent();
  const stopping = new AbortController();
  const waiting = readFor(runtime, reads(), stopping.signal);
  await expect.poll(sent).toBe(before + 1);
  stopping.abort(new Error("The worker stops"));
  await expect(waiting).rejects.toThrow("The worker stops");
});

it("reads what Runhall has with the access of whoever reads in the routine", async () => {
  const { mira, jay, workspaceId } = at;
  const issue = {
    title: "Call Ada back",
    body: "",
    status: "todo" as const,
    priority: "none" as const,
    assigneeId: null,
    dueOn: null,
    labelIds: [],
    parent: null,
    assignment: null,
    dealId: null,
    companyId: null,
  };
  await mira.ask(api.issues.create, { workspaceId }, { ...issue, id: randomUUID() });
  const found = await look({ tool: "find_issues", input: {} });
  expect(found).toMatchObject({
    kind: "read",
    shown: { data: expect.stringContaining("Call Ada back"), blocks: [] },
  });

  const agentId = await at.hire("Finn", "private");
  const own = { agentId, tool: "find_issues", input: {} };
  expect(await look({ ...own, reader: { userId: mira.id, signsAs: agentId } })).toMatchObject({
    kind: "read",
  });
  expect(await look({ ...own, reader: { userId: jay.id, signsAs: agentId } })).toMatchObject({
    because: "not_allowed",
  });
  await setRule("find_issues", "off", "on");
  expect(await look({ tool: "find_issues", input: {} })).toMatchObject({ because: "not_allowed" });
});

it("does not look with what each run changes, or what writes", async () => {
  for (const tool of [
    "find_routines",
    "find_threads",
    "read_thread",
    "load_skill",
    "create_issue",
  ]) {
    expect(await look({ tool, input: {} })).toMatchObject({ because: "not_allowed" });
  }
});
