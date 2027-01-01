import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { TextField } from "@/components/common/text-field";
import { usePreviewSkills } from "@/features/skills/api/mutations";
import { FoundSkills } from "@/features/skills/components/found-skills";
import { useShell } from "@/hooks/use-shell";

export function AddFromGitHub({ isPlugin }: { isPlugin: boolean }) {
  const { workspace } = useShell();
  const [params] = useSearchParams();
  const given = params.get("link");
  const [link, setLink] = useState(given ?? "");
  const look = usePreviewSkills(workspace.id);
  const { mutate } = look;
  useEffect(() => {
    if (given) {
      mutate({ kind: "github", link: given });
    }
  }, [given, mutate]);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {isPlugin
          ? "Paste a link to a public repository or folder with a plugin.json."
          : "Paste a link to a public repository, folder or SKILL.md."}{" "}
        You see everything before it is installed, and it stays at that commit until someone here
        applies a newer one.
      </p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!look.isPending) {
            look.mutate({ kind: "github", link });
          }
        }}
      >
        <fieldset disabled={look.isPending} className="grid grid-cols-1 gap-3">
          <TextField
            label="Link"
            type="url"
            name="link"
            value={link}
            placeholder="https://github.com/owner/repository"
            onText={setLink}
          />
          <div>
            <PendingButton
              icon={Search}
              type="submit"
              pending={look.isPending}
              disabled={link.trim() === ""}
            >
              {isPlugin ? "Show plugin" : "Show skills"}
            </PendingButton>
          </div>
        </fieldset>
      </form>
      <FoundSkills look={look} isPlugin={isPlugin} />
    </>
  );
}
