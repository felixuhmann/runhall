import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useCustomer } from "@/features/customers/parts/company-picker";
import { useDeal } from "@/features/deals/parts/deal-picker";
import { stillThere } from "@/features/issues/model/new-issue";
import type { Known } from "@/features/issues/model/new-issue";
import type { IssueStart } from "@/features/issues/model/start";
import { useIssueForm } from "@/features/issues/parts/use-issue-form";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";

const empty = { title: "", body: "" };

/** A new issue while someone writes it. Others can take away what is chosen at any time. */
export function useNewIssue({
  start,
  labels,
  projects,
  isFollowUp,
  onCreated,
}: Pick<Known, "labels" | "projects"> & {
  start: IssueStart;
  /** Whether it has to belong to a deal. */
  isFollowUp: boolean;
  onCreated: (made: Issue) => void;
}) {
  const { workspace } = useShell();
  const [text, setText] = useState(empty);
  const [chosen, setChosen] = useState(start);
  const { data: people } = useQuery({ ...peopleQuery(workspace.id), refetchInterval: 5000 });
  const { deal, isGone: isDealGone } = useDeal(chosen.dealId);
  const { isGone: isCompanyGone } = useCustomer(chosen.companyId);
  const { there, given, lost } = stillThere(chosen, {
    labels,
    projects,
    members: people?.members,
    deal,
    isDealGone,
    isCompanyGone,
  });
  const create = useIssueForm({
    action: isFollowUp ? "Create follow-up" : "Create issue",
    onCreated: (made) => {
      setText(empty);
      draft.set(false);
      onCreated(made);
    },
  });
  const draft = useFormDraft(
    Boolean(text.title || text.body),
    [text.title, text.body].join("\n\n"),
    create.isPending,
  );
  return {
    text,
    setText,
    /** The choices without what is gone. */
    values: { ...chosen, ...there },
    choose: (next: Partial<IssueStart>) => {
      setChosen({ ...chosen, ...next });
    },
    /** The customer of its project or deal. Without one, the chosen one counts. */
    given,
    lost,
    create,
    draft,
    submit: () => {
      if (isFollowUp && there.dealId === null) {
        create.setProblem({ form: "Choose the deal that this follows up." });
        return;
      }
      const isSent = create.send({
        ...text,
        ...chosen,
        ...there,
        companyId: given === null ? there.companyId : null,
      });
      // Whoever creates it has read what is lost.
      if (isSent) {
        setChosen({ ...chosen, ...there });
      }
    },
  };
}
