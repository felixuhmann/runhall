import { NotSaved } from "@/components/common/conflict";
import { routinePath, routinesPath } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";

const BECAME = {
  yours: "You added this routine already",
  others: "Someone else added this routine already",
  trashed: "This routine was added already and is in Trash now",
};
export type Became = keyof typeof BECAME;

/** What became of a suggestion while its form was open. */
export function NotAdded({ became, routineId }: { became: Became; routineId: string }) {
  const { workspace } = useShell();
  const isTrashed = became === "trashed";
  return (
    <NotSaved
      title={BECAME[became]}
      path={
        isTrashed ? `${routinesPath(workspace.id)}/trash` : routinePath(workspace.id, routineId)
      }
      link={isTrashed ? "Open Trash" : "Open the routine"}
    />
  );
}
