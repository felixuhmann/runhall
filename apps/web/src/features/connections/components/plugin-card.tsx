import { can } from "@company/shared";
import type { Plugin } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileUp, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Badge } from "@/components/ui/badge";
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
import { RemovePlugin } from "@/features/connections/components/remove-plugin";
import { audienceSearch, pluginsPath, skillPath } from "@/features/skills/model/address";
import { gitHubLink, placeOf } from "@/features/skills/model/source";
import { Part } from "@/features/skills/parts/part";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

export function PluginCard({ plugin }: { plugin: Plugin }) {
  const { workspace } = useShell();
  const { name, isMine, owner, source, skills, servers, agents } = plugin;
  const agent = useQuery(agentsQuery(workspace.id)).data?.find(({ id }) => id === owner?.id);
  // Undefined until it is known.
  const canUpdate = owner ? agent?.canEdit : true;
  const canRemove = owner
    ? canUpdate
    : servers.length === 0 || can(workspace.role, "servers.manage");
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
            <p className="text-sm wrap-anywhere text-muted-foreground">
              Used by {formatNames(agents.map(({ name }) => name))}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {canUpdate ? <UpdateLink plugin={plugin} /> : null}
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

function UpdateLink({ plugin: { isMine, owner, source } }: { plugin: Plugin }) {
  const { workspace } = useShell();
  const add = pluginsPath(workspace.id) + "/new";
  const search = audienceSearch(
    owner ? { kind: "agent", agentId: owner.id } : { kind: isMine ? "mine" : "team" },
  );
  if (source.kind === "uploaded") {
    return (
      <LinkButton icon={FileUp} size="sm" variant="outline" to={`${add}/upload${search}`}>
        Upload a new version
      </LinkButton>
    );
  }
  const link = new URLSearchParams({ link: gitHubLink(source, source.ref) }).toString();
  return (
    <LinkButton icon={RefreshCw} size="sm" variant="outline" to={`${add}${search}&${link}`}>
      Look for updates
    </LinkButton>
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
