import { can, endpoints } from "@company/shared";
import type { Budget, ModelConnection, ModelSettings } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Cpu, Pencil, Plus, Trash2, TriangleAlert, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AddModelDialog } from "@/components/add-model-dialog";
import { BudgetDialog } from "@/components/budget-dialog";
import { Confirm } from "@/components/confirm";
import { ConnectionDialog } from "@/components/connection-dialog";
import { EmptyState, Loaded } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { ModelIcon } from "@/components/model-icon";
import { RowMenu } from "@/components/row-menu";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { call } from "@/lib/api";
import { explain, formatAmount } from "@/lib/messages";
import { modelsQuery, useChange } from "@/lib/queries";
import { UnknownScreen, useShell } from "@/routes/shell";

export function Models() {
  const { workspace } = useShell();
  return can(workspace.role, "models.manage") ? <ManageModels /> : <UnknownScreen />;
}

function ManageModels() {
  const { workspace } = useShell();
  const query = useQuery(modelsQuery(workspace.id));
  const [draft, setDraft] = useState<{ id: string; stored?: ModelConnection }>();
  const [addingTo, setAddingTo] = useState<ModelConnection>();
  return (
    <Screen
      title="Models"
      workspace={workspace.name}
      actions={
        <Button
          size="sm"
          onClick={() => {
            setDraft({ id: crypto.randomUUID() });
          }}
        >
          <Plus aria-hidden data-icon="inline-start" />
          Add connection
        </Button>
      }
    >
      <Loaded query={query}>
        {(settings) =>
          settings.connections.length > 0 ? (
            <>
              {settings.connections.some(({ models }) => models.length > 0) ? (
                <AskModelCard settings={settings} />
              ) : null}
              <BudgetCard settings={settings} />
              {settings.connections.map((connection) => (
                <ConnectionCard
                  key={connection.id}
                  connection={connection}
                  asked={settings.ask?.connectionId === connection.id ? settings.ask.model : null}
                  onEdit={() => {
                    setDraft({ id: connection.id, stored: connection });
                  }}
                  onAddModel={() => {
                    setAddingTo(connection);
                  }}
                />
              ))}
            </>
          ) : (
            <EmptyState
              icon={Cpu}
              title="No models are connected"
              body="Add a connection to choose the models that answer questions in Ask."
            />
          )
        }
      </Loaded>
      {draft ? (
        <ConnectionDialog
          connectionId={draft.id}
          stored={draft.stored}
          onSaved={(connection) => {
            setDraft(undefined);
            if (connection.models.length === 0) {
              setAddingTo(connection);
            }
          }}
          onClose={() => {
            setDraft(undefined);
          }}
        />
      ) : null}
      {addingTo ? (
        <AddModelDialog
          // A new connection is not in the list yet.
          connection={query.data?.connections.find(({ id }) => id === addingTo.id) ?? addingTo}
          onClose={() => {
            setAddingTo(undefined);
          }}
        />
      ) : null}
    </Screen>
  );
}

