import { SkillNeeds } from "@/components/skill-needs";
import { can, endpoints } from "@company/shared";
import type {
  InstallSkillsInput,
  SkillPreview as Preview,
  SkillSummary,
  SkillVersion,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Download, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { OfferedFiles } from "@/components/skill-files";
import { SkillUpdate } from "@/components/skill-update";
import { SkillAudience } from "@/components/skill-form";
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
import { call, codeOf } from "@/lib/api";
import { explainAdded, formatNames } from "@/lib/messages";
import { skillsQuery, useChange } from "@/lib/queries";
import { gitHubLink, placeOf, shortCommit, skillPath } from "@/lib/skills";
import { useShell } from "@/routes/shell";

const status = {
  new: "New",
  changed: "Changed",
  review: "Changed",
  same: "Same",
  manual: "Added by hand · Use the plugin instead",
};

/** What is behind a link or in an upload. Nothing is stored until someone installs it. */
export function SkillPreview({
  from,
  preview: { gitHub, skills, skipped, servers, plugin },
  updates,
  onInstalled,
}: {
  from: InstallSkillsInput["from"];
  preview: Preview;
  /** Whose plugin the person came to update, if they came from one. */
  updates: "mine" | "team" | null;
  onInstalled: (skills: Array<SkillSummary>, servers: Array<string>) => void;
}) {
  const { workspace } = useShell();
  const known = useQuery(skillsQuery(workspace.id)).data?.filter(
    ({ isArchived, owner }) => !isArchived && !owner,
  );
  // The same for every try, so that sending again after a lost answer installs once.
  const newIds = () => new Map(skills.map(({ path }) => [path, crypto.randomUUID()]));
  const [ids, setIds] = useState(newIds);
  const installed = [
    ...skills.flatMap((item) => item.installed),
    ...(plugin?.gone.filter(({ kind }) => kind === "skill") ?? []),
  ];
  // An update adds and moves nothing by itself.
  const isUpdate =
    plugin !== null && plugin.installed.length + plugin.others.length + installed.length > 0;
  const [chosen, setChosen] = useState(() =>
    skills.length === 1 && !isUpdate ? skills.map(({ path }) => path) : [],
  );
  const [selected, setSelected] = useState<Array<string>>([]);
  // Whoever has it only for themselves updates that one.
  const [isMine, setIsMine] = useState(
    updates ? updates === "mine" : installed.length > 0 && installed.every((skill) => skill.isMine),
  );
  const choices = skills.map((item) => {
    const previous = item.installed.find((it) => it.isMine === isMine);
    const current = known?.find((skill) => skill.id === previous?.id);
    const isApplied =
      previous?.state === "review" &&
      current?.source.kind === "github" &&
      current.source.commit === gitHub?.commit;
    const state: keyof typeof status = isApplied ? "same" : (previous?.state ?? "new");
    const taken = known?.find(
      (skill) => skill.name === item.skill?.name && skill.id !== previous?.id,
    );
    const isElsewhere = plugin !== null && !!previous && previous.plugin !== plugin.name;
    // It comes back, or into the plugin, as it is here.
    const isReused = !!previous?.archived || isElsewhere;
    const selectable =
      !!item.skill && !taken && (isReused || state === "new" || state === "changed");
    return { ...item, previous, current, state, taken, isElsewhere, selectable };
  });
  const ready = choices.filter(({ path, selectable }) => selectable && chosen.includes(path));
  const install = useChange(workspace.id, () =>
    call(
      endpoints.installSkills,
      { workspaceId: workspace.id },
      {
        from,
        isMine,
        servers: servers
          .filter(({ name }) => selected.includes(name))
          .map(({ name, previous }) => ({
            name,
            base: previous && { id: previous.id, address: previous.address },
          })),
        skills: ready.map(({ path, previous }) => ({
          id: previous?.id ?? ids.get(path) ?? "",
          path,
          base: previous?.version ?? null,
        })),
      },
    ),
  );
  return (
    <form
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        install.mutate(undefined, {
          onSuccess: (skills) => onInstalled(skills, selected),
          onError: (error) => {
            if (codeOf(error) === "already_created") {
              setIds(newIds());
            }
          },
        });
      }}
    >
      {plugin ? (
        <InstalledPlugin plugin={plugin} isMine={isMine} hasServers={servers.length > 0} />
      ) : null}
      {skills.length + servers.length > 0 ? (
        <Alert>
          <TriangleAlert />
          <AlertDescription>
            {skills.length
              ? "Agents follow what a skill says. Read it before you install it, and its scripts most of all. "
              : null}
            {servers.length
              ? "Servers are added for the workspace. Connect accounts separately. "
              : null}
            {gitHub
              ? `You see commit ${shortCommit(gitHub.commit)}, and that is what gets installed.`
              : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <fieldset disabled={install.isPending} className="contents">
        {choices.map((choice) => {
          const { path, problem, skill, previous, current, state, taken } = choice;
          const { isElsewhere, selectable } = choice;
          const name = skill?.name ?? (path || "This folder");
          return (
            <Card key={path} role="group" aria-label={name}>
              <CardHeader>
                <CardTitle className="wrap-anywhere">{name}</CardTitle>
                {skill ? (
                  <CardDescription className="wrap-anywhere">{skill.description}</CardDescription>
                ) : null}
                {(plugin || previous) && skill ? (
                  <CardDescription className="wrap-anywhere">
                    {isElsewhere && previous?.plugin
                      ? `Part of ${previous.plugin} · Switch on to move it here`
                      : previous?.archived
                        ? "Archived · Install to restore"
                        : isElsewhere
                          ? "Installed without this plugin"
                          : status[state]}
                  </CardDescription>
                ) : null}
                {selectable ? (
                  <CardAction>
                    <Switch
                      aria-label={
                        isElsewhere && previous?.plugin
                          ? `Move ${name} here from ${previous.plugin}`
                          : previous?.archived
                            ? "Restore " + name
                            : isElsewhere
                              ? `Make ${name} part of this plugin`
                              : previous
                                ? "Apply update to " + name
                                : `Install ${name}`
                      }
                      checked={chosen.includes(path)}
                      onCheckedChange={(isOn) => {
                        setChosen(
                          isOn ? [...chosen, path] : chosen.filter((other) => other !== path),
                        );
                      }}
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
                      This is a newer version. Installing brings back the one you had. Then look for
                      updates and apply it.
                    </p>
                  ) : null}
                  {problem ? <ErrorText>{problem}</ErrorText> : null}
                  {taken ? (
                    <ErrorText>
                      There already is a skill with this name.{" "}
                      <Link to={skillPath(workspace.id, taken.id)}>Open it</Link>
                    </ErrorText>
                  ) : null}
                  {skill?.warnings.map((warning) => (
                    <Alert key={warning}>
                      <TriangleAlert />
                      <AlertDescription>{warning}</AlertDescription>
                    </Alert>
                  ))}
                  {skill ? (
                    <>
                      {skill.requires
                        .filter((name) =>
                          servers.some((server) => server.name === name && !server.previous),
                        )
                        .map((name) => (
                          <p key={name} className="text-sm text-muted-foreground wrap-anywhere">
                            Needs {name}. Connect an account after installing the server.
                          </p>
                        ))}
                      <SkillNeeds
                        names={skill.requires.filter(
                          (name) =>
                            !servers.some((server) => server.name === name && !server.previous),
                        )}
                      />
                      <Part title="Instructions">
                        <Instructions text={skill.body} />
                      </Part>
                      {skill.files.length > 0 ? (
                        <Part
                          title={
                            skill.files.length === 1
                              ? "1 more file"
                              : `${skill.files.length} more files`
                          }
                        >
                          <OfferedFiles
                            files={skill.files}
                            linkTo={
                              gitHub &&
                              ((file) =>
                                gitHubLink({ ...gitHub.source, path }, gitHub.commit, file))
                            }
                          />
                        </Part>
                      ) : null}
                      <Details details={skill.details} />
                      <Skipped files={skill.skipped} />
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          );
        })}
        {servers.map(({ name, address, state, previous }) => {
          return (
            <Card key={name} role="group" aria-label={"MCP server " + name}>
              <CardHeader>
                <CardTitle className="wrap-anywhere">MCP server · {name}</CardTitle>
                <CardDescription className="wrap-anywhere">{address}</CardDescription>
                <CardDescription>{status[state]}</CardDescription>
                {previous && previous.address !== address ? (
                  <CardDescription className="wrap-anywhere">
                    Replaces {previous.address}. Everyone must sign in again.
                  </CardDescription>
                ) : null}
                {state === "same" ? null : can(workspace.role, "servers.manage") ? (
                  <CardAction>
                    <Switch
                      aria-label={(previous ? "Update server " : "Add server ") + name}
                      checked={selected.includes(name)}
                      onCheckedChange={(on) =>
                        setSelected(
                          on ? [...selected, name] : selected.filter((item) => item !== name),
                        )
                      }
                    />
                  </CardAction>
                ) : (
                  <CardDescription>Ask an admin to add this server.</CardDescription>
                )}
              </CardHeader>
            </Card>
          );
        })}
        <Skipped files={skipped} />
        {skills.length ? <SkillAudience isMine={isMine} onChange={setIsMine} /> : null}
      </fieldset>
      {install.error ? (
        <ErrorText>
          {codeOf(install.error) === "skill_exists"
            ? "Nothing was installed. Two of these have one name, or another skill has it already."
            : explainAdded(install.error)}
        </ErrorText>
      ) : null}
      <div className="flex justify-end">
        <PendingButton
          icon={Download}
          type="submit"
          pending={install.isPending}
          disabled={ready.length + selected.length === 0}
        >
          {plugin
            ? "Install selected"
            : ready.length > 1
              ? `Install ${ready.length} skills`
              : "Install skill"}
        </PendingButton>
      </div>
    </form>
  );
}

/** What is here of it already, and which parts its new version no longer has. */
function InstalledPlugin({
  plugin: { name, installed, others, gone },
  isMine,
  hasServers,
}: {
  plugin: NonNullable<Preview["plugin"]>;
  isMine: boolean;
  hasServers: boolean;
}) {
  const { workspace } = useShell();
  const here = installed.find((it) => it.isMine === isMine) ?? installed[0];
  const parts = gone.filter((part) => part.kind === "server" || part.isMine === isMine);
  return (
    <div className="grid grid-cols-1 gap-3">
      <h2 className="font-medium wrap-anywhere">Plugin · {name}</h2>
      {others.length > 0 ? (
        <Alert>
          <TriangleAlert />
          <AlertDescription className="wrap-anywhere">
            This is a different plugin from {formatNames(others)}, because its plugin.json has
            another name. Nothing moves by itself.
            {hasServers ? " A server that you add here comes in addition to the one there." : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {here ? (
        <p className="text-sm text-muted-foreground wrap-anywhere">
          You have this plugin already, from{" "}
          {here.source.kind === "github" ? placeOf(here.source) : "an upload"}. Switch on what to
          add or update.
        </p>
      ) : null}
      {parts.length > 0 ? (
        <Part title="No longer in this plugin">
          <ul className="grid gap-1 text-sm">
            {parts.map((part) => (
              <li key={part.id} className="wrap-anywhere">
                <Link
                  className="underline underline-offset-3"
                  to={
                    part.kind === "skill"
                      ? skillPath(workspace.id, part.id)
                      : `/w/${workspace.id}/connections/mcp-servers`
                  }
                >
                  {part.name}
                </Link>{" "}
                stays until someone {part.kind === "skill" ? "archives" : "removes"} it.
              </li>
            ))}
          </ul>
        </Part>
      ) : null}
    </div>
  );
}

function Skipped({ files }: { files: Array<{ path: string; reason: string }> }) {
  return files.length > 0 ? (
    <Part title="Left out">
      <ul className="grid gap-1 text-sm text-muted-foreground">
        {files.map(({ path, reason }) => (
          <li key={path} className="wrap-anywhere">
            <span className="text-foreground">{path}</span>: {reason}
          </li>
        ))}
      </ul>
    </Part>
  ) : null;
}

/** What a `SKILL.md` says besides its name, description and instructions. */
export function Details({ details }: { details: SkillVersion["details"] }) {
  return details.length > 0 ? (
    <Part title="More from its SKILL.md">
      <dl className="grid gap-1 text-sm">
        {details.map(({ name, value }) => (
          <div key={name} className="flex flex-wrap gap-x-2 wrap-anywhere">
            <dt className="text-muted-foreground">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Part>
  ) : null;
}

export const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="grid grid-cols-1 gap-2">
    <h3 className="text-sm font-medium">{title}</h3>
    {children}
  </section>
);

/** The text exactly as an agent gets it, not as the formatted page it could be. */
export const Instructions = ({ text }: { text: string }) => (
  <pre
    // The keyboard can scroll it too.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    tabIndex={0}
    className="max-h-96 overflow-auto rounded-lg border bg-muted/40 p-3 font-sans text-sm whitespace-pre-wrap wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {text}
  </pre>
);
