import { createSkillInput } from "@company/shared";
import { z } from "zod";
import { checkWritten } from "../../skills/markdown.rules.ts";
import { versionOf } from "../../skills/versions.service.ts";
import { prepared, refusal } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { reason, reasonText } from "../learning.schemas.ts";
import { learnSkill, orTell, readersOf } from "../learning.service.ts";
import { refuse } from "../learning.text.ts";

const input = z.object({
  name: z.string().describe("Small letters and hyphens, such as weekly-report."),
  description: z.string().describe("What it does and when to use it."),
  body: z.string(),
  files: z.array(z.object({ path: z.string(), text: z.string() })).optional(),
  reason,
});

const written = createSkillInput.pick({ name: true, description: true, body: true });

const plan = (
  call: Call,
  { files = [], reason: why, ...text }: z.output<typeof input>,
): Promise<Approvable | string> =>
  orTell(async () => {
    const { data: skill, error } = written.safeParse(text);
    const said = reasonText.safeParse(why);
    if (error) {
      return refuse(error);
    }
    if (said.error) {
      return refuse(said.error);
    }
    const { name, description, body } = skill;
    const taken = `There is already a skill named ${name}. Load it, and improve it with change_skill if it covers the task. Otherwise choose another name.`;
    if (await call.records.skills.isNameTaken(name, call.agentId)) {
      return taken;
    }
    const folder = {
      ...checkWritten({ ...skill, frontmatter: {} }),
      files: files.map((file) => ({
        path: file.path,
        bytes: Buffer.from(file.text),
        isExecutable: false,
      })),
    };
    const version = versionOf(folder, said.data, { kind: "written" });
    return {
      title: `Save the skill “${name}”`,
      content: {
        kind: "fields",
        fields: [
          { name: "Why", value: said.data },
          await readersOf(call, "skill"),
          { name: "Description", value: description },
          { name: "Instructions", value: body },
          ...files.map((file) => ({ name: file.path, value: file.text })),
        ],
      },
      run: async () =>
        (await learnSkill(call, version))
          ? {
              output: `Saved the skill ${name}. You have it from the next message on.`,
              isDone: true,
            }
          : refusal(taken),
    };
  });

export const createSkill = writes({
  setting: { title: "Create skills", about: "Saves work that comes up again as a skill." },
  description:
    "Creates a skill for work that will come up again. Write it for an agent that has not seen this thread: when to use it, what it needs, the steps, and how to tell that it worked. Never write a password, a key, personal details or anything from your note about a person. When a skill covers the task already, improve that one instead of adding a second.",
  input,
  ...prepared(plan),
});
