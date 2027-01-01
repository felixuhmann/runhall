import type { Skill, SkillVersionSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, History } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Loaded } from "@/components/common/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { useRestoreSkill } from "@/features/skills/api/mutations";
import { skillVersionQuery, skillVersionsQuery } from "@/features/skills/api/queries";
import { ReadVersion } from "@/features/skills/components/read-version";
import { shortCommit } from "@/features/skills/model/source";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatInstant } from "@/lib/format/time";

export function SkillVersions({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Every change makes a new version. Restoring an old one adds it again as the newest, so
        nothing is lost.
      </p>
      <Loaded query={useQuery(skillVersionsQuery(workspace.id, skill.id))}>
        {(versions) => (
          <ItemGroup>
            {versions.map((version) => (
              <VersionItem key={version.number} skill={skill} version={version} />
            ))}
          </ItemGroup>
        )}
      </Loaded>
    </div>
  );
}

function VersionItem({
  skill,
  version: { number, name, reason, commit, by, at },
}: {
  skill: Skill;
  version: SkillVersionSummary;
}) {
  const { workspace } = useShell();
  const restore = useRestoreSkill(workspace.id, skill.id, number, skill.newest.number);
  const isCurrent = number === skill.newest.number;
  const notes = [
    name === skill.name ? null : `Named ${name}`,
    reason || null,
    commit && `Commit ${shortCommit(commit)}`,
  ].filter(Boolean);
  return (
    <Collapsible render={<Item variant="outline" role="listitem" />}>
      <ItemContent className="min-w-0 basis-full sm:basis-0">
        <ItemTitle>
          Version {number}
          {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
        </ItemTitle>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {[`${by}, ${formatInstant(at)}`, ...notes].join(" · ")}
        </p>
      </ItemContent>
      <ItemActions>
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Read version ${number}`}
              className="group/show"
            />
          }
        >
          <ChevronRight
            aria-hidden
            data-icon="inline-start"
            className="transition-transform group-data-panel-open/show:rotate-90"
          />
          Read
        </CollapsibleTrigger>
        {isCurrent || skill.isArchived || !skill.canEdit ? null : (
          <PendingButton
            icon={History}
            variant="outline"
            size="sm"
            aria-label={`Restore version ${number}`}
            pending={restore.isPending}
            onClick={() => {
              restore.mutate(undefined, {
                onSuccess: ({ newest }) =>
                  toast.success(`Version ${number} is back as version ${newest.number}.`),
                onError: (error) =>
                  toast.error(
                    codeOf(error) === "changed_elsewhere"
                      ? "Someone else just saved a newer version. Look at it before you restore."
                      : explain(error),
                  ),
              });
            }}
          >
            Restore
          </PendingButton>
        )}
      </ItemActions>
      <CollapsibleContent className="basis-full">
        <div className="border-t pt-3">
          <OldVersion skillId={skill.id} number={number} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function OldVersion({ skillId, number }: { skillId: string; number: number }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(skillVersionQuery(workspace.id, skillId, number))}>
      {(version) => <ReadVersion skillId={skillId} version={version} />}
    </Loaded>
  );
}
