import { useQuery } from "@tanstack/react-query";
import { Goal, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { objectivesQuery } from "@/features/projects/api/queries";
import { NewProjectDialog } from "@/features/projects/components/new-project-dialog";
import { ProjectTable } from "@/features/projects/components/project-table";
import { useShell } from "@/hooks/use-shell";

export function ObjectivesScreen() {
  const { workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const newObjective = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New objective
    </Button>
  );
  return (
    <Screen isFilled title="Objectives" actions={newObjective}>
      <Loaded query={useQuery(objectivesQuery(workspace.id))}>
        {(objectives) =>
          objectives.length > 0 ? (
            <ListBody>
              <ProjectTable kind="objective" rows={objectives} />
            </ListBody>
          ) : (
            <EmptyState
              icon={Goal}
              title="No objectives yet"
              body="An objective says what several projects are for."
            >
              {newObjective}
            </EmptyState>
          )
        }
      </Loaded>
      {isAdding ? (
        <NewProjectDialog
          kind="objective"
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}
