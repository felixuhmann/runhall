import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { Loaded } from "@/components/common/feedback";
import { KeptText } from "@/components/common/kept-text";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { AddressTabs } from "@/components/common/screen-tabs";
import { Badge } from "@/components/ui/badge";
import { skillQuery } from "@/features/skills/api/queries";
import { SkillAgents } from "@/features/skills/components/skill-agents";
import { ArchivedSkill, DownloadSkill, OwnerLink } from "@/features/skills/components/skill-head";
import { SkillText } from "@/features/skills/components/skill-text";
import { SkillVersions } from "@/features/skills/components/skill-versions";
import { pluginsPath, skillPath, skillsPath } from "@/features/skills/model/address";
import { describeSource } from "@/features/skills/model/source";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

const tabs = [
  { path: "", label: "Skill", Content: SkillText },
  { path: "agents", label: "Agents", Content: SkillAgents },
  { path: "versions", label: "Versions", Content: SkillVersions },
];

/** Each tab has an address, so that leaving one with unsaved changes asks like leaving the screen. */
export function SkillScreen() {
  const { workspace } = useShell();
  const { skillId = "", tab = "" } = useParams();
  const query = useQuery(skillQuery(workspace.id, skillId));
  return (
    <Loaded
      query={query}
      workspace={workspace}
      frame={(state) => (
        <Screen>
          {state}
          {/* Not while it loads. That can be another skill, after someone left this one unsaved. */}
          {query.isError ? <KeptText /> : null}
        </Screen>
      )}
    >
      {(skill) => {
        const open = tabs.find(({ path }) => path === tab);
        if (!open) {
          return <UnknownScreen />;
        }
        return (
          <Screen
            title={skill.name}
            trail={[{ label: "Skills", to: skillsPath(workspace.id) }]}
            actions={<DownloadSkill skill={skill} />}
          >
            <div className="grid gap-1">
              <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold wrap-anywhere">
                {skill.name}
                {skill.isMine ? <Badge variant="outline">Mine</Badge> : null}
                {skill.isArchived ? <Badge variant="secondary">Archived</Badge> : null}
              </h2>
              {skill.owner ? (
                <p className="text-sm wrap-anywhere text-muted-foreground">
                  <OwnerLink owner={skill.owner} />
                </p>
              ) : null}
              <p className="text-sm wrap-anywhere text-muted-foreground">
                {describeSource(skill)} ·{" "}
                {skill.plugin ? (
                  <>
                    <Link className="underline underline-offset-3" to={pluginsPath(workspace.id)}>
                      Plugin {skill.plugin.name}
                    </Link>{" "}
                    ·{" "}
                  </>
                ) : null}
                Version {skill.version} by {skill.by}, {formatInstant(skill.at)}
              </p>
            </div>
            {skill.isArchived ? <ArchivedSkill skill={skill} /> : null}
            <AddressTabs base={skillPath(workspace.id, skill.id)} tabs={tabs} open={open.path}>
              <open.Content key={skill.id} skill={skill} />
            </AddressTabs>
          </Screen>
        );
      }}
    </Loaded>
  );
}
