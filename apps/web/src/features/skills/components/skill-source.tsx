import type { Skill } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { useCheckSkill } from "@/features/skills/api/mutations";
import { skillCheckQuery } from "@/features/skills/api/queries";
import { SkillUpdate } from "@/features/skills/components/skill-update";
import { gitHubLink, shortCommit } from "@/features/skills/model/source";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function SkillSource({
  skill,
  source,
}: {
  skill: Skill;
  source: Extract<Skill["source"], { kind: "github" }>;
}) {
  const { workspace } = useShell();
  const checked = useQuery({
    ...skillCheckQuery(workspace.id, skill.id),
    enabled: !skill.isArchived && skill.canEdit,
  });
  const check = useCheckSkill(workspace.id, skill.id, ({ source: found }) => {
    if (found.kind === "github" && !found.latest) {
      toast.success("There is nothing newer.");
    }
  });
  const error = check.error ?? (check.isSuccess ? null : checked.error);
  const place = [source.owner, source.repo, source.path].filter(Boolean).join("/");
  return (
    <div className="grid grid-cols-1 gap-3">
      <Item variant="outline">
        <ItemContent className="min-w-0 basis-full sm:basis-0">
          <ItemTitle>Source</ItemTitle>
          <p className="text-sm wrap-anywhere text-muted-foreground">
            <a
              href={gitHubLink(source, source.commit)}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-3 hover:text-foreground"
            >
              {place}
            </a>{" "}
            at commit {shortCommit(source.commit)}. It cannot be changed here. Make a copy to change
            it.
          </p>
        </ItemContent>
        {skill.isArchived || !skill.canEdit ? null : (
          <ItemActions>
            <PendingButton
              icon={RefreshCw}
              variant="outline"
              size="sm"
              pending={check.isPending}
              onClick={() => {
                check.mutate();
              }}
            >
              Look for updates
            </PendingButton>
          </ItemActions>
        )}
      </Item>
      {error ? (
        <Alert>
          <TriangleAlert />
          <AlertDescription>
            The last look for updates failed. {explain(error)} The skill here still works.
          </AlertDescription>
        </Alert>
      ) : null}
      {source.latest && !skill.isArchived && skill.canEdit ? (
        <SkillUpdate skill={skill} commit={source.latest} />
      ) : null}
    </div>
  );
}
