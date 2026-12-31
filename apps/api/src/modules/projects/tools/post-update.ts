import { randomUUID } from "node:crypto";
import { healthName, postUpdateInput, projectKind, workHealth } from "@company/shared";
import { z } from "zod";
import { refused, saved, signerOf } from "../../tools/plan.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { projectWith } from "../by-name.service.ts";
import { addUpdate } from "../updates.service.ts";

export const updateInput = z.object({
  kind: projectKind,
  id: z.string(),
  health: workHealth,
  text: z.string(),
});

export async function planUpdate(
  call: Call,
  { kind, id: given, health, text }: z.output<typeof updateInput>,
): Promise<Approvable | string> {
  const row = await projectWith(call.records, kind, given);
  if (typeof row === "string") {
    return refused(row);
  }
  const { data, error } = postUpdateInput.safeParse({ id: randomUUID(), health, body: text });
  if (error) {
    return refused(problemsIn(error));
  }
  const { id, name } = row;
  return {
    title: `Post an update on the ${kind} “${name}”`,
    content: {
      kind: "fields",
      fields: [
        { name: "Health", value: healthName[health] },
        { name: "Update", value: data.body },
        { name: "Readers", value: "Everyone in the workspace. Nobody can change or delete it." },
      ],
    },
    run: async () => {
      await addUpdate(call.records, signerOf(call), { kind, id }, data);
      return saved({
        text: `Posted an update on the ${kind} “${name}”: ${healthName[health]}.`,
        project: { kind, id, name },
      });
    },
  };
}
