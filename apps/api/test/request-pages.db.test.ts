import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import {
  allow,
  calls,
  cards,
  jay,
  onlyCard,
  owner,
  team as teamWithAgent,
  untilSaid,
} from "./cards.ts";
import { addPage, read, say, stored, untilRun } from "./harness.ts";

const write = (title: string, readers: "everyone" | { roles: Array<string> }, more = {}) => ({
  name: "write_page",
  input: { title, body: "Costs *fell*.", readers, ...more },
});
const edit = (pageId: string, ...edits: Array<{ old: string; new: string }>) => ({
  name: "edit_page",
  input: { pageId, edits },
});

/** The agent asks before it writes, and there is a role that Mira and the agent hold. */
async function team() {
  const all = await teamWithAgent();
  const { workspaceId, create, setRule } = all;
  const roleId = randomUUID();
  const saveRole = (id: string, name: string) =>
    owner.ask(
      endpoints.saveReadRole,
      { workspaceId, roleId: id },
      { name, unrestricted: false, memberIds: [owner.id, jay.id] },
    );
  await saveRole(roleId, "Finance");
  const agentId = await create("Desk", { kind: "public", reads: [roleId], edits: [] });
  await setRule("ask", "on", agentId, "write_page");
  await setRule("ask", "on", agentId, "edit_page");
  const contentOf = (requestId: string) =>
    owner.ask(endpoints.requestContent, { workspaceId, requestId }, null);
  const pages = () => owner.ask(endpoints.pages, { workspaceId }, null);
  const page = (pageId: string) => owner.ask(endpoints.page, { workspaceId, pageId }, null);
  return { ...all, agentId, roleId, saveRole, contentOf, pages, page };
}

it("writes the page that the card showed, and answers messages until then", async () => {
  const { ask, agentId, workspaceId, contentOf, pages, page } = await team();
  const { id: parentId } = await addPage(owner, workspaceId, { title: "Reports", body: "" });
  const target = await ask(calls(write(" May ", { roles: ["finance"] }, { parentId })), agentId);
  const card = await onlyCard(target);
  expect(card).toMatchObject({ title: "Write the page “May”", state: "open" });
  await expect(contentOf(card.id)).resolves.toEqual({
    kind: "page",
    title: "May",
    body: "Costs *fell*.",
    parent: "Reports",
    readers: { people: [], roles: ["Finance"] },
  });
  await say(owner, target, "Are you there?");
  await untilSaid(target, "I read your message.");
  expect((await read(owner, target)).requests).toMatchObject([{ state: "open" }]);
  expect((await pages()).map(({ title }) => title)).not.toContain("May");

  await allow(jay, target, card);
  const { events, requests } = await untilSaid(target, "Created the page");
  expect(requests).toMatchObject([{ state: "allowed", isDone: true }]);
  const saved = (await pages()).find(({ title }) => title === "May");
  expect(saved).toMatchObject({ parentId, restricted: true });
  await expect(page(saved?.id ?? "")).resolves.toMatchObject({
    body: "Costs *fell*.",
    lastEdit: { by: { name: "Desk" } },
  });
  // The thread leads to the page, like a call that needed nobody.
  expect(events).toContainEqual({
    position: expect.any(Number),
    kind: "result",
    change: {
      kind: "page",
      isNew: true,
      page: { id: saved?.id, title: "May", readers: { people: [], roles: ["Finance"] } },
    },
  });
  expect(events.filter((it) => it.kind === "result" && it.change)).toHaveLength(1);
});

it("changes the passage that the card showed, also when the rest of the page is newer", async () => {
  const { ask, agentId, workspaceId, contentOf, page } = await team();
  const saved = await addPage(owner, workspaceId, { title: "Plan", body: "One. Two." });
  const change = { old: "Two", new: "2" };
  const target = await ask(calls(edit(saved.id, change)), agentId);
  const card = await onlyCard(target);
  await expect(contentOf(card.id)).resolves.toEqual({
    kind: "edits",
    page: { id: saved.id, title: "Plan" },
    edits: [change],
    readers: "everyone",
  });
  await owner.ask(
    endpoints.savePage,
    { workspaceId, pageId: saved.id },
    { title: "Plan", body: "Zero. One. Two.", baseRevision: saved.revision },
  );
  await allow(jay, target, card);
  await untilSaid(target, "Saved the page");
  await expect(page(saved.id)).resolves.toMatchObject({ body: "Zero. One. 2." });
});

