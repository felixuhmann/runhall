import type { Skill } from "@company/shared";
import { Archive, Copy, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ActionItem } from "@/components/common/action-item";
import { Confirm } from "@/components/common/confirm";
import { Button } from "@/components/ui/button";
import { useArchiveSkill, useMakeTeamSkill } from "@/features/skills/api/mutations";
import { CopySkillDialog } from "@/features/skills/components/copy-skill-dialog";
import { useShell } from "@/hooks/use-shell";
import { askToLeave } from "@/lib/leaving";

export function CopyItem({ skill }: { skill: Skill }) {
  /** The skill as it was on screen when someone chose this. */
  const [copied, setCopied] = useState<Skill | null>(null);
  return (
    <ActionItem
      title="Make a copy"
      text="Makes a skill of its own with this text and these files, which you can change."
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setCopied(skill);
        }}
      >
        <Copy aria-hidden data-icon="inline-start" />
        Make a copy
      </Button>
      {copied ? (
        <CopySkillDialog
          skill={copied}
          onClose={() => {
            setCopied(null);
          }}
        />
      ) : null}
    </ActionItem>
  );
}

export function TeamItem({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const share = useMakeTeamSkill(workspace.id, skill.id);
  return (
    <ActionItem
      title="Make it a team skill"
      text="Everyone in the workspace then sees it with all its versions, and can start and change it."
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setIsAsking(true);
        }}
      >
        <Users aria-hidden data-icon="inline-start" />
        Make team skill
      </Button>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Users}
        title={`Show ${skill.name} to the team?`}
        body={`Everyone in ${workspace.name} can then read it with all its versions and files, start it and change it. It cannot ${skill.owner ? `belong to ${skill.owner.name} alone` : "become yours alone"} again.${skill.owner ? ` ${skill.owner.name} keeps it switched on.` : ""}${skill.plugin ? ` It leaves the plugin ${skill.plugin.name}.` : ""}`}
        action="Make team skill"
        mutation={share}
        onDone={() => toast.success(`${skill.name} is now a team skill.`)}
      />
    </ActionItem>
  );
}

export function ArchiveItem({ skill, onArchived }: { skill: Skill; onArchived: () => void }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const archive = useArchiveSkill(workspace.id, skill.id);
  return (
    <ActionItem
      title="Archive skill"
      text="Agents and people can no longer use it. You can bring it back, and earlier threads still name it."
    >
      <Button
        variant="destructive"
        size="sm"
        onClick={() => {
          askToLeave(() => {
            setIsAsking(true);
          });
        }}
      >
        <Archive aria-hidden data-icon="inline-start" />
        Archive skill
      </Button>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Archive}
        title={`Archive ${skill.name}?`}
        body={`${
          skill.forAll
            ? "Every agent has it switched on. "
            : skill.agents.length > 0
              ? `${skill.agents.length === 1 ? "1 agent has" : `${skill.agents.length} agents have`} it switched on. `
              : ""
        }No new message can use it. Bring it back at any time, and it is switched on where it was.`}
        action="Archive skill"
        mutation={archive}
        onDone={() => {
          onArchived();
          toast.success(`${skill.name} is archived.`);
        }}
      />
    </ActionItem>
  );
}
