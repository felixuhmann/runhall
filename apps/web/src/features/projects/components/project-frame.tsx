import type { Objective, Project, ProjectKind } from "@company/shared";
import type { ReactNode } from "react";
import { Screen } from "@/components/common/screen";
import { ScreenTabs } from "@/components/common/screen-tabs";
import { ProjectActions } from "@/features/projects/components/project-actions";
import { Updates } from "@/features/projects/components/updates";
import { WriteUpdate } from "@/features/projects/components/write-update";
import { areaOf, projectPath } from "@/features/projects/model/address";
import type { ProjectTab } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

const tabs: Record<ProjectKind, Array<{ value: ProjectTab; label: string }>> = {
  project: [
    { value: "overview", label: "Overview" },
    { value: "issues", label: "Issues" },
    { value: "updates", label: "Updates" },
  ],
  objective: [
    { value: "overview", label: "Overview" },
    { value: "updates", label: "Updates" },
  ],
};

export function ProjectTabs({ project, tab }: { project: Project | Objective; tab: ProjectTab }) {
  const { workspace } = useShell();
  return (
    <ScreenTabs base={projectPath(workspace.id, project)} tab={tab} tabs={tabs[project.kind]} />
  );
}

/** The bar and the tabs around the first tab, which is `children`, or around the updates. */
export function ProjectFrame({
  project,
  tab,
  children,
}: {
  project: Project | Objective;
  tab: ProjectTab;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={project.name}
      trail={[areaOf(workspace.id, project.kind)]}
      actions={
        <>
          <ProjectActions project={project} />
          <WriteUpdate project={project} />
        </>
      }
      tools={<ProjectTabs project={project} tab={tab} />}
    >
      {tab === "overview" ? (
        children
      ) : (
        <div className="h-full overflow-y-auto border-t">
          <div className="mx-auto max-w-3xl px-4 pt-4 pb-16 md:px-8 md:pt-8">
            <Updates project={project} />
          </div>
        </div>
      )}
    </Screen>
  );
}
