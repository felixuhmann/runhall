import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { callApi, MODELS, workspaceIn } from "./person.ts";

/** Every Friday at 16:00. */
export const WEEKLY = {
  on: "time",
  days: { week: ["friday"] },
  times: { at: ["16:00"] },
  timeZone: "Europe/Vienna",
};
export const calls = (list: Array<object>) => `Calls: ${JSON.stringify(list)}`;

/** Asks the agent for these routines, all of them in one message. */
export async function add(
  page: Page,
  path: string,
  routines: Array<{ name: string; instruction?: string; when?: object }>,
) {
  await page.goto(path);
  const list = routines.map(({ name, instruction = "Look.", when = WEEKLY }) => ({
    name: "save_routine",
    input: { name, instruction, when: [when], answersIn: "new_threads" },
  }));
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(calls(list));
  await page.keyboard.press("Enter");
  for (const { name } of routines) {
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
  }
}

/** Gives the agent a tool that reads a mailbox of its own, in which there are these emails. */
export async function connectMail(
  page: Page,
  { workspace, agentId }: { workspace: string; agentId: string },
  messages: Array<{ id: string; from: string; subject: string }>,
) {
  const key = randomUUID();
  await fetch(`${MODELS}/mail/box/${key}`, { method: "PUT", body: JSON.stringify(messages) });
  const place = { workspaceId: workspaceIn(workspace), agentId };
  const server = { workspaceId: place.workspaceId, serverId: randomUUID() };
  await callApi(page, api.toolServers.add, server, {
    name: "Mail",
    address: `${MODELS}/mail/key`,
    agentId: null,
    headers: {},
  });
  await callApi(page, api.toolServers.connect, server, {
    owner: { kind: "workspace" },
    returnTo: `${workspace}/connections/mcp-servers`,
    revision: null,
    label: "Company mail",
    requestId: randomUUID(),
    method: { kind: "key", key },
  });
  const servers = await callApi(page, api.toolServers.listOfAgent, place, null);
  const tools = servers.flatMap(({ accounts }) => accounts.flatMap((account) => account.tools));
  const { newest } = await callApi(page, api.agents.read, place, null);
  await callApi(page, api.toolServers.setToolsOfAgent, place, {
    base: newest.number,
    tools: tools.map((tool) => ({ ...tool, serverId: server.serverId })),
  });
}

/** The row of one in a list of routines. */
export const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
export const act = async (page: Page, name: string, action: string) => {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
};
