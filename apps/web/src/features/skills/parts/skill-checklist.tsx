import type { SkillSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Blocks, Package, Plus } from "lucide-react";
import { Link } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Checklist, ChecklistItem, toggled } from "@/components/common/checklist";
import { CommandGroup } from "@/components/ui/command";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { skillsQuery } from "@/features/skills/api/queries";
import { audienceSearch, pluginsPath, skillsPath } from "@/features/skills/model/address";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";

/** Why it is on or not used, or what it does when there is nothing to say about that. */
function noteOn(
  { isArchived, owner, forAll, isMine, description }: SkillSummary,
  isLearned: boolean,
): string {
  if (isArchived) {
    return "Archived, so it is not used";
  }
  if (isLearned) {
    return "Learned it, so it always has it";
  }
  if (owner) {
    return "Only for this agent, so it always has it";
  }
  if (forAll) {
    return "On for every agent";
  }
  return isMine ? "Yours, so it works only in your own threads" : description;
}

/** Adds one for this agent alone. */
function AddSkills({ agentId }: { agentId: string }) {
  const { workspace } = useShell();
  const search = audienceSearch({ kind: "agent", agentId });
  return (
    <div className="flex flex-wrap gap-2">
      <LinkButton
        icon={Plus}
        size="sm"
        variant="outline"
        to={`${skillsPath(workspace.id)}/new${search}`}
      >
        Add skill
      </LinkButton>
      <LinkButton
        icon={Package}
        size="sm"
        variant="outline"
        to={`${pluginsPath(workspace.id)}/new${search}`}
      >
        Add plugin
      </LinkButton>
    </div>
  );
}

/** The skills that an agent knows from the start. */
export function SkillChecklist({
  agentId,
  chosen,
  isPublic,
  canAdd,
  onChange,
}: {
  /** Null for a new one. */
  agentId: string | null;
  chosen: Array<string>;
  isPublic: boolean;
  /** Whether the person can add a skill or a plugin for this agent alone. */
  canAdd: boolean;
  onChange: (skillIds: Array<string>) => void;
}) {
  const { workspace } = useShell();
  const { data: skills } = useQuery(skillsQuery(workspace.id));
  if (!skills) {
    return null;
  }
  const shown = skills.filter(
    ({ id, isArchived, isMine, owner }) =>
      chosen.includes(id) ||
      (!isArchived && (!owner || owner.id === agentId) && !(isMine && isPublic)),
  );
  const isMaker = (maker: string | null) => maker !== null && maker === agentId;
  const isAlwaysOn = ({ forAll, maker, owner }: SkillSummary) =>
    forAll || owner !== null || isMaker(maker);
  const hidden = chosen.filter((id) => !skills.some((skill) => skill.id === id)).length;
  return (
    <Field>
      <FieldTitle>Skills</FieldTitle>
      {shown.length > 0 ? (
        <Checklist label="Skills" placeholder="Find a skill">
          <CommandGroup>
            {shown.map((skill) => {
              const { id, name, description } = skill;
              return (
                <ChecklistItem
                  key={id}
                  value={id}
                  keywords={[name, description]}
                  isChecked={isAlwaysOn(skill) || chosen.includes(id)}
                  disabled={isAlwaysOn(skill) && !chosen.includes(id)}
                  onSelect={(skillId) => {
                    onChange(toggled(chosen, skillId));
                  }}
                >
                  <Blocks aria-hidden />
                  <span className="grid min-w-0">
                    <span className="truncate">{name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {noteOn(skill, isMaker(skill.maker))}
                    </span>
                  </span>
                </ChecklistItem>
              );
            })}
          </CommandGroup>
        </Checklist>
      ) : null}
      {isPublic && !agentId ? null : (
        <SkillNeeds
          agentId={agentId}
          names={shown
            .filter(
              (skill) => !skill.isArchived && (chosen.includes(skill.id) || isAlwaysOn(skill)),
            )
            .flatMap((skill) => skill.requires)}
        />
      )}
      {agentId && canAdd ? <AddSkills agentId={agentId} /> : null}
      <FieldDescription>
        {shown.length > 0 ? (
          "The agent knows these from the start and loads one when a task needs it. It can also find other team skills by searching, and people can start any of them with /."
        ) : (
          <>
            There are no skills yet.{" "}
            {agentId ? null : <Link to={skillsPath(workspace.id)}>Add one under Skills</Link>}
          </>
        )}
        {hidden > 0
          ? ` ${hidden === 1 ? "1 more skill is on that only its owner sees." : `${hidden} more skills are on that only their owners see.`}`
          : null}
      </FieldDescription>
    </Field>
  );
}
