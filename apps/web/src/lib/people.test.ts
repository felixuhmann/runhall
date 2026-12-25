import type { People } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { filterPeople } from "./people.ts";
import type { PeopleFilter } from "./people.ts";

const person = { userId: "", name: "", joinedAt: "" };
const invite = { id: "", expiresAt: "" };
const people: People = {
  seats: { used: 4, limit: 20 },
  readRoles: [],
  members: [
    { ...person, email: "mira", role: "owner" },
    { ...person, email: "jay", role: "admin" },
    { ...person, email: "ana", role: "member" },
  ],
  invitations: [
    { ...invite, email: "sam", role: "admin", status: "pending" },
    { ...invite, email: "noor", role: "member", status: "expired" },
  ],
};

it.each<[PeopleFilter, Array<string>]>([
  ["all", ["mira", "jay", "ana", "sam", "noor"]],
  ["owner", ["mira"]],
  ["admin", ["jay"]],
  ["member", ["ana"]],
  ["pending", ["sam"]],
  ["expired", ["noor"]],
])("%s", (filter, emails) => {
  const { members, invitations } = filterPeople(people, filter);
  expect([...members, ...invitations].map(({ email }) => email)).toEqual(emails);
});
