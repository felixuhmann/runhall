import { currency, endpoints } from "@company/shared";
import type { Currency, DealList, DealStage } from "@company/shared";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { OrderedList } from "@/components/common/ordered-list";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StagePicker } from "@/features/customers/parts/pickers";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { countDeals } from "@/features/deals/model/deals";
import { StageIcon } from "@/features/deals/parts/icons";
import { Fields } from "@/features/sales-fields/components/field-settings";
import { NameDialog } from "@/features/sales-fields/components/name-dialog";
import {
  describeRefusal,
  useIsSalesEditor,
  useSettingsChange,
} from "@/features/sales-fields/hooks/use-sales-settings";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/queries";

export function SalesSettings() {
  const { workspace } = useShell();
  return (
    <Screen title="Sales" workspace={workspace.name}>
      <Loaded query={useDeals()}>
        {(list) => (
          <>
            <Fields />
            <Stages list={list} />
            <CurrencyCard />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

type Asking = { what: "new" } | { what: "rename" | "delete"; stage: DealStage };

function Stages({ list: { stages, deals } }: { list: DealList }) {
  const isEditor = useIsSalesEditor();
  const { mutate, isPending, error, reset } = useSettingsChange();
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
  const isEditor = useIsSalesEditor();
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
          {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
        </div>
      </CardContent>
    </Card>
  );
}
