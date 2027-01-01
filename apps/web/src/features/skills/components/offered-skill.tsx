import type { SkillPreview } from "@company/shared";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { OfferedFiles } from "@/features/skills/components/file-list";
import { Details, Instructions, Skipped } from "@/features/skills/components/skill-details";
import { SkillUpdate } from "@/features/skills/components/skill-update";
import { skillPath } from "@/features/skills/model/address";
import { describeChoice, labelOfSwitch } from "@/features/skills/model/install";
import type { ServerChoice, SkillChoice } from "@/features/skills/model/install";
import { gitHubLink } from "@/features/skills/model/source";
import { Part } from "@/features/skills/parts/part";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";

type GitHub = SkillPreview["gitHub"];

/** One folder of a preview, with everything an agent would get from it. */
export function OfferedSkill({
  choice,
  gitHub,
  isOfPlugin,
  servers,
  agentId,
  isOn,
  onToggle,
}: {
  choice: SkillChoice;
  gitHub: GitHub;
  isOfPlugin: boolean;
  /** The servers that come with it. */
  servers: Array<ServerChoice>;
  /** The only one that would get it. */
  agentId: string | null;
  isOn: boolean;
  onToggle: (isOn: boolean) => void;
}) {
  const { workspace } = useShell();
  const { path, problem, skill, previous, current, state, taken } = choice;
  const name = skill?.name ?? (path || "This folder");
  return (
    <Card role="group" aria-label={name}>
      <CardHeader>
        <CardTitle className="wrap-anywhere">{name}</CardTitle>
        {skill ? (
          <CardDescription className="wrap-anywhere">{skill.description}</CardDescription>
        ) : null}
        {(isOfPlugin || previous) && skill ? (
          <CardDescription className="wrap-anywhere">{describeChoice(choice)}</CardDescription>
        ) : null}
        {choice.isSelectable ? (
          <CardAction>
            <Switch
              aria-label={labelOfSwitch(name, choice)}
              checked={isOn}
              onCheckedChange={onToggle}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-4">
          {gitHub && current && state === "review" ? (
            <SkillUpdate skill={current} commit={gitHub.commit} />
          ) : null}
          {previous?.archived && state === "review" ? (
            <p className="text-sm">
              This is a newer version. Installing brings back the one you had. Then look for updates
              and apply it.
            </p>
          ) : null}
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          {taken ? (
            <ErrorText>
              There already is a skill with this name.{" "}
              <Link to={skillPath(workspace.id, taken.id)}>Open it</Link>
            </ErrorText>
          ) : null}
          {skill ? (
            <Contents
              skill={skill}
              path={path}
              gitHub={gitHub}
              servers={servers}
              agentId={agentId}
            />
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function Contents({
  skill: { warnings, requires, body, files, details, skipped },
  path,
  gitHub,
  servers,
  agentId,
}: {
  skill: NonNullable<SkillChoice["skill"]>;
  path: string;
  gitHub: GitHub;
  servers: Array<ServerChoice>;
  agentId: string | null;
}) {
  const isNew = (needed: string) =>
    servers.some(({ name, previous }) => name === needed && !previous);
  return (
    <>
      {warnings.map((warning) => (
        <Alert key={warning}>
          <TriangleAlert />
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      ))}
      {requires.filter(isNew).map((name) => (
        <p key={name} className="text-sm wrap-anywhere text-muted-foreground">
          Needs {name}. Connect an account after installing the server.
        </p>
      ))}
      <SkillNeeds agentId={agentId} names={requires.filter((name) => !isNew(name))} />
      <Part title="Instructions">
        <Instructions text={body} />
      </Part>
      {files.length > 0 ? (
        <Part title={files.length === 1 ? "1 more file" : `${files.length} more files`}>
          <OfferedFiles
            files={files}
            linkTo={
              gitHub && ((file) => gitHubLink({ ...gitHub.source, path }, gitHub.commit, file))
            }
          />
        </Part>
      ) : null}
      <Details details={details} />
      <Skipped files={skipped} />
    </>
  );
}
