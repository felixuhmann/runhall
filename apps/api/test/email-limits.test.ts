import { api } from "@company/shared";
import type { Invitation } from "@company/shared";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { bareApp, standIn } from "./bare-app.ts";

// Everyone is signed in, and every email goes out, because there is no database.
vi.mock(import("../src/modules/accounts/auth.service.ts"), async (original) => ({
  ...(await original()),
  createAuth: () =>
    standIn({
      getSession: () =>
        Promise.resolve({
          headers: new Headers(),
          response: { user: { id: "u1" }, session: { id: "s1" } },
        }),
    }),
}));
const ID = "0190a8f0-1234-7abc-8def-0123456789ab";
const sent = async (): Promise<Invitation> => ({
  id: ID,
  email: "mira@runhall.test",
  role: "member",
  status: "pending",
  expiresAt: "2026-01-01T00:00:00.000Z",
});
vi.mock(import("../src/modules/workspaces/people.service.ts"), async (original) => ({
  ...(await original()),
  sendPasswordReset: async () => null,
}));
vi.mock(import("../src/modules/workspaces/invitations.service.ts"), async (original) => ({
  ...(await original()),
  invite: async () => sent(),
  resendInvitation: async () => sent(),
}));

let app = bareApp();
beforeEach(() => {
  app = bareApp();
});

async function send(path: string, input?: object) {
  const response = await app.request(path, {
    method: "POST",
    headers: { origin: "http://runhall.test", "content-type": "application/json" },
    ...(input && { body: JSON.stringify(input) }),
  });
  return response.status;
}
const at = (path: string, workspaceId: string) =>
  path.replace(":workspaceId", workspaceId).replace(":userId", ID).replace(":invitationId", ID);
const invited = { email: "mira@runhall.test", role: "member" };

const ways = [
  { way: "a password reset", path: api.accounts.sendPasswordReset.path, input: undefined },
  { way: "an invitation", path: api.people.invite.path, input: invited },
  { way: "a resent invitation", path: api.people.resendInvitation.path, input: undefined },
];

it.each(ways)("refuses $way that is not valid before it counts", async ({ path, input }) => {
  const [good, wrong] = [at(path, ID), at(path, "none")];
  for (let count = 0; count < 6; count += 1) {
    await expect(send(wrong, input)).resolves.toBe(404);
  }
  for (let count = 0; count < 5; count += 1) {
    await expect(send(good, input)).resolves.toBeLessThan(300);
  }
  await expect(send(good, input)).resolves.toBe(429);
  await expect(send(wrong, input)).resolves.toBe(404);
});

it("refuses the body of an invitation before it counts", async () => {
  const path = at(api.people.invite.path, ID);
  for (let count = 0; count < 5; count += 1) {
    await send(path, invited);
  }
  await expect(send(path, { ...invited, role: "king" })).resolves.toBe(400);
  await expect(send(path, { ...invited, email: "MIRA@runhall.test" })).resolves.toBe(429);
});

it("counts for each app alone", async () => {
  const path = at(api.accounts.sendPasswordReset.path, ID);
  for (let count = 0; count < 6; count += 1) {
    await send(path);
  }
  await expect(send(path)).resolves.toBe(429);
  app = bareApp();
  await expect(send(path)).resolves.toBe(200);
});
