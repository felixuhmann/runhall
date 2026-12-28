import { createProjectInput } from "@company/shared";
import type { Objective, Project } from "@company/shared";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { TextDialog } from "@/components/projects/text-dialog";
import { Button } from "@/components/ui/button";
import { useProjectEdit } from "@/hooks/use-project-edit";
import type { ProjectChange } from "@/hooks/use-project-edit";

const { name: nameInput, summary: summaryInput } = createProjectInput.shape;

const textOf = (project: Project | Objective, { property }: { property: "name" | "summary" }) =>
  project[property] ?? "";

/** The name and the summary, each with a dialog to change it. */
export function ProjectTitle({ project }: { project: Project | Objective }) {
  const { kind, name, summary } = project;
  const [open, setOpen] = useState<"name" | "summary" | null>(null);
  const edit = useProjectEdit(project);
  const ask = (what: "name" | "summary") => () => {
    setOpen(what);
  };
  const close = () => {
    setOpen(null);
  };
  const save = async (input: ProjectChange & { property: "name" | "summary" }) => {
    const answer = await edit.send(input);
    return answer.isSaved ? answer : { ...answer, now: answer.now && textOf(answer.now, input) };
  };
  return (
    <div className="grid gap-1">
      <div className="flex items-start gap-2">
        <p className="min-w-0 text-3xl font-semibold tracking-tight wrap-anywhere">{name}</p>
        <Button
          variant="ghost"
          size="icon-sm"
          className="mt-1"
          aria-label="Edit name"
          title="Edit name"
          onClick={ask("name")}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
      <div className="flex items-start gap-2">
        {summary === null ? null : (
          <p className="min-w-0 pt-0.5 text-muted-foreground wrap-anywhere">{summary}</p>
        )}
        {/* One button for both, so that the focus finds it again after the first summary. */}
        <Button
          variant="ghost"
          size={summary === null ? "sm" : "icon-sm"}
          className={summary === null ? "-ml-2.5" : ""}
          aria-label={summary === null ? undefined : "Edit summary"}
          title={summary === null ? undefined : "Edit summary"}
          onClick={ask("summary")}
        >
          {summary === null ? (
            <>
              <Plus aria-hidden data-icon="inline-start" />
              Add summary
            </>
          ) : (
            <Pencil aria-hidden />
          )}
        </Button>
      </div>
      {open === "name" ? (
        <TextDialog
          title={`Name of the ${kind}`}
          description="Its home page keeps its own title."
          label="Name"
          start={name}
          read={(text) => nameInput.safeParse(text)}
          edit={edit}
          save={(to, from) => save({ property: "name", from, to })}
          onClose={close}
        />
      ) : null}
      {open === "summary" ? (
        <TextDialog
          title="Summary"
          description="One line about what it is for. Lists and agents show it."
          label="Summary"
          start={summary ?? ""}
          read={(text) => summaryInput.safeParse(text.trim() || null)}
          edit={edit}
          save={(to, seen) => save({ property: "summary", from: seen || null, to })}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
