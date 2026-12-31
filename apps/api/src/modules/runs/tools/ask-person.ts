import { mentionedIn } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { namingIn, noneCalled, peopleCalled } from "../../issues/filter-by-name.rules.ts";
import { asks } from "../../tools/tool.ts";
import type { Call } from "../../tools/tool.ts";

const text = (length: number) => z.string().trim().min(1).max(length);

const membersOf = async ({ records }: Call) =>
  (await records.members()).map(({ userId, user }) => ({ userId, name: user.name }));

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

/** Someone who can open the thread, by the name the model knows them by. */
async function readerNamed(
  { reader, agentId }: Pick<Call, "reader" | "agentId">,
  records: WorkspaceRecords,
  name: string,
) {
  const named = (await records.members()).filter(
    ({ user }) => user.name.toLowerCase() === name.toLowerCase(),
  );
  const only = "userId" in reader ? reader.userId : reader.privateTo;
  for (const { userId } of named) {
    const canRead =
      only === null
        ? await records.actingAs(
            userId,
            async () => (await records.agents.find(agentId))?.canUse === true,
          )
        : userId === only;
    if (canRead) {
      return userId;
    }
  }
  return null;
}

export const peopleTools = {
  ask_person: asks({
    description:
      "Shows the people in this thread a card with up to 4 questions. Use it when you need a decision or a fact you cannot find. Decide small things yourself and say what you chose. Give each question 2 to 4 choices with the one you recommend first, or none. The card has a field for an own answer, so do not add “Other”. Name a person only if one of them has to answer. Do not ask whether you may use a tool: call it, and Runhall asks if it must. You do not wait: do what does not depend on the answer, say what you need, and end your answer.",
    input: z.object({
      questions: z
        .array(
          z.object({
            question: text(1000),
            choices: z
              .array(text(200))
              .max(4)
              .refine((choices) => choices.length !== 1, "Give no choices or 2 to 4."),
          }),
        )
        .min(1)
        .max(4),
      person: text(80).optional(),
    }),
    card: async (call, { questions, person }) => {
      const askedId =
        person === undefined ? undefined : await readerNamed(call, call.records, person);
      if (askedId === null) {
        return `Nobody called “${person ?? ""}” can open this thread. Nothing was asked. Leave out person to ask everyone here.`;
      }
      const [first] = questions;
      return {
        title: questions.length === 1 && first ? first.question : `${questions.length} questions`,
        content: { kind: "questions", questions },
        ...(askedId !== undefined && { askedId }),
      };
    },
  }),
};
