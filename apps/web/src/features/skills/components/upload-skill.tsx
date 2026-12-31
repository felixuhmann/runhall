import { FileUp, FolderUp } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { usePreviewSkills } from "@/features/skills/api/mutations";
import { FoundSkills } from "@/features/skills/components/found-skills";
import { PickFiles } from "@/features/skills/components/pick-files";
import { readFiles } from "@/features/skills/model/files";
import { useShell } from "@/hooks/use-shell";

export function UploadSkill({ isPlugin }: { isPlugin: boolean }) {
  const { workspace } = useShell();
  const look = usePreviewSkills(workspace.id);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (chosen: Array<File>) => {
    setProblem(null);
    look.reset();
    readFiles(chosen).then(
      (files) => {
        look.mutate({ kind: "upload", files });
      },
      (error: unknown) => {
        setProblem(error instanceof Error ? error.message : "The files could not be read.");
      },
    );
  };
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {isPlugin
          ? "Choose a zip or the folder of a plugin."
          : "Choose a zip, a SKILL.md or the folder of a skill."}{" "}
        You see everything before it is installed.
      </p>
      <fieldset disabled={look.isPending} className="flex flex-wrap gap-2">
        <PickFiles
          icon={FileUp}
          label="Choose a file"
          accept={isPlugin ? ".zip" : ".zip,.skill,.md"}
          onPick={pick}
        />
        <PickFiles icon={FolderUp} label="Choose a folder" isFolder onPick={pick} />
      </fieldset>
      {problem ? <ErrorText>{problem}</ErrorText> : <FoundSkills look={look} isPlugin={isPlugin} />}
    </>
  );
}
