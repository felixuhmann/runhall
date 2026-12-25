import { can, endpoints } from "@company/shared";
import type { Budget, ModelConnection, ModelSettings } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Cpu, MoreHorizontal, Pencil, Plus, Trash2, TriangleAlert, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BudgetDialog } from "@/components/budget-dialog";
import { Confirm } from "@/components/confirm";
import { ConnectionDialog } from "@/components/connection-dialog";
import { Loaded } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
              <AskModelCard settings={settings} />
              <BudgetCard settings={settings} />
              {settings.connections.map((connection) => (
                <ConnectionCard
                  key={connection.id}
                  connection={connection}
                  asked={settings.ask?.connectionId === connection.id ? settings.ask.model : null}
                  onEdit={() => {
                    setDraft({ id: connection.id, stored: connection });
                  }}
                />
              ))}
            </>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Cpu aria-hidden />
                </EmptyMedia>
                <EmptyTitle>No models are connected</EmptyTitle>
                <EmptyDescription>
                  Add a connection to choose the model that answers questions in Ask.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        }
      </Loaded>
      {draft ? (
        <ConnectionDialog
          connectionId={draft.id}
          stored={draft.stored}
          onClose={() => {
            setDraft(undefined);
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
        <CardTitle>Ask</CardTitle>
        <CardDescription>Every question in this workspace goes to this model.</CardDescription>
      </CardHeader>
      <CardContent>
        <FormField
          label="Model for Ask"
          hint={ask ? undefined : "Ask has no model yet, so nobody can ask questions."}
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
                    onSuccess: () => toast.success(`Ask now uses ${option.label}.`),
                    onError: (error) => toast.error(explain(error)),
                  });
                }
              }}
            >
              <SelectTrigger {...control} className="w-full min-w-0">
                <SelectValue placeholder="Choose a model" />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {options.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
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
  if (!asked) {
    return null;
  }
  const unit = asked.reportsCost ? "usd" : "tokens";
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
    : `${budget} does not count this model, because its endpoint does not report charges. Set one in tokens.`;
}

function ConnectionCard({
  connection: { id: connectionId, name, address, hasKey, models },
  asked,
  onEdit,
}: {
  connection: ModelConnection;
  /** The model of this connection that Ask uses. */
  asked: string | null;
  onEdit: () => void;
}) {
  const { workspace } = useShell();
  const [isRemoving, setIsRemoving] = useState(false);
  const remove = useChange(workspace.id, () =>
    call(endpoints.removeConnection, { workspaceId: workspace.id, connectionId }, null),
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="min-w-0 wrap-anywhere">
          <h2>{name}</h2>
        </CardTitle>
        <CardDescription className="min-w-0 wrap-anywhere">
          {address} · {hasKey ? "Key stored" : "No key"}
        </CardDescription>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} />}
            >
              <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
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
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Model</TableHead>
              <TableHead className="text-right">Context window</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {models.map(({ name: model, contextWindow }) => (
              <TableRow key={model}>
                <TableCell>{model}</TableCell>
                <TableCell className="text-right">
                  {contextWindow === null
                    ? "Unknown"
                    : `${contextWindow.toLocaleString("en")} tokens`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <Confirm
        isOpen={isRemoving}
        onOpenChange={setIsRemoving}
        icon={Trash2}
        title={`Remove ${name}?`}
        body={
          asked === null
            ? "Its models and its stored key are deleted."
            : `Ask uses ${asked} from this connection and stops answering until you choose another model. Its stored key is deleted.`
        }
        action="Remove connection"
        mutation={remove}
        onDone={() => toast.success(`${name} was removed.`)}
      />
    </Card>
  );
}
