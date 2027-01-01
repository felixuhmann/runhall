import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Link } from "react-router";
import { Segmented } from "@/components/common/segmented";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { agentQuery } from "@/features/agents/api/queries";
import { agentSettingsPath } from "@/features/agents/model/address";
import { serversQuery } from "@/features/connections/api/queries";
import { examples, missingFor, neededFor, workingTools } from "@/features/routines/model/examples";
import type { Example } from "@/features/routines/model/examples";
import type { ExampleDrafts } from "@/features/routines/parts/form/use-example-drafts";
import { useShell } from "@/hooks/use-shell";

/** Whether a new routine begins empty or with one of the examples, and what that one needs. */
export function StartFrom({
  agentId,
  drafts: { isExample, example: picked, setIsExample, setExample },
  onChange,
}: {
  agentId: string | null;
  drafts: ExampleDrafts;
  onChange: () => void;
}) {
  return (
    <Field>
      <FieldTitle>Start from</FieldTitle>
      <Segmented
        label="Start from"
        value={isExample ? "example" : "blank"}
        options={[
          { value: "blank", name: "Blank" },
          { value: "example", name: "Example" },
        ]}
        onChange={(value) => {
          setIsExample(value === "example");
          onChange();
        }}
      />
      {isExample ? (
        <div role="group" aria-label="Examples" className="grid grid-cols-2 gap-2">
          {examples.map((example) => (
            <button
              key={example.name}
              type="button"
              aria-pressed={example.name === picked?.name}
              className={cn(
                "grid content-start gap-0.5 rounded-lg border px-3 py-2 text-left text-sm outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50",
                example.name === picked?.name && "border-foreground bg-muted",
              )}
              onClick={() => {
                setExample(example);
                onChange();
              }}
            >
              <span className="font-medium">{example.name}</span>
              <span className="text-xs text-muted-foreground">{example.line}</span>
            </button>
          ))}
        </div>
      ) : null}
      {isExample && picked && agentId ? <Needs agentId={agentId} example={picked} /> : null}
    </Field>
  );
}

/** Says which accounts it needs that this agent does not have. Only who can edit the agent sees them. */
function Needs({ agentId, example }: { agentId: string; example: Example }) {
  const { workspace } = useShell();
  const { data: agent } = useQuery(agentQuery(workspace.id, agentId));
  const canEdit = agent?.canEdit === true;
  const servers = useQuery({ ...serversQuery(workspace.id, agentId), enabled: canEdit });
  if (!agent?.yours) {
    return null;
  }
  if (!canEdit || servers.error) {
    const needed = neededFor(example);
    return needed ? <FieldDescription>This example needs {needed}.</FieldDescription> : null;
  }
  if (!servers.data) {
    return null;
  }
  const missing = missingFor(example, workingTools(agent.yours.tools, servers.data));
  return missing ? (
    <FieldDescription>
      {agent.name} has no working tools for {missing}. Choose some in{" "}
      <Link to={agentSettingsPath(workspace.id, agentId)}>its settings</Link>, or this routine
      cannot do all of its work.
    </FieldDescription>
  ) : null;
}
