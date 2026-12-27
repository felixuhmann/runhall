import type { SaveDraftInput } from "@company/shared";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor } from "./runtime.ts";

/**
 * STEP 15, SECOND HALF: skills are not here yet. This is the only place that has to change for them.
 * Add the skill in this transaction, as `createSkill` in `services/skills.ts` does it, with
 * `source: { kind: "written" }` and no files. The caller deletes the recording afterwards, so that
 * both happen or neither. Until then nothing is saved, and the draft stays.
 */
export function saveTaughtSkill(
  _entry: Entry,
  _actor: Actor,
  _skill: SaveDraftInput,
): Promise<void> {
  return Promise.reject(new Problem("no_skills_yet"));
}
