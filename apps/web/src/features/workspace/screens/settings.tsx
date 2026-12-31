import { Screen } from "@/components/common/screen";
import { DangerZone } from "@/features/workspace/components/danger-zone";
import { WorkspaceDetails } from "@/features/workspace/components/workspace-details";

export function GeneralSettings() {
  return (
    <Screen title="General">
      <WorkspaceDetails />
      <DangerZone />
    </Screen>
  );
}
