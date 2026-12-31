import { TRASH_DAYS } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { agentsPath } from "@/features/agents/model/agents";
import { trashedRoutinesQuery } from "@/features/routines/api/routines";
import { routinesPath } from "@/features/routines/model/routines";
import { RestoreRoutine } from "@/features/routines/parts/restore-routine";
import { useShell } from "@/hooks/use-shell";

const lifetime = `Routines here never run. They are deleted for good ${TRASH_DAYS} days after they were moved here.`;

export function RoutineTrashScreen() {
  const { workspace } = useShell();
  return (
    <Screen
      title="Trash"
      workspace={workspace.name}
      trail={[
        { label: "Agents", to: agentsPath(workspace.id) },
        { label: "Routines", to: routinesPath(workspace.id) },
      ]}
    >
      <Loaded query={useQuery(trashedRoutinesQuery(workspace.id))}>
        {(routines) =>
          routines.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{lifetime}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Agent</TableHead>
                    <TableHead className="max-sm:sr-only">Who has it</TableHead>
                    <TableHead>Time left</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {routines.map((routine) => (
                    <TableRow key={routine.id}>
                      <TableCell className="max-w-28 truncate sm:max-w-96" title={routine.name}>
                        {routine.name}
                      </TableCell>
                      <TableCell className="max-w-20 truncate sm:max-w-48">
                        {routine.agent.name}
                      </TableCell>
                      <TableCell className="max-sm:sr-only">
                        {routine.isShared ? "Everyone with access" : "Only me"}
                      </TableCell>
                      <TableCell>
                        {routine.daysLeft === 1 ? "1 day" : `${routine.daysLeft} days`}
                        <span className="max-sm:sr-only"> left</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <RestoreRoutine routine={routine} isSmall />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          ) : (
            <EmptyState icon={Trash2} title="Trash is empty" body={lifetime} />
          )
        }
      </Loaded>
    </Screen>
  );
}
