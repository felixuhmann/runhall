import type { Audience, SkillPreview as Preview } from "@company/shared";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { audienceOfServers } from "@/features/skills/components/skill-preview";
import { skillPath } from "@/features/skills/model/address";
import { isSameAudience } from "@/features/skills/model/skill";
import type { AudienceChoice } from "@/features/skills/model/skill";
import { placeOf } from "@/features/skills/model/source";
import { Part } from "@/features/skills/parts/part";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

/** What is here of it already, and which parts its new version no longer has. */
export function InstalledPlugin({
  plugin: { name, installed, others, gone },
  audience,
  hasServers,
}: {
  plugin: NonNullable<Preview["plugin"]>;
  audience: AudienceChoice;
  hasServers: boolean;
}) {
  const { workspace } = useShell();
  const ofServers = audienceOfServers(audience);
  const isHere = (it: { audience: Audience }) =>
    isSameAudience(it.audience, audience) || isSameAudience(it.audience, ofServers);
  const here =
    installed.find((it) => isSameAudience(it.audience, audience)) ?? installed.find(isHere);
  const before = others.filter(isHere).map((it) => it.name);
  const parts = gone.filter((part) =>
    isSameAudience(part.audience, part.kind === "server" ? ofServers : audience),
  );
  return (
    <div className="grid grid-cols-1 gap-3">
      <h2 className="font-medium wrap-anywhere">Plugin · {name}</h2>
      {before.length > 0 ? (
        <Alert>
          <TriangleAlert />
          <AlertDescription className="wrap-anywhere">
            This is a different plugin from {formatNames([...new Set(before)])}, because its
            plugin.json has another name. Nothing moves by itself.
            {hasServers ? " A server that you add here comes in addition to the one there." : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {here ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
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
