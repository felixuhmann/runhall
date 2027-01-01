import type { Objective, Project } from "@company/shared";
import type { ReactNode } from "react";
import { DetailLayout } from "@/components/common/detail-layout";
import { ProjectActivity } from "@/features/projects/components/activity";
import { HomePage } from "@/features/projects/components/home-page";
import { ProjectProperties } from "@/features/projects/components/properties";
import { ProjectTitle } from "@/features/projects/components/title";
import { LatestUpdate } from "@/features/projects/components/updates";

/** The first tab. `children` stands between the latest update and the home page. */
export function ProjectOverview({
  project,
  properties,
  children,
}: {
  project: Project | Objective;
  properties: ReactNode;
  children?: ReactNode;
}) {
  return (
    <DetailLayout
      text={
        <>
          <ProjectTitle project={project} />
          <LatestUpdate project={project} />
          {children}
          {project.home ? <HomePage key={project.home.id} home={project.home} /> : null}
        </>
      }
      properties={
        <>
          <ProjectProperties project={project} />
          {properties}
        </>
      }
      activity={<ProjectActivity project={project} />}
    />
  );
}
