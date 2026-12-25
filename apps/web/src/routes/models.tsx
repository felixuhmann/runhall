import { can, endpoints } from "@company/shared";
import type { ModelConnection, ModelSettings } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Cpu, MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { ConnectionDialog } from "@/components/connection-dialog";
import { Loaded } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { Screen } from "@/components/screen";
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
import { explain } from "@/lib/messages";
import { modelsQuery, useChange } from "@/lib/queries";
import { UnknownScreen, useShell } from "@/routes/shell";

export function Models() {
  const { workspace } = useShell();
  return can(workspace, "models.manage") ? <ManageModels /> : <UnknownScreen />;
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
          Add connection
        </Button>
      }
    >
      <Loaded query={query}>
        {(settings) =>
          settings.connections.length > 0 ? (
            <>
              <AskModelCard settings={settings} />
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
              <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  setIsRemoving(true);
                }}
              >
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
