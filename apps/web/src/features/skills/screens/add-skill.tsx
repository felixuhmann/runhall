import { useParams } from "react-router";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { AddressTabs } from "@/components/common/screen-tabs";
import { AddFromGitHub } from "@/features/skills/components/add-from-git-hub";
import type { Kind } from "@/features/skills/components/found-skills";
import { UploadSkill } from "@/features/skills/components/upload-skill";
import { WriteSkill } from "@/features/skills/components/write-skill";
import { useGivenAudience } from "@/features/skills/hooks/use-given-audience";
import { audienceSearch, pluginsPath, skillsPath } from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";

const ways = [
  { path: "", label: "From GitHub", Content: AddFromGitHub },
  { path: "upload", label: "Upload", Content: UploadSkill },
  { path: "write", label: "Write", Content: WriteSkill },
];

/** Each way has an address, so that leaving a skill half written asks like leaving the screen. */
export function AddSkill({ isPlugin }: Kind) {
  const { workspace } = useShell();
  const { way = "" } = useParams();
  const given = useGivenAudience();
  const tabs = isPlugin ? ways.filter(({ path }) => path !== "write") : ways;
  const open = tabs.find(({ path }) => path === way);
  if (!open) {
    return <UnknownScreen />;
  }
  const list = isPlugin
    ? { label: "Plugins", to: pluginsPath(workspace.id) }
    : { label: "Skills", to: skillsPath(workspace.id) };
  return (
    <Screen title={isPlugin ? "Add plugin" : "Add skill"} trail={[list]}>
      <AddressTabs
        base={list.to + "/new"}
        search={given ? audienceSearch(given) : ""}
        tabs={tabs}
        open={open.path}
      >
        <div className="grid grid-cols-1 gap-6">
          <open.Content isPlugin={isPlugin} />
        </div>
      </AddressTabs>
    </Screen>
  );
}
