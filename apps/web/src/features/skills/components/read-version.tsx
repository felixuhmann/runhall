import type { Skill } from "@company/shared";
import { SavedFiles } from "@/features/skills/components/saved-files";
import { Details, Instructions } from "@/features/skills/components/skill-details";
import { Part } from "@/features/skills/parts/part";

/** One version, to read. */
export function ReadVersion({ skillId, version }: { skillId: string; version: Skill["newest"] }) {
  const { number, description, body, details, files } = version;
  return (
    <div className="grid grid-cols-1 gap-6">
      <Part title="Description">
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">{description}</p>
      </Part>
      <Part title="Instructions">
        <Instructions text={body} />
      </Part>
      {files.length > 0 ? (
        <Part title="Files">
          <SavedFiles version={{ skillId, number, files }} />
        </Part>
      ) : null}
      <Details details={details} />
    </div>
  );
}
