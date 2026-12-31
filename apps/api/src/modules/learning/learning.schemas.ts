import { z } from "zod";
import type { Saved } from "../runs/runs.schemas.ts";

const reason = z
  .string()
  .describe("One short line for people, at most 200 characters: what changed and why.");

export const createSkillTool = {
  input: z.object({
    name: z.string().describe("Small letters and hyphens, such as weekly-report."),
    description: z.string().describe("What it does and when to use it."),
    body: z.string(),
    files: z.array(z.object({ path: z.string(), text: z.string() })).optional(),
    reason,
  }),
};
export const changeSkillTool = {
  input: z.object({
    name: z.string(),
    file: z.string().optional(),
    old: z.string().min(1),
    new: z.string(),
    reason,
  }),
};
export const changeSettingsTool = {
  input: z.object({
    name: z.object({ old: z.string(), new: z.string() }).optional(),
    instructions: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
    skills: z
      .object({ on: z.array(z.string()).optional(), off: z.array(z.string()).optional() })
      .optional(),
    reason,
  }),
};

/**
 * Whose words the agent acts on in this step: everyone who wrote what the model read for the first
 * time in its run, also in a note to a teammate or as the reason for a decision. A run that begins
 * with a decision goes on with what was asked before the card. Task reports, other agents and a bare
 * Allow never count.
 */
export function askersOf(saved: Array<Saved & { runId: string }>, step: number): Array<string> {
  const at = (position: number) => saved.find((row) => row.position === position);
  const made = at(step);
  if (made?.event.kind !== "step") {
    return [];
  }
  const { seen } = made.event.content;
  const begins = saved.find(({ runId }) => runId === made.runId)?.position ?? 0;
  const answered =
    saved.findLast(({ event, position }) => event.kind === "step" && position < begins)?.position ??
    0;
  const first = at(begins)?.event;
  const own = saved.filter(
    ({ runId, event, position }) =>
      position <= seen && (runId === made.runId || (event.kind === "note" && position > answered)),
  );
  const before = first?.kind === "decided" ? askersOf(saved, first.content.step) : [];
  const now = own.flatMap(({ event: { kind, content } }) =>
    kind === "question" ||
    kind === "message" ||
    kind === "note" ||
    (kind === "continued" && content.text !== null) ||
    (kind === "decided" &&
      (content.decision.kind === "answer" ||
        (content.decision.kind === "decline" && content.decision.reason !== null)))
      ? [content.by]
      : [],
  );
  return [...before, ...now];
}
