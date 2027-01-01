import { budgetUnitOf } from "@company/shared";
import type { ModelConnection } from "@company/shared";
import { Pencil, Plus, Trash2, TriangleAlert, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { IconButton } from "@/components/common/icon-button";
import { RowMenu } from "@/components/common/row-menu";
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
import { useRemoveConnection, useRemoveModel } from "@/features/models/api/mutations";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { ProviderBudgetDialog } from "@/features/usage/parts/budget-dialog";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";
import { formatAmount } from "@/lib/format/numbers";

/** What a provider used this month, and how much it may use. */
function BudgetRow({ connection: { models, budget, used } }: { connection: ModelConnection }) {
  const unit = budget?.unit ?? budgetUnitOf(models);
  const uncounted = models.flatMap((model) => (model.reportsCost ? [] : [model.name]));
  const amount = formatAmount(unit, used[unit]);
  return (
    <>
      <Item variant="muted" size="sm">
        <ItemMedia variant="icon">
          <Wallet aria-hidden />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle>Monthly budget</ItemTitle>
          <ItemDescription>
            {budget
              ? `Used ${amount} of ${formatAmount(unit, budget.amount)} this month.`
              : `Used ${amount} this month. Nothing limits it until you set a budget.`}
          </ItemDescription>
        </ItemContent>
        {budget && used[unit] >= budget.amount ? (
          <ItemActions>
            <Badge variant="destructive">Used up</Badge>
          </ItemActions>
        ) : null}
      </Item>
      {budget?.unit === "usd" && uncounted.length > 0 ? (
        <Alert role="note">
          <TriangleAlert />
          <AlertDescription className="wrap-anywhere">
            Usage of {formatNames(uncounted)} does not count toward this budget in dollars. When it
            runs out, all models here pause. Set a budget in tokens to count every model.
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

/** Edits or removes the connection. */
function ConnectionMenu({
  connection: { id, name },
  defaultModel,
  onEdit,
}: {
  connection: ModelConnection;
  defaultModel: string | null;
  onEdit: () => void;
}) {
  const { workspace } = useShell();
  const [isRemoving, setIsRemoving] = useState(false);
  const remove = useRemoveConnection(workspace.id, id);
  return (
    <>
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
      <Confirm
        isOpen={isRemoving}
        onOpenChange={setIsRemoving}
        icon={Trash2}
        title={`Remove ${name}?`}
        body={
          defaultModel === null
            ? "Its models and its stored key are deleted."
            : `New agents start on ${defaultModel} from this connection, until you choose another default. Threads and agents on its models need another one. Its stored key is deleted.`
        }
        action="Remove connection"
        mutation={remove}
        onDone={() => toast.success(`${name} was removed.`)}
      />
    </>
  );
}

export function ConnectionCard({
  connection,
  defaultModel,
  onEdit,
  onAddModel,
}: {
  connection: ModelConnection;
  /** The model of this connection that new agents start on. */
  defaultModel: string | null;
  onEdit: () => void;
  onAddModel: () => void;
}) {
  const { id: connectionId, name, address, hasKey, models } = connection;
  const [isBudgeting, setIsBudgeting] = useState(false);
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
          <ConnectionMenu connection={connection} defaultModel={defaultModel} onEdit={onEdit} />
        </CardAction>
      </CardHeader>
      {models.length > 0 ? (
        <CardContent>
          <div className="grid grid-cols-1 gap-4">
            <ItemGroup>
              {models.map(({ name: model, readsPictures }) => (
                <ModelRow
                  key={model}
                  connectionId={connectionId}
                  model={model}
                  readsPictures={readsPictures}
                  isDefault={defaultModel === model}
                />
              ))}
            </ItemGroup>
            <BudgetRow connection={connection} />
          </div>
        </CardContent>
      ) : null}
      <CardFooter>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={onAddModel}>
            <Plus aria-hidden data-icon="inline-start" />
            Add model
          </Button>
          {models.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Set budget of ${name}`}
              onClick={() => {
                setIsBudgeting(true);
              }}
            >
              <Wallet aria-hidden data-icon="inline-start" />
              Set budget
            </Button>
          ) : null}
        </div>
      </CardFooter>
      <ProviderBudgetDialog
        isOpen={isBudgeting}
        onOpenChange={setIsBudgeting}
        connection={connection}
      />
    </Card>
  );
}

function ModelRow({
  connectionId,
  model,
  isDefault,
  readsPictures,
}: {
  connectionId: string;
  model: string;
  isDefault: boolean;
  readsPictures: boolean;
}) {
  const { workspace } = useShell();
  const [isRemoving, setIsRemoving] = useState(false);
  const remove = useRemoveModel(workspace.id, connectionId, model);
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
        {isDefault ? <Badge variant="secondary">Default</Badge> : null}
        <IconButton
          label={`Remove ${model}`}
          onClick={() => {
            setIsRemoving(true);
          }}
        >
          <Trash2 aria-hidden />
        </IconButton>
      </ItemActions>
      <Confirm
        isOpen={isRemoving}
        onOpenChange={setIsRemoving}
        icon={Trash2}
        title={`Remove ${model}?`}
        body={
          isDefault
            ? "New agents start on this model until you choose another default. Threads and agents on it need another one."
            : "Threads and agents on it need another one. You can add it again at any time."
        }
        action="Remove model"
        mutation={remove}
        onDone={() => toast.success(`${model} was removed.`)}
      />
    </Item>
  );
}
