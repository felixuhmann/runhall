import { TRASH_DAYS } from "@company/shared";
import type { z } from "zod";
import { prepared, signerOf, unchanged } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { ended } from "../../tools/wording.text.ts";
import { trashInput } from "../trash.schemas.ts";
import type { MovedItem, TrashKind } from "../trash.schemas.ts";
import { findMove, setTrashed } from "../trash.service.ts";
import { itemInWords, namesOf, withOthers } from "../trash.text.ts";

const FINDERS: Record<TrashKind, string> = {
  company: "find_customers",
  contact: "find_customers",
  deal: "find_deals",
  issue: "find_issues",
  project: "find_projects",
  objective: "find_projects",
};

async function planMove(
  call: Call,
  { kind, id }: z.output<typeof trashInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const move = await findMove(records, kind, id);
  if (!move) {
    return unchanged(`There is no ${kind} “${id}”. Look with ${FINDERS[kind]}.`);
  }
  if (move.isTrashed) {
    return unchanged(`This ${kind} is in Trash already.`);
  }
  const { item, along, stays } = move;
  const name = itemInWords(item);
  return {
    title: `Move ${name} to Trash`,
    content: {
      kind: "fields",
      fields: [
        ...(along.length > 0 ? [{ name: "Goes along", value: namesOf(along) }] : []),
        ...(stays ? [{ name: "Stays", value: stays }] : []),
        { name: "In Trash", value: `${TRASH_DAYS} days. Anyone can restore it there.` },
      ],
    },
    plan: { ids: along.map((other) => other.id) },
    run: async () => {
      await setTrashed(records, signerOf(call), item, true);
      const text = ended(`Moved ${name} to Trash${withOthers(along)}`);
      return { output: { text, item } satisfies MovedItem, isDone: true };
    },
  };
}

/** Starts on Ask, because everyone loses sight of what goes. */
export const moveToTrash = writes({
  setting: {
    title: "Move to Trash",
    about: "Moves companies, contacts, deals, issues, projects and objectives there for 30 days.",
  },
  description:
    "Moves a company, contact, deal, issue, project or objective to Trash for everyone, under your name. After 30 days it is deleted for good. A company takes its contacts and deals along. id is an ID from find_customers, find_deals or find_projects, or the key of an issue, such as FOR-12. Do it only when someone asks for it. To finish work, change its status instead.",
  input: trashInput,
  // Nobody adds a contact or a deal to a company while it goes.
  exclusive: () => true,
  ...prepared(planMove),
});
