import { randomUUID } from "node:crypto";
import { healthName, postUpdateInput, projectKind, workHealth } from "@company/shared";
import { z } from "zod";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { projectWith } from "../by-name.service.ts";
import { addUpdate } from "../updates.service.ts";

const updateInput = z.object({
  kind: projectKind,
  id: z.string(),
  health: workHealth,
  text: z.string(),
});

async function planUpdate(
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
      const text = `Posted an update on the ${kind} “${name}”: ${healthName[health]}.`;
      return saved({ text, project: { kind, id, name } }, data.id);
    },
  };
}

export const postUpdate = writes({
  setting: { title: "Post updates", about: "Says how a project or an objective stands." },
  description:
    "Posts how a project or an objective stands, under your name. Read it and its latest update first. Everyone in the workspace sees the update, also when you work in an Only me thread, and nobody can change or delete it: the next one corrects it.",
  input: updateInput,
  exclusive: () => true,
  ...prepared(planUpdate),
});
