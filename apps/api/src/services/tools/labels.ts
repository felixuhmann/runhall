import { randomUUID } from "node:crypto";
import { createLabelInput } from "@company/shared";
import { z } from "zod";
import { problemsIn } from "../agent-pages.ts";
import { prepared, writes } from "./tool.ts";
import type { Approvable, Call } from "./tool.ts";

async function planLabel({ records }: Call, given: { name: string }): Promise<Approvable | string> {
  const { data: label, error } = createLabelInput.safeParse({ id: randomUUID(), ...given });
  if (error) {
    return `${problemsIn(error)} Nothing was saved.`;
  }
  if (await records.labels.isTaken(label.id, label.name)) {
    return `There is a label called “${label.name}” already. Nothing was saved.`;
  }
  return {
    title: `Create the label “${label.name}”`,
    content: { kind: "fields", fields: [{ name: "For", value: "Issues and companies" }] },
    run: async () => {
      const { id, name } = await records.labels.create(label.id, label.name);
      return { output: { text: `Created the label “${name}”.`, label: { id } }, isDone: true };
    },
  };
}

export const labelTools = {
  create_label: writes({
    setting: { title: "Create labels", about: "Creates labels for issues and companies." },
    description:
      "Creates a label that everyone can put on issues and companies. Use one that exists when it says the same. Nothing gets the label by this: name it in create_issue, change_issue, create_customer or change_customer.",
    input: z.object({ name: z.string() }),
    // Nobody else makes one with the same name in between.
    exclusive: () => true,
    ...prepared(planLabel),
  }),
};
