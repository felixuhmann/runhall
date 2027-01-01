import type { DealList, DealStage } from "@company/shared";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { OrderedList } from "@/components/common/ordered-list";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { countDeals } from "@/features/deals/model/amount";
import { StageIcon } from "@/features/deals/parts/icons";
import { StagePicker } from "@/features/deals/parts/stage-picker";
import { useChangeSettings, useDeleteFromSettings } from "@/features/sales-fields/api/mutations";
import {
  describeRefusal,
  useIsSalesEditor,
} from "@/features/sales-fields/hooks/use-sales-settings";
import { useShell } from "@/hooks/use-shell";
import { NameDialog } from "./name-dialog.tsx";

type Asking = { what: "new" } | { what: "rename" | "delete"; stage: DealStage };

export function StageSettings({ list: { stages, deals } }: { list: DealList }) {
  const isEditor = useIsSalesEditor();
  const { workspace } = useShell();
  const { mutate, isPending, error, reset } = useChangeSettings(workspace.id);
  const [asking, setAsking] = useState<Asking | null>(null);
  const close = () => {
    setAsking(null);
  };
  const countIn = ({ id }: DealStage) => deals.filter(({ stage }) => stage.id === id).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Stages</CardTitle>
        <CardDescription>
          The steps of a deal, from left to right on the board.
          {isEditor ? null : " Only the owner and admins can change them."}
        </CardDescription>
        {isEditor ? (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                reset();
                setAsking({ what: "new" });
              }}
            >
              <Plus aria-hidden data-icon="inline-start" />
              New stage
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="grid gap-3">
          <OrderedList
            label="Stages"
            items={stages}
            isPending={isPending}
            canEdit={isEditor}
            isKept={stages.length === 1}
            onOrder={(from, to) => {
              mutate({ change: "orderStages", from, to });
            }}
            onRename={(stage) => {
              reset();
              setAsking({ what: "rename", stage });
            }}
            onDelete={(stage) => {
              reset();
              setAsking({ what: "delete", stage });
            }}
          >
            {(stage) => (
              <>
                <StageIcon stages={stages} id={stage.id} />
                <span title={stage.name} className="min-w-0 flex-1 truncate">
                  {stage.name}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {countDeals(countIn(stage))}
                </span>
              </>
            )}
          </OrderedList>
          {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
        </div>
      </CardContent>
      {asking?.what === "new" ? <NewStage onClose={close} /> : null}
      {asking?.what === "rename" ? <RenameStage stage={asking.stage} onClose={close} /> : null}
      {asking?.what === "delete" ? (
        <DeleteStage
          stage={asking.stage}
          stages={stages}
          count={countIn(asking.stage)}
          onClose={close}
        />
      ) : null}
    </Card>
  );
}

function NewStage({ onClose }: { onClose: () => void }) {
  // The same for every try, so that sending again after a lost answer makes one.
  const [id] = useState(() => crypto.randomUUID());
  return (
    <NameDialog
      title="New stage"
      description="It comes last. You can move it afterwards."
      action="Create stage"
      inputOf={(name) => ({ change: "addStage", id, name })}
      onClose={onClose}
    />
  );
}

const RenameStage = ({
  stage: { id, name },
  onClose,
}: {
  stage: DealStage;
  onClose: () => void;
}) => (
  <NameDialog
    title="Rename stage"
    description="Its deals stay in it."
    start={name}
    inputOf={(to) => ({ change: "renameStage", id, from: name, to })}
    onClose={onClose}
  />
);

function DeleteStage({
  stage: { id, name },
  stages,
  count,
  onClose,
}: {
  stage: DealStage;
  stages: Array<DealStage>;
  count: number;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const [chosen, setChosen] = useState<string>();
  const others = stages.filter((stage) => stage.id !== id);
  const before = stages[stages.findIndex((stage) => stage.id === id) - 1];
  const next = others.find((stage) => stage.id === chosen) ?? before ?? others[0];
  const remove = useDeleteFromSettings(workspace.id, {
    change: "deleteStage",
    id,
    to: count > 0 ? (next?.id ?? null) : null,
  });
  const { sent } = remove;
  // The order can change while this waits. What was confirmed stays on the screen.
  const to = sent ? others.find((stage) => stage.id === sent.to) : next;
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Delete the stage ${name}?`}
      body={
        count > 0
          ? `Its ${countDeals(count)} ${count === 1 ? "goes" : "go"} to another stage.`
          : "It has no deals."
      }
      details={
        count > 0 && to ? (
          <div className="flex flex-wrap items-center gap-2 p-1 text-sm">
            Move {count === 1 ? "it" : "them"} to
            <StagePicker
              stages={others}
              value={to.id}
              onChange={setChosen}
              isLocked={remove.isPending}
            />
          </div>
        ) : null
      }
      action="Delete stage"
      mutation={remove}
      onDone={() => {
        toast.success(`${name} is deleted.`);
      }}
    />
  );
}
