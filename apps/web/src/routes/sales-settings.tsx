import { can, changeSalesSettingsInput, currency, endpoints } from "@company/shared";
import type { ChangeSalesSettingsInput, Currency, DealList, DealStage } from "@company/shared";
import { cn } from "cn";
import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { useDrag } from "@/components/issues/use-drag";
import { RowMenu } from "@/components/row-menu";
import { StageIcon } from "@/components/sales/icons";
import { StagePicker } from "@/components/sales/pickers";
import { Screen } from "@/components/screen";
import { TextDialog } from "@/components/text-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Answer } from "@/hooks/use-edit";
import { useDeals } from "@/hooks/use-deal-list";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api";
import { countDeals } from "@/lib/deals";
import { explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";

export function SalesSettings() {
  const { workspace } = useShell();
  return (
    <Screen title="Sales" workspace={workspace.name}>
      <Loaded query={useDeals()}>
        {(list) => (
          <>
            <Stages list={list} />
            <CurrencyCard />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function useSettingsChange() {
  const { workspace } = useShell();
  return useChange(
    workspace.id,
    (input: ChangeSalesSettingsInput) =>
      call(endpoints.changeSalesSettings, { workspaceId: workspace.id }, input),
    `sales settings of ${workspace.id}`,
  );
}

const describe = (error: unknown) =>
  codeOf(error) === "changed_elsewhere"
    ? "Someone else changed this meanwhile. Your change was not saved."
    : codeOf(error) === "not_found"
      ? "Someone deleted this stage."
      : explain(error);

type Asking = { what: "new" } | { what: "rename" | "delete"; stage: DealStage };

function Stages({ list: { stages, deals } }: { list: DealList }) {
  const { workspace } = useShell();
  const isEditor = can(workspace.role, "workspace.edit");
  const { mutate, isPending, error, reset } = useSettingsChange();
  const [asking, setAsking] = useState<Asking | null>(null);
  const close = () => {
    setAsking(null);
  };
  const move = (stage: DealStage, index: number) => {
    const from = stages.map(({ id }) => id);
    const to = from.filter((id) => id !== stage.id).toSpliced(index, 0, stage.id);
    mutate({ change: "orderStages", from, to });
  };
  const group = { key: "stages" };
  const drag = useDrag<DealStage, typeof group>({
    placesIn: () => stages,
    canDrop: () => !isPending,
    onDrop: (stage, _from, _to, index) => {
      move(stage, index);
    },
  });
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
          <ol
            aria-label="Stages"
            className={cn("divide-y border-y text-sm", isPending && "opacity-50")}
            {...drag.group(group)}
          >
            {stages.map((stage, index) => {
              const mark = drag.over?.mark?.id === stage.id ? drag.over.mark.side : null;
              return (
                <li
                  key={stage.id}
                  data-row={stage.id}
                  {...(isEditor ? drag.item(stage, group.key, stage.name) : null)}
                  className={cn(
                    "relative flex min-h-11 items-center gap-3",
                    drag.dragged === stage.id && "opacity-50",
                    mark && "before:absolute before:inset-x-0 before:h-0.5 before:bg-ring",
                    mark === "above" && "before:-top-px",
                    mark === "below" && "before:-bottom-px",
                  )}
                >
                  {isEditor ? (
                    <GripVertical
                      aria-hidden
                      className="size-4 shrink-0 cursor-grab text-muted-foreground"
                    />
                  ) : null}
                  <StageIcon stages={stages} id={stage.id} />
                  <span title={stage.name} className="min-w-0 flex-1 truncate">
                    {stage.name}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {countDeals(countIn(stage))}
                  </span>
                  {isEditor ? (
                    <RowMenu name={stage.name}>
                      <DropdownMenuItem
                        onClick={() => {
                          reset();
                          setAsking({ what: "rename", stage });
                        }}
                      >
                        <Pencil />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={index === 0}
                        onClick={() => {
                          move(stage, index - 1);
                        }}
                      >
                        <ArrowUp />
                        Move up
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={index === stages.length - 1}
                        onClick={() => {
                          move(stage, index + 1);
                        }}
                      >
                        <ArrowDown />
                        Move down
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={stages.length === 1}
                        onClick={() => {
                          reset();
                          setAsking({ what: "delete", stage });
                        }}
                      >
                        <Trash2 />
                        Delete
                      </DropdownMenuItem>
                    </RowMenu>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {error ? <ErrorText>{describe(error)}</ErrorText> : null}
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

/** For a dialog about the name of a stage, which says itself what went wrong. */
function useNameEdit() {
  const { mutateAsync, isPending, error, reset } = useSettingsChange();
  return {
    edit: { isPending, refusal: error && describe(error), forget: reset },
    save: (input: ChangeSalesSettingsInput): Promise<Answer<string>> =>
      mutateAsync(input).then(
        () => ({ isSaved: true }),
        () => ({ isSaved: false, now: null }),
      ),
  };
}
const nameInput = changeSalesSettingsInput.options[1].shape.name;

function NewStage({ onClose }: { onClose: () => void }) {
  const { edit, save } = useNameEdit();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id] = useState(() => crypto.randomUUID());
  return (
    <TextDialog
      title="New stage"
      description="It comes last. You can move it afterwards."
      label="Name"
      start=""
      icon={Plus}
      action="Create stage"
      read={(text) => nameInput.safeParse(text)}
      edit={edit}
      save={(name) => save({ change: "addStage", id, name })}
      onClose={onClose}
    />
  );
}

function RenameStage({ stage: { id, name }, onClose }: { stage: DealStage; onClose: () => void }) {
  const { edit, save } = useNameEdit();
  return (
    <TextDialog
      title="Rename stage"
      description="Its deals stay in it."
      label="Name"
      start={name}
      read={(text) => nameInput.safeParse(text)}
      edit={edit}
      save={(to, from) => save({ change: "renameStage", id, from, to })}
      onClose={onClose}
    />
  );
}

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
  const to = others.find((stage) => stage.id === chosen) ?? before ?? others[0];
  const remove = useChange(workspace.id, () =>
    call(
      endpoints.changeSalesSettings,
      { workspaceId: workspace.id },
      { change: "deleteStage", id, to: count > 0 ? (to?.id ?? null) : null },
    ),
  );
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
            <StagePicker stages={others} value={to.id} onChange={setChosen} />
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

const currencyNames = new Intl.DisplayNames("en", { type: "currency" });
const symbolOf = (code: Currency) =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
  })
    .formatToParts(0)
    .find(({ type }) => type === "currency")?.value ?? code;
const currencies = currency.options.map((value) => ({
  value,
  label: `${currencyNames.of(value) ?? value} (${symbolOf(value)})`,
}));

function CurrencyCard() {
  const { workspace } = useShell();
  const isEditor = can(workspace.role, "workspace.edit");
  const { mutate, isPending, error, variables } = useSettingsChange();
  const value = isPending && variables.change === "currency" ? variables.to : workspace.currency;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Currency</CardTitle>
        <CardDescription>
          All values of deals use it. Changing it converts nothing.
          {isEditor ? null : " Only the owner and admins can change it."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3">
          <FormField label="Currency">
            {(control) => (
              <Select
                items={currencies}
                value={value}
                disabled={!isEditor || isPending}
                onValueChange={(next) => {
                  const { data: to } = currency.safeParse(next);
                  if (to && to !== workspace.currency) {
                    mutate({ change: "currency", from: workspace.currency, to });
                  }
                }}
              >
                <SelectTrigger {...control} className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((each) => (
                    <SelectItem key={each.value} value={each.value}>
                      {each.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          {error ? <ErrorText>{describe(error)}</ErrorText> : null}
        </div>
      </CardContent>
    </Card>
  );
}
