import type { InstallSkillsInput, SkillSummary } from "@company/shared";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { ErrorText, Loading } from "@/components/common/feedback";
import { usePreviewSkills } from "@/features/skills/api/mutations";
import { SkillPreview } from "@/features/skills/components/skill-preview";
import { useGivenAudience } from "@/features/skills/hooks/use-given-audience";
import {
  audienceSearch,
  pluginsPath,
  skillPath,
  skillsPath,
} from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatNames } from "@/lib/format/names";

export interface Kind {
  /** Whether only a plugin counts. */
  isPlugin: boolean;
}

/** What the last look found, or why it found nothing. */
export function FoundSkills({
  look,
  isPlugin,
}: Kind & { look: ReturnType<typeof usePreviewSkills> }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const given = useGivenAudience();
  const { data: preview, variables: input } = look;
  if (look.isPending) {
    return <Loading />;
  }
  if (look.error) {
    return <ErrorText>{explain(look.error)}</ErrorText>;
  }
  const from: InstallSkillsInput["from"] | null =
    input?.kind === "upload"
      ? input
      : preview?.gitHub
        ? { kind: "github", ...preview.gitHub }
        : null;
  if (preview && isPlugin !== (preview.plugin !== null)) {
    const list = isPlugin ? skillsPath(workspace.id) : pluginsPath(workspace.id);
    return (
      <ErrorText>
        {isPlugin
          ? "There is no plugin.json here, so this is not a plugin."
          : "This is a whole plugin, with a plugin.json."}{" "}
        <Link
          to={
            list +
            (input?.kind === "github" ? "/new" : "/new/upload") +
            (given ? audienceSearch(given) : "?") +
            (input?.kind === "github"
              ? "&" + new URLSearchParams({ link: input.link }).toString()
              : "")
          }
        >
          {isPlugin ? "Add it as a skill" : "Add it as a plugin"}
        </Link>
      </ErrorText>
    );
  }
  return preview && from ? (
    <SkillPreview
      key={look.submittedAt}
      from={from}
      preview={preview}
      given={given}
      onInstalled={(skills: Array<SkillSummary>, servers) => {
        if (preview.plugin) {
          toast.success(
            `Installed ${formatNames([...skills.map(({ name }) => name), ...servers])}.` +
              (servers.length ? " Connect an account to use each server." : ""),
          );
          void navigate(pluginsPath(workspace.id));
          return;
        }
        const [first, ...others] = skills;
        toast.success(
          `${formatNames(skills.map(({ name }) => name))} ${others.length > 0 ? "are" : "is"} installed.`,
        );
        void navigate(
          first && others.length === 0
            ? skillPath(workspace.id, first.id)
            : skillsPath(workspace.id),
        );
      }}
    />
  ) : null;
}

export const Explained = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);
