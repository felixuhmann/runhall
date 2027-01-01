import type { Project } from "@company/shared";
import { useParams } from "react-router";
import { Shown } from "@/components/common/shown";
import { MainContact } from "@/features/customers/components/company-contacts";
import { IssueView } from "@/features/issues/components/issue-view";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { projectQuery } from "@/features/projects/api/queries";
import { ProjectDeals } from "@/features/projects/components/deals";
import { ProjectLinks } from "@/features/projects/components/links";
import { ProjectMilestones } from "@/features/projects/components/milestones";
import { MissingProject } from "@/features/projects/components/missing-project";
import { ProjectFrame, ProjectTabs } from "@/features/projects/components/project-frame";
import { ProjectOverview } from "@/features/projects/components/project-overview";
import { areaOf } from "@/features/projects/model/address";
import type { ProjectTab } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

export function ProjectScreen({ tab }: { tab: ProjectTab }) {
  const { workspace } = useShell();
  const { projectId = "" } = useParams();
  return (
    <Shown
      missing={<MissingProject kind="project" id={projectId} />}
      query={projectQuery(workspace.id, projectId)}
    >
      {(project) =>
        tab === "issues" ? (
          <ProjectIssues key={project.id} project={project} />
        ) : (
          <ProjectFrame key={project.id} project={project} tab={tab}>
            <ProjectOverview
              project={project}
              properties={
                <>
                  {project.company ? <MainContact company={project.company} /> : null}
                  <ProjectDeals project={project} />
                  <ProjectMilestones project={project} />
                  <ProjectLinks project={project} />
                </>
              }
            />
          </ProjectFrame>
        )
      }
    </Shown>
  );
}

function ProjectIssues({ project }: { project: Project }) {
  const { workspace } = useShell();
  return (
    <IssueView
      list={useIssueList()}
      frame={{
        title: project.name,
        trail: [areaOf(workspace.id, "project")],
        tabs: <ProjectTabs project={project} tab="issues" />,
      }}
    />
  );
}
