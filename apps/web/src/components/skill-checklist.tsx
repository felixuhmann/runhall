import { useQuery } from "@tanstack/react-query";
import { Blocks } from "lucide-react";
import { Link } from "react-router";
import { Checklist, ChecklistItem, toggled } from "@/components/checklist";
import { CommandGroup } from "@/components/ui/command";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { skillsQuery } from "@/lib/queries";
import { skillsPath } from "@/lib/skills";
import { useShell } from "@/routes/shell";

/** The skills that an agent knows from the start. */
export function SkillChecklist({
  chosen,
  isPublic,
  onChange,
}: {
  chosen: Array<string>;
  isPublic: boolean;
  onChange: (skillIds: Array<string>) => void;
}) {
  const { workspace } = useShell();
  const { data: skills } = useQuery(skillsQuery(workspace.id));
  if (!skills) {
    return null;
  }
  const shown = skills.filter(
    ({ id, isArchived, isMine }) => chosen.includes(id) || (!isArchived && !(isMine && isPublic)),
  );
  const hidden = chosen.filter((id) => !skills.some((skill) => skill.id === id)).length;
  return (
    <Field>
      <FieldTitle>Skills</FieldTitle>
      {shown.length > 0 ? (
        <Checklist label="Skills" placeholder="Find a skill">
          <CommandGroup>
            {shown.map(({ id, name, description, isArchived, isMine, forAll }) => (
              <ChecklistItem
                key={id}
                value={id}
                keywords={[name, description]}
                isChecked={forAll || chosen.includes(id)}
                disabled={forAll && !chosen.includes(id)}
                onSelect={(skillId) => {
                  onChange(toggled(chosen, skillId));
                }}
              >
                <Blocks aria-hidden />
                <span className="grid min-w-0">
                  <span className="truncate">{name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {isArchived
                      ? "Archived, so it is not used"
                      : forAll
                        ? "On for every agent"
                        : isMine
                          ? "Yours, so it works only in your own threads"
                          : description}
                  </span>
                </span>
              </ChecklistItem>
            ))}
          </CommandGroup>
        </Checklist>
      ) : null}
      <FieldDescription>
        {shown.length > 0 ? (
          "The agent knows these from the start and loads one when a task needs it. It can also find other team skills by searching, and people can start any of them with /."
        ) : (
          <>
            There are no skills yet. <Link to={skillsPath(workspace.id)}>Add one under Skills</Link>
          </>
        )}
        {hidden > 0
          ? ` ${hidden === 1 ? "1 more skill is on that only its owner sees." : `${hidden} more skills are on that only their owners see.`}`
          : null}
      </FieldDescription>
    </Field>
  );
}
