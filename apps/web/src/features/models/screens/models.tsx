import { can } from "@company/shared";
import type { ModelConnection } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Cpu, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { modelsQuery } from "@/features/models/api/queries";
import { AddModelDialog } from "@/features/models/components/add-model-dialog";
import { ConnectionCard } from "@/features/models/components/connection-card";
import { ConnectionDialog } from "@/features/models/components/connection-dialog";
import { DefaultModelCard } from "@/features/models/components/default-model-card";
import { useShell } from "@/hooks/use-shell";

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
                <DefaultModelCard settings={settings} />
              ) : null}
              {settings.connections.map((connection) => (
                <ConnectionCard
                  key={connection.id}
                  connection={connection}
                  defaultModel={
                    settings.default?.connectionId === connection.id ? settings.default.model : null
                  }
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
              body="Add a connection to choose the models that agents work with."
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
