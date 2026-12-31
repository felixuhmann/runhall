import type { z } from "zod";
import { prepared, signerOf, unchanged } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { ended, listOf } from "../../tools/wording.text.ts";
import { trashInput } from "../trash.schemas.ts";
import type { MovedItem } from "../trash.schemas.ts";
import { findMove, namesInTrash, setTrashed } from "../trash.service.ts";
import { itemInWords, namesOf, withOthers } from "../trash.text.ts";

async function planRestore(
  call: Call,
  { kind, id }: z.output<typeof trashInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const move = await findMove(records, kind, id);
  if (!move) {
    const items = await namesInTrash(records, kind);
    return unchanged(
      `There is no ${kind} “${id}” in Trash. ${items.length > 0 ? `In Trash are ${listOf(items)}.` : `No ${kind} is there.`}`,
    );
  }
  if (!move.isTrashed) {
    return unchanged(`This ${kind} is not in Trash.`);
  }
  const { item, along, first } = move;
  if (first) {
    return unchanged(
      `Its customer “${first.name}” (${first.id}) is in Trash. Restore that company first.`,
    );
  }
  const name = itemInWords(item);
  return {
    title: `Restore ${name}`,
    content: {
      kind: "fields",
      fields: along.length > 0 ? [{ name: "Comes back too", value: namesOf(along) }] : [],
    },
    plan: { ids: along.map((other) => other.id) },
    run: async () => {
      await setTrashed(records, signerOf(call), item, false);
      const text = ended(`Restored ${name}${withOthers(along)}`);
      return { output: { text, item } satisfies MovedItem, isDone: true };
    },
  };
}

export const restore = writes({
  setting: {
    title: "Restore from Trash",
    about: "Brings back companies, contacts, deals, issues, projects and objectives.",
  },
  description:
    "Brings back a company, contact, deal, issue, project or objective from Trash, under your name. A company brings back the contacts and deals that went with it. A deal needs its company, so restore that first. id is as for move_to_trash. With an ID that is not there, the answer says what of this kind is in Trash.",
  input: trashInput,
  exclusive: () => true,
  ...prepared(planRestore),
});
