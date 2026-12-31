import { expect, it } from "vite-plus/test";
import { invitationExpiry, isLive } from "./invitations.rules.ts";

it("keeps an invitation open for seven days and not a moment longer", () => {
  const expiresAt = invitationExpiry(new Date("2027-01-05T09:00:00Z"));
  expect(expiresAt).toEqual(new Date("2027-01-12T09:00:00Z"));
  expect(isLive({ expiresAt }, new Date("2027-01-12T08:59:59Z"))).toBe(true);
  expect(isLive({ expiresAt }, expiresAt)).toBe(false);
});
