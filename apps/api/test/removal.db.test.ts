import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  askNew,
  found,
  join,
  person,
  pickModel,
  unrestricted,
  untilBlocked,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

interface Case {
  owner: Person;
  alex: Person;
  workspaceId: string;
}

it.each<[string, (setup: Case) => Promise<Response>]>([
  [
    "removing a member",
    ({ owner, alex, workspaceId }) =>
      owner.call(endpoints.removeMember, { workspaceId, userId: alex.id }, null),
  ],
  [
    "deleting a workspace",
    ({ owner, workspaceId }) => owner.call(endpoints.deleteWorkspace, { workspaceId }, null),
  ],
])("%s works while a run saves its first step", async (_, remove) => {
  const logged = vi.spyOn(console, "error");
  await work();
  const [owner, alex] = [await person("Owner"), await person("Alex")];
  const workspaceId = await found(owner);
  await join(owner, workspaceId, alex);
  await pickModel(owner, workspaceId, "steps-1-every-1000");
  const { conversationId } = await askNew(alex, workspaceId, "Go");

  const removing = await unrestricted(async (tx) => {
    // The step waits for its place among the events, after it locked the run. Then it counts its
    // usage, and only the first of a month locks the workspace.
    await tx.modelUsage.deleteMany({ where: { workspaceId } });
    const place = { workspaceId, conversationId, position: 2 };
    const { runId } = await tx.event.findFirstOrThrow({ where: { workspaceId, conversationId } });
    await tx.event.createMany({ data: { ...place, runId, kind: "message", content: {} } });
    await untilBlocked(tx);
    const request = remove({ owner, alex, workspaceId });
    await untilBlocked(tx, 2);
    await tx.event.deleteMany({ where: place });
    return [request] as const;
  });
  expect((await removing[0]).status).toBe(200);
  expect(logged).not.toHaveBeenCalled();
});
