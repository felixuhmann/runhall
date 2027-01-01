import { useParams } from "react-router";
import { Shown } from "@/components/common/shown";
import { objectiveQuery } from "@/features/projects/api/queries";
import { MissingProject } from "@/features/projects/components/missing-project";
import { ProjectFrame } from "@/features/projects/components/project-frame";
import { ProjectOverview } from "@/features/projects/components/project-overview";
import { ObjectiveProgress, ServedBy } from "@/features/projects/components/served-by";
import type { ProjectTab } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

export function ObjectiveScreen({ tab }: { tab: Exclude<ProjectTab, "issues"> }) {
  const { workspace } = useShell();
  const { objectiveId = "" } = useParams();
  return (
    <Shown
      missing={<MissingProject kind="objective" id={objectiveId} />}
      query={objectiveQuery(workspace.id, objectiveId)}
    >
      {(objective) => (
        <ProjectFrame key={objective.id} project={objective} tab={tab}>
          <ProjectOverview
            project={objective}
            properties={<ObjectiveProgress objective={objective} />}
          >
            <ServedBy objective={objective} />
          </ProjectOverview>
        </ProjectFrame>
      )}
    </Shown>
  );
}
