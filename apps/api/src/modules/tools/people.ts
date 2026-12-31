import { mentionedIn } from "@company/shared";
import { namingIn, peopleCalled } from "../workspaces/people-by-name.rules.ts";
import type { Call } from "./tool.ts";
import { noneCalled } from "./wording.text.ts";

const membersOf = async ({ records }: Call) =>
  (await records.members.list()).map(({ userId, user }) => ({ userId, name: user.name }));

/** The member who is meant by a name, or why nobody is. */
export async function memberCalled(call: Call, name: string) {
  const members = await membersOf(call);
  const [member, another] = peopleCalled(members, name);
  if (!member) {
    return noneCalled(
      name,
      ["member", "members"],
      members.map((it) => it.name),
    );
  }
  return another ? `Several members are called “${name}”. Only a person can choose one.` : member;
}

/** A text with `@Ana` for a member as it is saved, and whom it names. Or why it cannot be. */
export async function textNaming(call: Call, text: string) {
  const members = await membersOf(call);
  const { body, unclear } = namingIn(text, members);
  const [first] = unclear;
  if (first !== undefined) {
    return `Several members are called “${first}”. Write the full name, or leave out the @.`;
  }
  const nameOf = (id: string) => members.find(({ userId }) => userId === id)?.name;
  const named = mentionedIn(body).map(({ id }) => ({ id, name: nameOf(id) }));
  // The ID of nobody, or of an agent. Only a person asks another agent.
  return named.every(({ name }) => name !== undefined)
    ? {
        body,
        ids: named.map(({ id }) => id),
        names: named.flatMap(({ name }) => name ?? []),
        nameOf,
      }
    : "Name people with @ and their name, not with an ID.";
}
