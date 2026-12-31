import { createProjectInput } from "@company/shared";
import type { Objective, Project } from "@company/shared";
import { Title } from "@/components/common/title";
import { useProjectEdit } from "@/features/projects/hooks/use-project-edit";
import { savesText } from "@/hooks/use-edit";

const { name: nameInput, summary: summaryInput } = createProjectInput.shape;

export function ProjectTitle({ project }: { project: Project | Objective }) {
  const { kind, name, summary } = project;
  const edit = useProjectEdit(project);
  return (
    <Title
      name={name}
      line={summary}
      lineName="summary"
      edit={edit}
      nameDialog={{
        title: `Name of the ${kind}`,
        description: "Its home page keeps its own title.",
        read: (text) => nameInput.safeParse(text),
        save: savesText(
          (to: string, from) => edit.send({ property: "name", from, to }),
          (now) => now.name,
        ),
      }}
      lineDialog={{
        title: "Summary",
        description: "One line about what it is for. Lists and agents show it.",
        read: (text) => summaryInput.safeParse(text.trim() || null),
        save: savesText(
          (to: string | null, seen) => edit.send({ property: "summary", from: seen || null, to }),
          (now) => now.summary,
        ),
      }}
    />
  );
}
