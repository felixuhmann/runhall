import { Box, CircleCheck, Layers, ListFilter, Plus, X } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { projectsPath } from "@/features/projects/model/address";
import type { ProjectView } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

const nothing = {
  mine: {
    icon: Box,
    title: "You lead no project",
    body: "Projects with you as their lead show up here.",
  },
  "at-risk": {
    icon: CircleCheck,
    title: "No projects at risk",
    body: "Open projects show up here when their latest update says At risk or Off track.",
  },
};

/** Says why a list has no projects. */
export function NoProjects({
  view,
  isFiltered,
  onClear,
  onAdd,
}: {
  view: Exclude<ProjectView, "trash">;
  /** Whether the view has some, and only the filters hide them. */
  isFiltered: boolean;
  onClear: () => void;
  onAdd: () => void;
}) {
  const { workspace } = useShell();
  if (isFiltered) {
    return (
      <EmptyState
        icon={ListFilter}
        title="No projects match these filters"
        body="Other projects in this list are hidden by them."
      >
        <Button variant="outline" onClick={onClear}>
          <X aria-hidden data-icon="inline-start" />
          Clear filters
        </Button>
      </EmptyState>
    );
  }
  return view === "all" ? (
    <EmptyState
      icon={Box}
      title="No projects yet"
      body="A project holds the issues, milestones and pages of one piece of work."
    >
      <Button onClick={onAdd}>
        <Plus aria-hidden data-icon="inline-start" />
        New project
      </Button>
    </EmptyState>
  ) : (
    <EmptyState {...nothing[view]}>
      <LinkButton icon={Layers} variant="outline" to={projectsPath(workspace.id)}>
        All projects
      </LinkButton>
    </EmptyState>
  );
}
