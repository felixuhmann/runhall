import { createRoutineInput } from "@company/shared";
import type { Routine, RoutineSuggestion } from "@company/shared";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useCreateRoutine } from "@/features/routines/api/mutations";
import { choicesOf, refusedIn } from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { routinePath } from "@/features/routines/model/routines";
import { isAsSent } from "@/features/routines/model/suggestions";
import type { Became } from "@/features/routines/parts/form/not-added";
import { useCreate } from "@/hooks/use-create";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** Adds a new routine, or one that an agent suggested. */
export function useAddRoutine({
  agentId,
  isShared,
  values,
  suggestion,
  onClose,
}: {
  agentId: string | null;
  isShared: boolean;
  values: RoutineValues;
  suggestion: RoutineSuggestion | undefined;
  onClose: () => void;
}) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const answersHere = suggestion?.content.answersHere === true;
  // What became of the suggestion while this form was open, when that is not what stands here.
  const [became, setBecame] = useState<Became | null>(null);
  const mutation = useCreateRoutine(suggestion?.id);
  const hasAll = (made: Routine) =>
    isAsSent(made, { agentId, isShared, values }, { userId: me.user.id, answersHere });
  const create = useCreate({
    mutation,
    schema: createRoutineInput,
    what: "routine",
    action: suggestion ? "Add" : "Save",
    fieldOf: () => undefined,
    nameOf: ({ name }) => `“${name}”`,
    // A suggestion is added only once, so another try never makes a second one.
    isAsSent: (made) => suggestion !== undefined || hasAll(made),
    onMade: (made) => {
      if (suggestion && !hasAll(made)) {
        setBecame("yours");
        return;
      }
      onClose();
      if (!suggestion) {
        void navigate(routinePath(workspace.id, made.id));
      }
      toast.success("Routine created");
    },
    ...(suggestion && {
      onTrashed: () => {
        setBecame("trashed");
      },
    }),
    // The form says it at the field.
    onRefused: (error) => {
      if (suggestion && codeOf(error) === "changed_elsewhere") {
        setBecame("others");
        return undefined;
      }
      return refusedIn(error) ? undefined : explain(error);
    },
  });
  return {
    became,
    state: {
      isPending: create.isPending,
      error: mutation.error,
      problem: create.problem.form,
    },
    /** What was wrong with the last try, because it can be right now. */
    forget: () => {
      mutation.reset();
      create.setProblem({});
    },
    send: () => {
      if (agentId !== null) {
        create.send({ ...choicesOf(values), agentId, isShared });
      }
    },
  };
}
