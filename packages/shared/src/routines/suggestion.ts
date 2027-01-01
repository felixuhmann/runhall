import { z } from "zod";
import { namedAgent } from "../names.ts";
import { id } from "../primitives.ts";
import { person, routineSettings } from "./routine.ts";
import { routineChoices } from "./saving.ts";

/** What an agent proposes: the settings of a routine, for whom it is and where it answers. */
export const suggestedRoutine = routineChoices.extend({
  isShared: routineSettings.shape.isShared,
  /** Whether every run answers in the thread of the suggestion, and not in a new one. */
  answersHere: z.boolean(),
});
export type SuggestedRoutine = z.infer<typeof suggestedRoutine>;

/** Someone can still add one that was dismissed, when their form was open at that time. */
const suggestionState = z.enum(["open", "added", "dismissed"]);

/**
 * A routine that an agent proposed in a thread, for whoever sees that. It does nothing until a person
 * adds it, and then the routine has its ID.
 */
export const routineSuggestion = z.object({
  id,
  state: suggestionState,
  /** Who added or dismissed it. Null while it is open. */
  settledBy: person.nullable(),
  agent: namedAgent,
  conversationId: id,
  /** With what its starts name as it is called now. Who can no longer use the agent is left out. */
  content: suggestedRoutine,
  /** Those in `alsoHear` of the content. */
  alsoHear: z.array(person),
});
export type RoutineSuggestion = z.infer<typeof routineSuggestion>;
