import type { Agent, Skill } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Loaded } from "@/components/common/feedback";
import { agentVersionsQuery } from "@/features/agents/api/queries";
import type { Learned } from "@/features/chat/model/turns";
import { skillFileQuery, skillsQuery, skillVersionQuery } from "@/features/skills/api/queries";
import { ChangedFile } from "@/features/skills/parts/changed-file";
import { useShell } from "@/hooks/use-shell";

type Change<Of> = Extract<Learned["change"], { of: Of }>;

/** What became different with one thing that an agent learned. */
export function LearnedChange({
  agentId,
  lesson: { change, name },
}: {
  agentId: string;
  lesson: Learned;
}) {
  if (change.of === "settings") {
    return <ChangedSettings agentId={agentId} change={change} name={name} />;
  }
  return change.from === null ? (
    <NewSkill change={change} />
  ) : (
    <ChangedSkill change={change} from={change.from} name={name} />
  );
}

const textOf = (path: string, before: string | null, after: string) => ({
  path,
  isScript: false,
  before: before === null ? null : { text: before, isExecutable: false },
  after: { text: after, isExecutable: false },
});

function NewSkill({ change: { skillId, to } }: { change: Change<"skill"> }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(skillVersionQuery(workspace.id, skillId, to))}>
      {({ description, body, files }) => (
        <div className="grid grid-cols-1 gap-4">
          <ChangedFile file={textOf("Description", null, description)} />
          <ChangedFile file={textOf("Instructions", null, body)} />
          {files.length > 0 ? (
            <p className="text-sm wrap-anywhere text-muted-foreground">
              It came with {files.map(({ path }) => path).join(", ")}. Open the skill to read more.
            </p>
          ) : null}
        </div>
      )}
    </Loaded>
  );
}

function ChangedSkill({
  change: { skillId, file, to, isNew },
  from,
  name,
}: {
  change: Change<"skill">;
  from: number;
  name: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-4">
      {isNew ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          This is a copy of the team skill {name}, which stays as it was. The agent uses the copy
          from now on.
        </p>
      ) : null}
      {file === null ? (
        <ChangedBody skillId={skillId} from={from} to={to} />
      ) : (
        <ChangedText skillId={skillId} from={from} to={to} path={file} />
      )}
    </div>
  );
}

interface Versions {
  skillId: string;
  from: number;
  to: number;
}

function ChangedBody({ skillId, from, to }: Versions) {
  const { workspace } = useShell();
  const before = useQuery(skillVersionQuery(workspace.id, skillId, from));
  const after = useQuery(skillVersionQuery(workspace.id, skillId, to));
  return (
    <Loaded query={before}>
      {({ body: old }: Skill["newest"]) => (
        <Loaded query={after}>
          {({ body }) => <ChangedFile file={textOf("Instructions", old, body)} />}
        </Loaded>
      )}
    </Loaded>
  );
}

function ChangedText({ skillId, from, to, path }: Versions & { path: string }) {
  const { workspace } = useShell();
  const before = useQuery(skillFileQuery(workspace.id, skillId, from, path));
  const after = useQuery(skillFileQuery(workspace.id, skillId, to, path));
  return (
    <Loaded query={before}>
      {({ text: old }) => (
        <Loaded query={after}>
          {({ text }) => <ChangedFile file={textOf(path, old, text ?? "")} />}
        </Loaded>
      )}
    </Loaded>
  );
}

function ChangedSettings({
  agentId,
  change: { nameBefore, from, to },
  name,
}: {
  agentId: string;
  change: Change<"settings">;
  name: string;
}) {
  const { workspace } = useShell();
  const { data: skills = [] } = useQuery(skillsQuery(workspace.id));
  const namesOf = ({ skillIds }: Agent["newest"]) =>
    skillIds
      .map((id) => skills.find((skill) => skill.id === id)?.name ?? "A skill only its owner sees")
      .toSorted()
      .join("\n");
  return (
    <Loaded query={useQuery(agentVersionsQuery(workspace.id, agentId))}>
      {(versions) => {
        const [before, after] = [from, to].map((number) =>
          versions.find((version) => version.number === number),
        );
        if (!before || !after) {
          return null;
        }
        const files = [
          textOf("Name", nameBefore, name),
          textOf("Instructions", before.instructions, after.instructions),
          textOf("Skills", namesOf(before), namesOf(after)),
        ];
        return (
          <div className="grid grid-cols-1 gap-4">
            {files.map((file) =>
              file.before?.text === file.after.text ? null : (
                <ChangedFile key={file.path} file={file} />
              ),
            )}
          </div>
        );
      }}
    </Loaded>
  );
}
