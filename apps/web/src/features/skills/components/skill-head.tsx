import type { Skill } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Download } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { agentsQuery } from "@/features/agents/api/queries";
import { OnlyFor } from "@/features/agents/parts/only-for";
import { useDownloadSkill, useUnarchiveSkill } from "@/features/skills/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function OwnerLink({ owner }: { owner: NonNullable<Skill["owner"]> }) {
  const { workspace } = useShell();
  const agent = useQuery(agentsQuery(workspace.id)).data?.find(({ id }) => id === owner.id);
  return <OnlyFor agent={owner} canEdit={agent?.canEdit === true} />;
}

export function DownloadSkill({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const download = useDownloadSkill(workspace.id, skill.id, skill.newest.number, {
    onLoaded: (content) => {
      const link = document.createElement("a");
      link.href = "data:application/zip;base64," + content;
      link.download = `${skill.name}.zip`;
      link.click();
    },
    onError: (error) => toast.error(explain(error)),
  });
  return (
    <PendingButton
      icon={Download}
      variant="outline"
      size="sm"
      pending={download.isPending}
      onClick={() => {
        download.mutate();
      }}
    >
      Download
    </PendingButton>
  );
}

export function ArchivedSkill({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const bringBack = useUnarchiveSkill(workspace.id, skill.id, ({ name }) => {
    // Said here, since this notice is gone as soon as the skill is loaded again.
    toast.success(`${name} is back.`);
  });
  return (
    <Alert>
      <Archive />
      <AlertDescription>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Nobody can use this skill while it is archived.</span>
          {skill.canEdit ? (
            <PendingButton
              icon={ArchiveRestore}
              size="sm"
              pending={bringBack.isPending}
              onClick={() => {
                bringBack.mutate();
              }}
            >
              Bring back
            </PendingButton>
          ) : null}
        </div>
        {bringBack.error ? <p>{explain(bringBack.error)}</p> : null}
      </AlertDescription>
    </Alert>
  );
}
