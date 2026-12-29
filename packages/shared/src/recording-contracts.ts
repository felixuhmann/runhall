import { z } from "zod";
import { planPause } from "./device-contracts.ts";
import { createSkillInput } from "./skill-contracts.ts";

const id = z.uuid().toLowerCase();

/** One thing that a person did, in words, and the page it happened on. */
export const recordedLine = z.object({ url: z.string(), text: z.string() });

/**
 * The monthly budget of a provider or the weekly one of a person. Both are named as they were called
 * then, because they can be renamed or removed.
 */
export const budgetUsedUp = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("budget_used_up"), provider: z.string() }),
  z.object({ kind: z.literal("weekly_budget_used_up"), person: z.string() }),
]);
/** Why no draft was written. */
export const draftProblem = z.union([
  z.enum(["model_removed", "device_away", "model_failed", "too_long"]),
  budgetUsedUp,
  planPause,
]);

export const ANSWER_LENGTH = 2000;

/** What a model wrote. Its person makes it fit the rules of a skill before they save it. */
export const skillDraft = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
});

/** A task that someone showed. Only they see it, for a day at most. */
export const recording = z.object({
  id,
  conversationId: id,
  at: z.iso.datetime(),
  actions: z.array(recordedLine),
  draft: z.discriminatedUnion("state", [
    z.object({ state: z.literal("writing") }),
    z.object({ state: z.literal("failed"), problem: draftProblem }),
    /** The one thing that the recording leaves open. */
    z.object({ state: z.literal("asking"), question: z.string() }),
    skillDraft.extend({ state: z.literal("ready") }),
  ]),
});
export const recordingSummary = recording.omit({ actions: true, draft: true });

/** An empty answer leaves the question open. */
export const answerDraftInput = z.object({
  answer: z
    .string()
    .trim()
    .max(ANSWER_LENGTH, `Use ${ANSWER_LENGTH.toLocaleString("en")} characters or fewer.`),
});
/** A skill like any that someone writes, with the ID that the browser chose for it. */
export const saveDraftInput = createSkillInput.extend({ skillId: id });

export type Recording = z.infer<typeof recording>;
export type SkillDraft = z.infer<typeof skillDraft>;
export type RecordingSummary = z.infer<typeof recordingSummary>;
export type BudgetUsedUp = z.infer<typeof budgetUsedUp>;
export type DraftProblem = z.infer<typeof draftProblem>;
export type AnswerDraftInput = z.infer<typeof answerDraftInput>;
export type SaveDraftInput = z.infer<typeof saveDraftInput>;
