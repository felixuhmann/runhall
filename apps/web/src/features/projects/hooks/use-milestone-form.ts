import type { MilestoneInput } from "@company/shared";
import { useState } from "react";
import { milestoneIn, readMilestone } from "@/features/projects/model/milestones";
import type { OpenMilestone } from "@/features/projects/model/milestones";
import { useFormDraft } from "@/hooks/use-form-draft";
import { rebase } from "@/lib/rebase";
import type { ProjectEdit } from "./use-project-edit.ts";

const empty: MilestoneInput = { name: "", dueOn: "" };

/** A milestone while someone writes it. Somebody else can change or delete it meanwhile. */
export function useMilestoneForm(
  { id, start }: OpenMilestone,
  { send, isPending }: ProjectEdit,
  onSaved: () => void,
) {
  /** How it stood for this person. */
  const [seen, setSeen] = useState(start);
  const [values, setValues] = useState(start ?? empty);
  /** What somebody else did to it meanwhile. */
  const [late, setLate] = useState<"changed" | "deleted" | null>(null);
  const [problems, setProblems] = useState<Partial<MilestoneInput>>({});
  const known = seen ?? empty;
  const draft = useFormDraft(
    values.name !== known.name || values.dueOn !== known.dueOn,
    [values.name, values.dueOn].join("\n\n"),
    isPending,
  );
  const submit = async () => {
    const { data, problems: found } = readMilestone(values);
    setProblems(found);
    if (!data) {
      return;
    }
    const answer = await send({ property: "milestone", id, from: seen, to: data });
    if (answer.isSaved) {
      onSaved();
      return;
    }
    if (answer.now === null) {
      return;
    }
    const now = milestoneIn(answer.now, id);
    if (now === null) {
      setLate("deleted");
      return;
    }
    // What this person left alone follows the newer one, so that Save does not turn it back.
    setValues(rebase(values, known, now));
    setSeen(now);
    setLate("changed");
  };
  return { values, setValues, known, late, problems, draft, submit };
}
