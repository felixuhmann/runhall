import type { Skill } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import { Link } from "react-router";
import { KeptText } from "@/components/common/kept-text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { agentsQuery } from "@/features/agents/api/queries";
import { EditSkill } from "@/features/skills/components/edit-skill";
import { ReadVersion } from "@/features/skills/components/read-version";
import { ArchiveItem, CopyItem, TeamItem } from "@/features/skills/components/skill-actions";
import { SkillSource } from "@/features/skills/components/skill-source";
import { skillPath } from "@/features/skills/model/address";
import { isSameSkill, valuesOf } from "@/features/skills/model/skill";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";
import { useVersionedDraft } from "@/hooks/use-versioned-draft";

export function SkillText({ skill }: { skill: Skill }) {
  const isUsed = skill.forAll || skill.agents.length > 0;
  const { workspace } = useShell();
  const agents = useQuery(agentsQuery(workspace.id));
  const draft = useVersionedDraft({
    now: skill,
    valuesOf,
    isSame: isSameSkill,
    isNewer: (now, seen) => now.newest.number !== seen.newest.number,
  });
  return (
    <div className="grid grid-cols-1 gap-8">
      {skill.isArchived ? null : (
        <SkillNeeds names={skill.requires} agentId={skill.owner?.id ?? null} />
      )}
      {isUsed || skill.isArchived ? null : (
        <Alert>
          <Bot />
          <AlertDescription>
            <span className="wrap-anywhere">
              No agent of yours has it switched on.{" "}
              {agents.data?.some(({ canEdit }) => canEdit) ? (
                <>
                  <Link to={`${skillPath(workspace.id, skill.id)}/agents`}>Choose agents</Link> or
                  start
                </>
              ) : (
                "Start"
              )}{" "}
              it anywhere with /{skill.name}.
            </span>
          </AlertDescription>
        </Alert>
      )}
      {skill.source.kind === "github" ? <SkillSource skill={skill} source={skill.source} /> : null}
      {skill.canEdit || !skill.owner ? null : (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          Whoever can edit {skill.owner.name} changes this skill.
        </p>
      )}
      {skill.source.kind === "github" || !skill.canEdit ? (
        <>
          {/* Someone else took their right to change it away while they were writing. */}
          {draft.isUnsaved ? <KeptText /> : null}
          <ReadVersion skillId={skill.id} version={skill.newest} />
        </>
      ) : (
        <EditSkill skill={skill} draft={draft} />
      )}
      {skill.isArchived ? null : (
        <div className="grid gap-3">
          <CopyItem skill={skill} />
          {skill.canEdit && (skill.isMine || skill.owner) ? <TeamItem skill={skill} /> : null}
          {skill.canEdit ? <ArchiveItem skill={skill} onArchived={draft.forget} /> : null}
        </div>
      )}
    </div>
  );
}
