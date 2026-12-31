import type { Company } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Plus } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { trailTo } from "@/features/customers/model/address";
import { projectsQuery } from "@/features/projects/api/queries";
import { NewProjectDialog } from "@/features/projects/components/new-project-dialog";
import { ProjectTable } from "@/features/projects/components/project-table";
import { useShell } from "@/hooks/use-shell";

export interface InTab {
  company: Company;
  tabs: ReactNode;
}

export function CompanyProjects({ company, tabs: shown }: InTab) {
  const { workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const add = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New project
    </Button>
  );
  return (
    <Screen
      isFilled
      title={company.name}
      trail={trailTo(workspace.id, "company")}
      actions={add}
      tools={shown}
    >
      <Loaded query={useQuery(projectsQuery(workspace.id))}>
        {(projects) => {
          const own = projects.filter((project) => project.company?.id === company.id);
          return own.length > 0 ? (
            <ListBody>
              <ProjectTable kind="project" rows={own} isOfCompany />
            </ListBody>
          ) : (
            <EmptyState
              icon={Box}
              title="No projects yet"
              body={`Projects show up here when ${company.name} is their customer.`}
            />
          );
        }}
      </Loaded>
      {isAdding ? (
        <NewProjectDialog
          kind="project"
          companyId={company.id}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}
