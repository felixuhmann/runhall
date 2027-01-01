import type { Audience, InstallSkillsInput, SkillPreview, SkillSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useInstallSkills } from "@/features/skills/api/mutations";
import { skillsQuery } from "@/features/skills/api/queries";
import {
  firstAudience,
  firstPicked,
  installInput,
  namesakes,
  serverChoice,
  skillChoice,
} from "@/features/skills/model/install";
import { isChosen } from "@/features/skills/model/skill";
import type { AudienceChoice } from "@/features/skills/model/skill";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";

/** What someone chooses of a preview: whom it is for, and which skills and servers of it. */
export function useInstallChoice({
  from,
  preview,
  given,
  onInstalled,
}: {
  from: InstallSkillsInput["from"];
  preview: SkillPreview;
  given: Audience | null;
  onInstalled: (skills: Array<SkillSummary>, servers: Array<string>) => void;
}) {
  const { workspace } = useShell();
  const [audience, setAudience] = useState<AudienceChoice>(() => firstAudience(preview, given));
  // The same for every try, so that sending again after a lost answer installs once.
  const newIds = () => new Map(preview.skills.map(({ path }) => [path, crypto.randomUUID()]));
  const [ids, setIds] = useState(newIds);
  /** The folders someone switched on, or null while they left it as it came. */
  const [picked, setPicked] = useState<Array<string> | null>(null);
  const [servers, setServers] = useState<Array<string>>([]);
  const install = useInstallSkills(workspace.id);
  const all = useQuery(skillsQuery(workspace.id)).data ?? [];
  const known = namesakes(all, audience);
  const { gitHub, plugin } = preview;
  const paths = picked ?? firstPicked(preview, audience);
  const skillChoices = preview.skills.map((item) =>
    skillChoice(item, { gitHub, plugin, audience, known }),
  );
  const serverChoices = preview.servers.map((server) => serverChoice(server, audience));
  const chosen = skillChoices.filter(
    ({ path, isSelectable }) => isSelectable && paths.includes(path),
  );
  return {
    audience,
    skills: skillChoices,
    servers: serverChoices,
    /** How many skills it would install, and whether it would install anything. */
    count: chosen.length,
    isReady: isChosen(audience) && chosen.length + servers.length > 0,
    isInstalling: install.isPending,
    error: install.error,
    hasSkill: (path: string) => paths.includes(path),
    hasServer: (name: string) => servers.includes(name),
    chooseAudience: (next: AudienceChoice) => {
      setAudience(next);
      setPicked(null);
      setServers([]);
    },
    toggleSkill: (path: string, isOn: boolean) => {
      setPicked(isOn ? [...paths, path] : paths.filter((other) => other !== path));
    },
    toggleServer: (name: string, isOn: boolean) => {
      setServers(isOn ? [...servers, name] : servers.filter((other) => other !== name));
    },
    install: () => {
      if (!isChosen(audience)) {
        return;
      }
      const offered = serverChoices.filter(({ name }) => servers.includes(name));
      install.mutate(installInput(from, audience, chosen, offered, ids), {
        onSuccess: (skills) => {
          onInstalled(skills, servers);
        },
        onError: (error) => {
          if (codeOf(error) === "already_created") {
            setIds(newIds());
          }
        },
      });
    },
  };
}
