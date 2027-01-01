import type {
  Audience,
  InstallSkillsInput,
  SkillPreview as Preview,
  SkillSummary,
} from "@company/shared";
import { Download, TriangleAlert } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AudienceField } from "@/features/skills/components/audience-field";
import { InstalledPlugin } from "@/features/skills/components/installed-plugin";
import { OfferedServer } from "@/features/skills/components/offered-server";
import { OfferedSkill } from "@/features/skills/components/offered-skill";
import { Skipped } from "@/features/skills/components/skill-details";
import { useInstallChoice } from "@/features/skills/hooks/use-install-choice";
import { shortCommit } from "@/features/skills/model/source";
import { explainAdded } from "@/features/skills/model/wording";
import { codeOf } from "@/lib/api/refusal";

/** What is behind a link or in an upload. Nothing is stored until someone installs it. */
export function SkillPreview({
  from,
  preview,
  given,
  onInstalled,
}: {
  from: InstallSkillsInput["from"];
  preview: Preview;
  /** Whom it is for, if the person came from an agent or from a plugin to update. */
  given: Audience | null;
  onInstalled: (skills: Array<SkillSummary>, servers: Array<string>) => void;
}) {
  const { gitHub, plugin, skipped } = preview;
  const choice = useInstallChoice({ from, preview, given, onInstalled });
  const { audience, skills, servers, error, isInstalling } = choice;
  return (
    <form
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        choice.install();
      }}
    >
      {plugin ? (
        <InstalledPlugin plugin={plugin} audience={audience} hasServers={servers.length > 0} />
      ) : null}
      {skills.length + servers.length > 0 ? (
        <>
          <fieldset disabled={isInstalling} className="contents">
            <AudienceField
              value={audience}
              // Its servers alone cannot be Mine.
              {...(skills.length > 0 ? {} : { kinds: ["team", "agent"] })}
              onChange={choice.chooseAudience}
            />
          </fieldset>
          <Alert>
            <TriangleAlert />
            <AlertDescription>
              {skills.length
                ? "Agents follow what a skill says. Read it before you install it, and its scripts most of all. "
                : null}
              {servers.length
                ? `Servers are added for ${audience.kind === "agent" ? "this agent only" : "the workspace"}. Connect accounts separately. `
                : null}
              {gitHub
                ? `You see commit ${shortCommit(gitHub.commit)}, and that is what gets installed.`
                : null}
            </AlertDescription>
          </Alert>
        </>
      ) : null}
      <fieldset disabled={isInstalling} className="contents">
        {skills.map((skill) => (
          <OfferedSkill
            key={skill.path}
            choice={skill}
            gitHub={gitHub}
            isOfPlugin={plugin !== null}
            servers={servers}
            agentId={audience.kind === "agent" ? audience.agentId : null}
            isOn={choice.hasSkill(skill.path)}
            onToggle={(isOn) => {
              choice.toggleSkill(skill.path, isOn);
            }}
          />
        ))}
        {servers.map((server) => (
          <OfferedServer
            key={server.name}
            server={server}
            audience={audience}
            isOn={choice.hasServer(server.name)}
            onToggle={(isOn) => {
              choice.toggleServer(server.name, isOn);
            }}
          />
        ))}
        <Skipped files={skipped} />
      </fieldset>
      {error ? (
        <ErrorText>
          {codeOf(error) === "skill_exists"
            ? "Nothing was installed. Two of these have one name, or another skill has it already."
            : explainAdded(error)}
        </ErrorText>
      ) : null}
      <div className="flex justify-end">
        <PendingButton
          icon={Download}
          type="submit"
          pending={isInstalling}
          disabled={!choice.isReady}
        >
          {installLabel(plugin !== null, choice.count)}
        </PendingButton>
      </div>
    </form>
  );
}

function installLabel(isPlugin: boolean, count: number) {
  if (isPlugin) {
    return "Install selected";
  }
  return count > 1 ? `Install ${count} skills` : "Install skill";
}
