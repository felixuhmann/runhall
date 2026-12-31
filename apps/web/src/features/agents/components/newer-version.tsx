import { endpoints } from "@company/shared";
import type { Agent, AgentVersion } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileDiff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isSameModel, isSameSkills } from "@/features/agents/model/agents";
import { skillsQuery } from "@/features/skills/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";

/** For a teammate who still uses `yours`. They see what is new before they take it. */
export function NewerVersion({ agent, yours }: { agent: Agent; yours: AgentVersion }) {
  const { workspace } = useShell();
  const [isLooking, setIsLooking] = useState(false);
  const { name, newest } = agent;
  const { data: skills = [] } = useQuery(skillsQuery(workspace.id));
  const namesOf = (ids: Array<string>) =>
    ids
      .map(
        (id) => skills.find((skill) => skill.id === id)?.name ?? "A skill that only its owner sees",
      )
      .toSorted()
      .join("\n") || "No skills";
  const update = useChange(workspace.id, () =>
    call(
      endpoints.updateAgent,
      { workspaceId: workspace.id, agentId: agent.id },
      { version: newest.number },
    ),
  );
  const takeIt = (size: "sm" | "default") => (
    <PendingButton
      icon={RefreshCw}
      size={size}
      pending={update.isPending}
      onClick={() => {
        // Taking the update removes this notice during the reload.
        void update.mutateAsync().then(
          (updated) =>
            toast.success(
              `New messages use version ${updated.yours?.number ?? newest.number}. Work under way keeps its version.`,
            ),
          (error: unknown) => toast.error(explain(error)),
        );
      }}
    >
      Update
    </PendingButton>
  );
  return (
    <div className="px-4 pb-2">
      <Alert role="status">
        <RefreshCw />
        <AlertDescription>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="wrap-anywhere">
              {newest.by} changed this agent. New messages still use the version you have.
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setIsLooking(true);
                }}
              >
                <FileDiff aria-hidden data-icon="inline-start" />
                What changed
              </Button>
              {takeIt("sm")}
            </div>
          </div>
        </AlertDescription>
      </Alert>
      <Dialog open={isLooking} onOpenChange={setIsLooking}>
        <DialogContent className="max-h-svh overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">What changed in {name}</DialogTitle>
            <DialogDescription>
              {newest.by} saved version {newest.number}, {formatInstant(newest.at)}. You have
              version {yours.number}.
            </DialogDescription>
          </DialogHeader>
          <Difference
            label="Instructions"
            isSame={yours.instructions === newest.instructions}
            yours={yours.instructions}
            newest={newest.instructions}
          />
          <Difference
            label="Default model"
            isSame={isSameModel(yours.model, newest.model)}
            yours={yours.model?.model ?? "No model"}
            newest={newest.model?.model ?? "No model"}
          />
          <Difference
            label="Skills"
            isSame={isSameSkills(yours.skillIds, newest.skillIds)}
            yours={namesOf(yours.skillIds)}
            newest={namesOf(newest.skillIds)}
          />
          <Difference
            label="Tools"
            isSame={JSON.stringify(yours.tools) === JSON.stringify(newest.tools)}
            yours={yours.tools.map((tool) => tool.name).join(", ") || "None"}
            newest={newest.tools.map((tool) => tool.name).join(", ") || "None"}
          />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Not now</DialogClose>
            {takeIt("default")}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Difference({
  label,
  isSame,
  yours,
  newest,
}: {
  label: string;
  isSame: boolean;
  yours: string;
  newest: string;
}) {
  return (
    <section aria-label={label} className="grid gap-2 text-sm">
      <h3 className="font-medium">{label}</h3>
      {isSame ? (
        <p className="text-muted-foreground">Did not change.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            { title: "The version you have", text: yours },
            { title: "The newest version", text: newest },
          ].map(({ title, text }) => (
            <div key={title} className="grid content-start gap-1 rounded-lg border p-3">
              <h4 className="text-muted-foreground">{title}</h4>
              <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
