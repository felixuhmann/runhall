import type { People } from "@company/shared";

export const peopleFilters = [
  { value: "all", label: "All roles" },
  { value: "owner", label: "Owners" },
  { value: "admin", label: "Admins" },
  { value: "member", label: "Members" },
  { value: "pending", label: "Pending invitations" },
  { value: "expired", label: "Expired invitations" },
] as const;

export type PeopleFilter = (typeof peopleFilters)[number]["value"];

/** Roles select people who joined. An invitation is selected by its status. */
export function filterPeople(people: People, filter: PeopleFilter) {
  return {
    members: people.members.filter(({ role }) => filter === "all" || role === filter),
    invitations: people.invitations.filter(({ status }) => filter === "all" || status === filter),
  };
}