function AskModelCard({ settings: { connections, ask } }: { settings: ModelSettings }) {
  const { workspace } = useShell();
  const pick = useChange(workspace.id, (input: NonNullable<ModelSettings["ask"]>) =>
    call(endpoints.setAskModel, { workspaceId: workspace.id }, input),
  );
  const options = connections.flatMap(({ id, name, models }) =>
    models.map((model) => ({
      value: `${id}/${model.name}`,
      label: `${model.name} · ${name}`,
      pick: { connectionId: id, model: model.name },
    })),
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Default model</CardTitle>
        <CardDescription>
          New threads start on this model. Anyone can pick another one for a new thread.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FormField
          label="Default model"
          hint={
            ask ? undefined : "There is no default yet, so people pick a model for each thread."
          }
        >
          {(control) => (
            <Select
              items={options}
              value={ask ? `${ask.connectionId}/${ask.model}` : null}
              disabled={pick.isPending}
              onValueChange={(value) => {
                const option = options.find((each) => each.value === value);
                if (option) {
                  pick.mutate(option.pick, {
                    onSuccess: () => toast.success(`New threads now start on ${option.label}.`),
                    onError: (error) => toast.error(explain(error)),
                  });
                }
              }}
            >
              <SelectTrigger {...control} className="w-full min-w-0">
                {ask ? <ModelIcon name={ask.model} /> : null}
                <SelectValue placeholder="Choose a model" />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {options.map(({ value, label, pick: { model } }) => (
                  <SelectItem key={value} value={value}>
                    <ModelIcon name={model} />
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
      </CardContent>
    </Card>
  );
}

function BudgetCard({ settings: { connections, ask, budget, used } }: { settings: ModelSettings }) {
  const [isSetting, setIsSetting] = useState(false);
  const asked = connections
    .find(({ id }) => id === ask?.connectionId)
    ?.models.find(({ name }) => name === ask?.model);
  if (connections.every(({ models }) => models.length === 0)) {
    return null;
  }
  const unit = asked?.reportsCost ? "usd" : "tokens";
  const uncounted = connections.flatMap(({ name: connection, models }) =>
    models.flatMap(({ name, reportsCost }) => (reportsCost ? [] : [`${name} · ${connection}`])),
  );
  const limit = budget?.unit === unit ? ` of ${formatAmount(unit, budget.amount)}` : "";
  return (
    <Card>
      <CardHeader>
        <CardTitle>Monthly budget</CardTitle>
        <CardDescription>
          Used this month: {formatAmount(unit, used[unit])}
          {limit}.{budget ? null : " There is no limit."}
        </CardDescription>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsSetting(true);
            }}
          >
            <Wallet aria-hidden data-icon="inline-start" />
            Set budget
          </Button>
        </CardAction>
      </CardHeader>
      {budget && budget.unit !== unit ? (
        <CardContent>
          <Alert role="note">
            <TriangleAlert />
            <AlertDescription>{explainOtherUnit(budget)}</AlertDescription>
          </Alert>
        </CardContent>
      ) : (budget?.unit ?? unit) === "usd" && uncounted.length > 0 ? (
        <CardContent>
          <Alert role="note">
            <TriangleAlert />
            <AlertDescription>
              Dollars here leave out {new Intl.ListFormat("en").format(uncounted)}, because{" "}
              {uncounted.length === 1 ? "its endpoint does" : "their endpoints do"} not report
              charges.
            </AlertDescription>
          </Alert>
        </CardContent>
      ) : null}
      <BudgetDialog isOpen={isSetting} onOpenChange={setIsSetting} unit={unit} budget={budget} />
    </Card>
  );
}

/** What a budget means for a model that is measured in the other unit. */
function explainOtherUnit({ unit, amount }: Budget): string {
  const budget = `The budget of ${formatAmount(unit, amount)}`;
  return unit === "tokens"
    ? `${budget} still applies. Setting one in US dollars replaces it.`
    : `${budget} does not count the default model, because its endpoint does not report charges. Set one in tokens.`;
}

function ConnectionCard({
  connection: { id: connectionId, name, address, hasKey, models },
  asked,
  onEdit,
  onAddModel,
}: {
  connection: ModelConnection;
  /** The model of this connection that new threads start on. */
  asked: string | null;
  onEdit: () => void;
  onAddModel: () => void;
}) {
  const { workspace } = useShell();
  const [isRemoving, setIsRemoving] = useState(false);
  const target = { workspaceId: workspace.id, connectionId };
  const remove = useChange(workspace.id, () => call(endpoints.removeConnection, target, null));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="min-w-0 wrap-anywhere">
          <h2>{name}</h2>
        </CardTitle>
        <CardDescription className="min-w-0 wrap-anywhere">
          {address} · {hasKey ? "API key stored" : "No API key"}
        </CardDescription>
        <CardAction>
          <RowMenu name={name}>
            <DropdownMenuItem onClick={onEdit}>
              <Pencil />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                setIsRemoving(true);
              }}
            >
              <Trash2 />
              Remove
            </DropdownMenuItem>
          </RowMenu>
        </CardAction>
      </CardHeader>
      {models.length > 0 ? (
        <CardContent>
          <ItemGroup>
            {models.map(({ name: model, readsPictures }) => (
              <ModelRow
                key={model}
                target={target}
                model={model}
                readsPictures={readsPictures}
                isAsked={asked === model}
              />
            ))}
          </ItemGroup>
        </CardContent>
      ) : null}
      <CardFooter>
        <Button variant="outline" size="sm" onClick={onAddModel}>
          <Plus aria-hidden data-icon="inline-start" />
          Add model
        </Button>
      </CardFooter>
      <Confirm
        isOpen={isRemoving}
        onOpenChange={setIsRemoving}
        icon={Trash2}
        title={`Remove ${name}?`}
        body={
          asked === null
            ? "Its models and its stored key are deleted."
            : `New threads start on ${asked} from this connection, until you choose another default. Threads and agents on its models need another one. Its stored key is deleted.`
        }
        action="Remove connection"
        mutation={remove}
        onDone={() => toast.success(`${name} was removed.`)}
      />
    </Card>
  );
}

function ModelRow({
  target,
  model,
  isAsked,
  readsPictures,
}: {
  target: { workspaceId: string; connectionId: string };
  model: string;
  isAsked: boolean;
  readsPictures: boolean;
}) {
  const [isRemoving, setIsRemoving] = useState(false);
  const remove = useChange(target.workspaceId, () =>
    call(endpoints.removeModel, target, { name: model }),
  );
  return (
    <Item variant="outline" size="sm" role="listitem">
      <ItemMedia variant="icon">
        <ModelIcon name={model} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">{model}</ItemTitle>
        <ItemDescription>
          {readsPictures
            ? "Can see pictures and use the desktop."
            : "Can read page text. Picture and desktop tools are unavailable."}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {isAsked ? <Badge variant="secondary">Default</Badge> : null}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${model}`}
          onClick={() => {
            setIsRemoving(true);
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </ItemActions>
      <Confirm
        isOpen={isRemoving}
        onOpenChange={setIsRemoving}
        icon={Trash2}
        title={`Remove ${model}?`}
        body={
          isAsked
            ? "New threads start on this model until you choose another default. Threads and agents on it need another one."
            : "Threads and agents on it need another one. You can add it again at any time."
        }
        action="Remove model"
        mutation={remove}
        onDone={() => toast.success(`${model} was removed.`)}
      />
    </Item>
  );
}
