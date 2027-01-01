import { serverHeaders } from "@company/shared";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { AgentChoice } from "@/features/agents/parts/agent-choice";
import { useAddServer } from "@/features/connections/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { SetupDialog } from "./setup-dialog.tsx";

interface Header {
  id: string;
  name: string;
  value: string;
}

/** What every request to the server carries, such as a key. */
const HeaderFields = ({
  headers,
  areValid,
  onChange,
}: {
  headers: Array<Header>;
  areValid: boolean;
  onChange: (headers: Array<Header>) => void;
}) => (
  <>
    {headers.map((header, index) => {
      const update = (patch: Partial<typeof header>) => {
        onChange(headers.map((row) => (row === header ? { ...row, ...patch } : row)));
      };
      return (
        <div key={header.id} className="flex items-end gap-2">
          <TextField
            label="Header name"
            required
            placeholder="X-API-Key"
            value={header.name}
            onText={(text) => {
              update({ name: text });
            }}
          />
          <TextField
            label="Value"
            type="password"
            autoComplete="new-password"
            required
            value={header.value}
            onText={(value) => {
              update({ value });
            }}
          />
          <IconButton
            type="button"
            size="icon"
            label={"Remove header " + (header.name || String(index + 1))}
            onClick={() => {
              onChange(headers.filter((row) => row !== header));
            }}
          >
            <X />
          </IconButton>
        </div>
      );
    })}
    {!areValid && headers.every((row) => row.name && row.value) ? (
      <ErrorText>Check for duplicate or reserved header names and invalid values.</ErrorText>
    ) : null}
    <Button
      type="button"
      variant="outline"
      disabled={headers.length >= 8}
      onClick={() => {
        onChange([...headers, { id: crypto.randomUUID(), name: "", value: "" }]);
      }}
    >
      <Plus data-icon="inline-start" />
      Add header
    </Button>
  </>
);

export function AddServer({
  name: given = "",
  agentId: chosen,
  close,
}: {
  name?: string;
  agentId: string | null | undefined;
  close: () => void;
}) {
  const { workspace } = useShell();
  // The same for every try, so that sending again after a lost answer adds one server.
  const [id] = useState(() => crypto.randomUUID());
  const [agentId, setAgentId] = useState(chosen);
  const [name, setName] = useState(given);
  const [address, setAddress] = useState("");
  const [headers, setHeaders] = useState<Array<Header>>([]);
  const add = useAddServer(workspace.id, id);
  const sent = Object.fromEntries(
    headers.map((header) => [header.name.trim().toLowerCase(), header.value]),
  );
  const areHeadersValid =
    Object.keys(sent).length === headers.length && serverHeaders.safeParse(sent).success;
  return (
    <SetupDialog
      title="Add MCP server"
      description="Enter the address your tool provider gave you."
      isUnsaved={address !== "" || headers.length > 0 || name !== given}
      isReady={areHeadersValid && agentId !== undefined}
      save={add}
      submit={{ icon: Plus, label: "Add server" }}
      onSubmit={() => {
        if (agentId === undefined) {
          return;
        }
        add.mutate(
          { name, address, agentId, headers: sent },
          {
            onSuccess: () => {
              toast.success("Server added.");
              close();
            },
          },
        );
      }}
      close={close}
    >
      <AgentChoice what="server" value={agentId} onChange={setAgentId} />
      <TextField label="Server name" required maxLength={80} value={name} onText={setName} />
      <TextField
        label="Server address"
        type="url"
        required
        maxLength={2048}
        placeholder="https://mail.example/mcp"
        value={address}
        onText={setAddress}
      />
      <HeaderFields headers={headers} areValid={areHeadersValid} onChange={setHeaders} />
    </SetupDialog>
  );
}