it("saves nothing when the passage is gone by then, and tells the agent why", async () => {
  const { ask, agentId, workspaceId, page } = await team();
  const saved = await addPage(owner, workspaceId, { title: "Plan", body: "One. Two." });
  const target = await ask(calls(edit(saved.id, { old: "Two", new: "2" })), agentId);
  const card = await onlyCard(target);
  await owner.ask(
    endpoints.savePage,
    { workspaceId, pageId: saved.id },
    { title: "Plan", body: "One.", baseRevision: saved.revision },
  );
  await allow(jay, target, card);
  const { requests } = await untilSaid(target, "Read the page again. Nothing was saved.");
  expect(requests).toMatchObject([{ state: "allowed", isDone: false }]);
  await expect(page(saved.id)).resolves.toMatchObject({ body: "One.", revision: 2 });
});

it.each([
  [
    "has another name",
    "There is no role",
    async ({ saveRole, roleId }: Awaited<ReturnType<typeof team>>) => saveRole(roleId, "Board"),
  ],
  [
    "is another one of the same name",
    "What the card named has changed since",
    async ({ saveRole, roleId }: Awaited<ReturnType<typeof team>>) => {
      await saveRole(roleId, "Old");
      await saveRole(randomUUID(), "Finance");
    },
  ],
] as const)("writes nothing when the role on the card %s by then", async (_, why, change) => {
  const all = await team();
  const { ask, create, setRule, pages } = all;
  // The page of a private agent always opens to its person, so nothing but the role can be wrong.
  const own = await create("Helper", { kind: "private" });
  await setRule("ask", "on", own, "write_page");
  const call = calls(write("May", { roles: ["Finance"] }));
  const target = await ask(call, own, owner, false);
  const card = await onlyCard(target);
  await change(all);
  await allow(owner, target, card);
  const { requests } = await untilSaid(target, why);
  expect(requests).toMatchObject([{ state: "allowed", isDone: false }]);
  expect((await pages()).map(({ title }) => title)).not.toContain("May");
});

it("asks anew when other people can read the page by then", async () => {
  const { ask, agentId, workspaceId, roleId, contentOf, page } = await team();
  const saved = await addPage(owner, workspaceId, { title: "Plan", body: "One. Two." });
  const call = calls(edit(saved.id, { old: "Two", new: "2" }));
  const target = await ask(call, agentId);
  const card = await onlyCard(target);
  await owner.ask(
    endpoints.setPageAccess,
    { workspaceId, pageId: saved.id },
    {
      access: { kind: "selected", readerIds: [], roleIds: [roleId] },
      base: { kind: "everyone" },
    },
  );
  await allow(jay, target, card);
  await untilSaid(target, "What the card named has changed since");
  await expect(page(saved.id)).resolves.toMatchObject({ body: "One. Two." });
  await say(owner, target, call);
  await untilRun(owner, target, "complete");
  const [, second] = await cards(target, 2);
  await expect(contentOf(second?.id ?? "")).resolves.toMatchObject({
    readers: { people: ["Mira"], roles: ["Finance"] },
  });
  await allow(jay, target, { id: second?.id ?? "" });
  await untilSaid(target, "Saved the page");
});

it("asks nobody about a page it could not write, and names the person of a private agent", async () => {
  const { ask, agentId, create, setRule, contentOf, workspaceId } = await team();
  const refused = await ask(calls(write("May", { roles: ["Nobody"] })), agentId);
  await cards(refused, 0);
  const own = await create("Helper", { kind: "private" });
  await setRule("ask", "on", own, "write_page");
  const target = await ask(calls(write("May", { roles: ["Finance"] })), own, owner, false);
  const card = await onlyCard(target);
  await expect(contentOf(card.id)).resolves.toMatchObject({
    readers: { people: ["Mira"], roles: ["Finance"] },
  });
  expect((await stored(workspaceId)).requests).toHaveLength(1);
});
