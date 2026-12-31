import { can, endpoints } from "@company/shared";
import type { Plugin } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileUp, Package, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { LinkButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { agentsQuery } from "@/features/agents/api/queries";
import { OnlyFor } from "@/features/agents/parts/only-for";
import { pluginsQuery } from "@/features/connections/api/queries";
import {
  audienceSearch,
  gitHubLink,
  placeOf,
  pluginsPath,
  skillPath,
} from "@/features/skills/model/skills";
import { Part } from "@/features/skills/parts/part";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";
import { formatNames } from "@/lib/format/names";

export function Plugins() {
  const { workspace } = useShell();
  const add = (
    <LinkButton icon={Plus} size="sm" to={pluginsPath(workspace.id) + "/new"}>
      Add plugin
    </LinkButton>
  );
  return (
    <Screen title="Plugins" actions={add}>
      <p className="text-sm text-muted-foreground">
        A plugin brings skills and MCP servers that belong together, and removing it takes them all
        away.
      </p>
      <Loaded query={useQuery(pluginsQuery(workspace.id))}>
        {(plugins) =>
          plugins.length > 0 ? (
            plugins.map((plugin) => <PluginCard key={plugin.id} plugin={plugin} />)
          ) : (
            <EmptyState
              icon={Package}
              title="No plugins yet"
              body="Add one from GitHub or upload it. You see each part before it is installed."
            />
          )
        }
      </Loaded>
    </Screen>
  );
}

const counted = (count: number, what: string) =>
  count > 0 ? [`${count} ${what}${count === 1 ? "" : "s"}`] : [];

const names = (items: Array<{ name: string }>) => formatNames(items.map(({ name }) => name));

function PluginCard({ plugin }: { plugin: Plugin }) {
  const { workspace } = useShell();
  const { name, isMine, owner, source, skills, servers, agents } = plugin;
  const agent = useQuery(agentsQuery(workspace.id)).data?.find(({ id }) => id === owner?.id);
  // Undefined until it is known.
  const canUpdate = owner ? agent?.canEdit : true;
  const canRemove = owner
    ? canUpdate
    : servers.length === 0 || can(workspace.role, "servers.manage");
  const add = pluginsPath(workspace.id) + "/new";
  const search = audienceSearch(
    owner ? { kind: "agent", agentId: owner.id } : { kind: isMine ? "mine" : "team" },
  );
  return (
    <Card role="group" aria-label={name}>
      <CardHeader>
        <CardTitle className="wrap-anywhere">
          <span className="flex flex-wrap items-center gap-2">
            {name}
            {isMine ? <Badge variant="outline">Mine</Badge> : null}
          </span>
        </CardTitle>
        <CardDescription className="wrap-anywhere">
          {source.kind === "uploaded" ? (
            "Uploaded"
          ) : (
            <>
              From{" "}
              <a
                href={gitHubLink(source, source.ref)}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-3 hover:text-foreground"
              >
                {placeOf(source)}
              </a>
            </>
          )}
        </CardDescription>
        {owner ? (
          <CardDescription className="wrap-anywhere">
            <OnlyFor agent={owner} canEdit={canUpdate === true} />
          </CardDescription>
        ) : null}
        {canRemove ? (
          <CardAction>
            <RemovePlugin plugin={plugin} />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-4">
          {skills.length > 0 ? (
            <PartList
              title="Skills"
              parts={skills.map((skill) => ({
                ...skill,
                to: skillPath(workspace.id, skill.id),
                note: skill.isArchived ? <Badge variant="secondary">Archived</Badge> : null,
              }))}
            />
          ) : null}
          {servers.length > 0 ? (
            <PartList
              title="MCP servers"
              parts={servers.map((server) => ({
                ...server,
                to: `/w/${workspace.id}/connections/mcp-servers`,
              }))}
            />
          ) : null}
          {agents.length > 0 && !owner ? (
            <p className="text-sm wrap-anywhere text-muted-foreground">Used by {names(agents)}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {!canUpdate ? null : source.kind === "github" ? (
              <LinkButton
                icon={RefreshCw}
                size="sm"
                variant="outline"
                to={`${add}${search}&${new URLSearchParams({ link: gitHubLink(source, source.ref) }).toString()}`}
              >
                Look for updates
              </LinkButton>
            ) : (
              <LinkButton icon={FileUp} size="sm" variant="outline" to={`${add}/upload${search}`}>
                Upload a new version
              </LinkButton>
            )}
            {canRemove === false ? (
              <p className="text-sm text-muted-foreground">
                {owner
                  ? `Whoever can edit ${owner.name} updates and removes it.`
                  : "Only an admin can remove it, because it has an MCP server."}
              </p>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

const PartList = ({
  title,
  parts,
}: {
  title: string;
  parts: Array<{ id: string; name: string; to: string; note?: ReactNode }>;
}) => (
  <Part title={title}>
    <ul className="grid grid-cols-1 gap-1 text-sm">
      {parts.map(({ id, name, to, note }) => (
        <li key={id} className="flex flex-wrap items-center gap-2">
          <Link className="min-w-0 wrap-anywhere underline underline-offset-3" to={to}>
            {name}
          </Link>
          {note}
        </li>
      ))}
    </ul>
  </Part>
);

function RemovePlugin({ plugin }: { plugin: Plugin }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const { id, name, isMine, owner, servers, agents } = plugin;
  const skills = plugin.skills.filter(({ isArchived }) => !isArchived);
  const parts = [...skills, ...servers].map((part) => part.id);
  const remove = useChange(workspace.id, () =>
    call(endpoints.removePlugin, { workspaceId: workspace.id, pluginId: id }, { parts }),
  );
  const forAll = skills.filter((skill) => skill.forAll);
  const lines = [
    { title: "Skills", items: skills, text: "Archived. You can bring them back one by one." },
    { title: "MCP servers", items: servers, text: "Removed with all their saved accounts." },
    { title: "Agents that use them", items: owner ? [] : agents, text: "" },
  ].filter(({ items }) => items.length > 0);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={"Remove " + name}
        onClick={() => {
          setIsAsking(true);
        }}
      >
        <Trash2 aria-hidden />
      </Button>
      <Confirm
        // Other parts make it another question, which begins with Cancel again.
        key={parts.join()}
        icon={Trash2}
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        title={`Remove ${name}?`}
        body={
          skills.length + servers.length > 0
            ? `${isMine ? "You lose" : owner ? `${owner.name} loses` : "Everyone loses"} ${formatNames(
                [...counted(skills.length, "skill"), ...counted(servers.length, "MCP server")],
              )}.${isMine || owner ? "" : " Agents that you cannot see may use them too."}`
            : "All its skills are archived already, and stay so."
        }
        details={
          lines.length > 0 ? (
            <dl className="grid gap-3 text-sm wrap-anywhere">
              {lines.map(({ title, items, text }) => (
                <div key={title}>
                  <dt className="font-medium">{title}</dt>
                  <dd>{names(items)}</dd>
                  {text ? <dd className="text-muted-foreground">{text}</dd> : null}
                </div>
              ))}
              {forAll.length > 0 ? (
                <div>
                  <dt className="font-medium">Every agent</dt>
                  <dd>Loses {names(forAll)}.</dd>
                </div>
              ) : null}
            </dl>
          ) : null
        }
        action="Remove plugin"
        mutation={remove}
        onDone={() => toast.success(`${name} is removed.`)}
      />
    </>
  );
}
