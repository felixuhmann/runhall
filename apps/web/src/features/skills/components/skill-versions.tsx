import type { Skill, SkillVersionSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Loaded } from "@/components/common/feedback";
import { VersionItem } from "@/components/common/version-item";
import { ItemGroup } from "@/components/ui/item";
import { useRestoreSkill } from "@/features/skills/api/mutations";
import { skillVersionQuery, skillVersionsQuery } from "@/features/skills/api/queries";
import { ReadVersion } from "@/features/skills/components/read-version";
import { shortCommit } from "@/features/skills/model/source";
import { useShell } from "@/hooks/use-shell";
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
              <SkillVersionItem key={version.number} skill={skill} version={version} />
            ))}
          </ItemGroup>
        )}
      </Loaded>
    </div>
  );
}

function SkillVersionItem({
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
    <VersionItem
      number={number}
      isCurrent={isCurrent}
      about={
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {[`${by}, ${formatInstant(at)}`, ...notes].join(" · ")}
        </p>
      }
      show={{ text: "Read", label: `Read version ${number}` }}
      restore={isCurrent || skill.isArchived || !skill.canEdit ? null : restore}
    >
      <div className="border-t pt-3">
        <OldVersion skillId={skill.id} number={number} />
      </div>
    </VersionItem>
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
