import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { endpoints } from "@company/shared";
import { serve } from "@hono/node-server";
import { afterAll, expect, it, vi } from "vite-plus/test";
import { WebSocket } from "ws";
import { screenServer } from "../src/controllers/screen-server.ts";
import { z } from "zod";
import { agentWithComputer, controlServer, giveComputer } from "./control-server.ts";
import { askNew, env, found, join, person, pickModel, startApp } from "./harness.ts";
import type { Person } from "./harness.ts";

const app = startApp();
const server = serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: app.fetch,
  websocket: { server: screenServer() },
});
await once(server, "listening");
const { port } = z.object({ port: z.number() }).parse(server.address());
afterAll(() => {
  server.close();
});
function watch(
  who: Person,
  { workspaceId, conversationId }: { workspaceId: string; conversationId: string },
  origin = env.BASE_URL,
) {
  const url = endpoints.screen.path
    .replace(":workspaceId", workspaceId)
    .replace(":conversationId", conversationId);
  return new WebSocket("ws://127.0.0.1:" + port + url, {
    origin,
    headers: { cookie: who.cookie() },
  });
}
it("relays binary frames for this thread only, until sign-out", async () => {
  const owner = await person("Mira");
  const other = await person("Alex");
  const computer = await controlServer();
  const { workspaceId, agentId } = await agentWithComputer(owner, computer);
  await join(owner, workspaceId, other);
  const thread = await askNew(owner, workspaceId, "Begin", agentId);
  expect(await owner.ask(endpoints.desktop, thread, null)).toEqual({
    state: "awake",
    canDrive: true,
    isPublic: false,
    driver: null,
    recording: null,
  });
  for (const socket of [
    () => watch(other, thread),
    () => watch(owner, thread, "http://elsewhere.test"),
  ]) {
    const [error] = await once(socket(), "error");
    expect(String(error)).toMatch(/40[34]/u);
  }
  expect((await other.call(endpoints.takeOver, thread, null)).status).toBe(404);
  const socket = watch(owner, thread);
  expect(await once(socket, "message")).toEqual([
    Buffer.from("/viewers?person=" + owner.id + "&access=act"),
    true,
  ]);
  socket.send(Buffer.from("frame"));
  expect(await once(socket, "message")).toEqual([Buffer.from("frame"), true]);
  const closed = once(socket, "close");
  await owner.ask(endpoints.takeOver, thread, null);
  expect(computer.driver()?.person).toBe(owner.id);
  await owner.send("POST", "/api/auth/sign-out", {});
  await closed;
  await vi.waitFor(() => expect(computer.driver()).toBeNull(), 5000);
});
it.each(["removal", "losing a role"])(
  "shows who has control and releases the driver on %s",
  async (reason) => {
    const owner = await person("Mira");
    const other = await person("Alex");
    const workspaceId = await found(owner);
    await join(owner, workspaceId, other);
    const agentId = randomUUID();
    const model = await pickModel(owner, workspaceId, "follows");
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name: "Payroll",
        face: "🧮",
        instructions: "Prepare payroll.",
        model,
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    await giveComputer({ workspaceId, agentId, userId: null }, (await controlServer()).port);
    const thread = { workspaceId, conversationId: randomUUID() };
    await owner.ask(endpoints.ask, thread, {
      agentId,
      shared: true,
      question: "Start",
      files: [],
      skills: [],
    });
    const socket = watch(other, thread);
    await once(socket, "message");
    const [first, second] = await Promise.all(
      [owner, other].map((who) => who.ask(endpoints.takeOver, thread, null)),
    );
    if (first?.state !== "awake" || second?.state !== "awake") {
      throw new Error("Missing screen");
    }
    expect(first.driver?.name).toBe(second.driver?.name);
    expect(first.driver?.isYou).toBe(!second.driver?.isYou);
    const winner = first.driver?.isYou ? owner : other;
    const loser = winner === owner ? other : owner;
    expect(await loser.ask(endpoints.handBack, thread, null)).toMatchObject({
      driver: { name: winner.name, isYou: false },
    });
    expect(await winner.ask(endpoints.handBack, thread, null)).toMatchObject({ driver: null });
    await other.ask(endpoints.takeOver, thread, null);
    const closed = once(socket, "close");
    if (reason === "removal") {
      await owner.ask(endpoints.removeMember, { workspaceId, userId: other.id }, null);
    } else {
      const roleId = randomUUID();
      await owner.ask(
        endpoints.saveReadRole,
        { workspaceId, roleId },
        { name: "Finance", unrestricted: false, memberIds: [] },
      );
      await owner.ask(
        endpoints.setAgentRoles,
        { workspaceId, agentId },
        { reads: [roleId], edits: [], base: { reads: [], edits: [] } },
      );
    }
    await closed;
    await vi.waitFor(
      async () =>
        expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({ driver: null }),
      5000,
    );
    expect(await owner.ask(endpoints.takeOver, thread, null)).toMatchObject({
      driver: { isYou: true },
    });
  },
);
