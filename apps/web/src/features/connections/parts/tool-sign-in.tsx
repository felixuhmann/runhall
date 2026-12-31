import { serverHeaders } from "@company/shared";
import type { McpServer, ToolAccount, ToolOwner } from "@company/shared";
import { ArrowUpRight, Plug, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { DraftPlace, useDialogPlace } from "@/components/common/draft-place";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { IconButton } from "@/components/common/icon-button";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AgentChoice } from "@/features/agents/parts/agent-choice";
import { addServer, connectAccount } from "@/features/connections/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";
import { formDraft } from "@/lib/leaving";

function field(
  label: string,
  value: string,
  change: (value: string) => void,
  {
    hint,
    ...input
  }: { hint?: string; type?: string; maxLength?: number; placeholder?: string } = {},
) {
  return (
    <FormField label={label} hint={hint}>
      {(control) => (
        <Input
          {...control}
          {...input}
          required
          value={value}
          autoComplete={input.type === "password" ? "new-password" : undefined}
          onChange={(event) => change(event.target.value)}
        />
      )}
    </FormField>
  );
}

export type Setup =
  /** `agentId` is chosen already. It is null for every agent, and undefined to ask. */
  | { kind: "server"; name?: string; agentId: string | null | undefined }
  | {
      kind: "account";
      server: McpServer;
      owner: ToolOwner;
      account: ToolAccount | undefined;
      title: string;
    };

export function ToolSignIn({ setup, close }: { setup: Setup; close: () => void }) {
  const { workspace } = useShell();
  const workspaceId = workspace.id;
  const [id] = useState(() => crypto.randomUUID());
  const original = setup.kind === "account" ? (setup.account?.label ?? "") : (setup.name ?? "");
  const [name, setName] = useState(original);
  const [address, setAddress] = useState("");
  const [agentId, setAgentId] = useState(setup.kind === "server" ? setup.agentId : null);
  const { pathname, search } = useLocation();
  const [headers, setHeaders] = useState<Array<{ id: string; name: string; value: string }>>([]);
  const [prompt, setPrompt] = useState<"key" | "client">();
  const [key, setKey] = useState("");
  const [client, setClient] = useState("");
  const [discard, setDiscard] = useState(false);
  const fields = Object.fromEntries(
    headers.map((item) => [item.name.trim().toLowerCase(), item.value]),
  );
  const invalid =
    Object.keys(fields).length !== headers.length || !serverHeaders.safeParse(fields).success;
  const save = useChange(workspaceId, async () => {
    if (setup.kind === "server") {
      if (agentId === undefined) {
        return null;
      }
      return addServer(workspaceId, id, { name, address, agentId, headers: fields });
    }
    const { server, account, owner } = setup;
    return connectAccount(workspaceId, server.id, {
      requestId: id,
      owner,
      returnTo: pathname + search,
      revision: account?.revision ?? null,
      label: name,
      method:
        prompt === "key"
          ? { kind: "key", key }
          : { kind: "discover", clientId: client.trim() || null },
    });
  });
  const [draft] = useState(formDraft);
  const place = useDialogPlace();
  const dirty = Boolean(key || client || address || headers.length || name !== original);
  useEffect(() => draft.set(dirty && save.data?.kind !== "authorize"), [dirty, draft, save.data]);
  const cancel = () => {
    if (save.isPending) {
      return;
    }
    if (!discard && dirty) {
      setDiscard(true);
    } else {
      close();
    }
  };
  const authorization = save.data?.kind === "authorize" ? save.data : null;
  return (
    <Dialog open disablePointerDismissal onOpenChange={cancel}>
      <DraftPlace value={place}>
        <LeaveGuard draft={draft} />
      </DraftPlace>
      <DialogContent className="max-h-svh overflow-y-auto" showCloseButton={!save.isPending}>
        <DialogHeader>
          <DialogTitle>{setup.kind === "server" ? "Add MCP server" : setup.title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {setup.kind === "server"
              ? "Enter the address your tool provider gave you."
              : setup.server.name + " · " + setup.server.address}
          </DialogDescription>
        </DialogHeader>
        {discard ? (
          <>
            <p>Discard what you entered?</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDiscard(false)}>
                Keep editing
              </Button>
              <Button variant="destructive" onClick={close}>
                Discard
              </Button>
            </DialogFooter>
          </>
        ) : authorization ? (
          <>
            <p className="text-sm wrap-anywhere">Sign in at {new URL(authorization.url).host}.</p>
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button
                nativeButton={false}
                render={<a href={authorization.url} referrerPolicy="no-referrer" />}
              >
                <ArrowUpRight data-icon="inline-start" />
                Continue to sign in
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="grid grid-cols-1 gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              // A skill can open this dialog from another form, including the message composer.
              event.stopPropagation();
              if (invalid || save.isPending) {
                return;
              }
              save.mutate(undefined, {
                onSuccess: (result) => {
                  if (result && result.kind !== "connected") {
                    if (result.kind !== "authorize") {
                      setPrompt(result.kind);
                    }
                    return;
                  }
                  toast.success(result ? "Account connected." : "Server added.");
                  close();
                },
              });
            }}
          >
            <fieldset
              className="grid min-w-0 grid-cols-1 gap-4 wrap-anywhere"
              disabled={save.isPending}
            >
              {setup.kind === "server" ? (
                <>
                  <AgentChoice what="server" value={agentId} onChange={setAgentId} />
                  {field("Server name", name, setName, { maxLength: 80 })}
                  {field("Server address", address, setAddress, {
                    type: "url",
                    maxLength: 2048,
                    placeholder: "https://mail.example/mcp",
                  })}
                  {headers.map((item, index) => {
                    const update = (patch: Partial<typeof item>) =>
                      setHeaders(headers.map((row) => (row === item ? { ...row, ...patch } : row)));
                    return (
                      <div key={item.id} className="flex items-end gap-2">
                        {field("Header name", item.name, (name) => update({ name }), {
                          placeholder: "X-API-Key",
                        })}
                        {field("Value", item.value, (value) => update({ value }), {
                          type: "password",
                        })}
                        <IconButton
                          type="button"
                          size="icon"
                          label={"Remove header " + (item.name || String(index + 1))}
                          onClick={() => setHeaders(headers.filter((row) => row !== item))}
                        >
                          <X />
                        </IconButton>
                      </div>
                    );
                  })}
                  {invalid && headers.every((row) => row.name && row.value) ? (
                    <ErrorText>
                      Check for duplicate or reserved header names and invalid values.
                    </ErrorText>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={headers.length >= 8}
                    onClick={() =>
                      setHeaders([...headers, { id: crypto.randomUUID(), name: "", value: "" }])
                    }
                  >
                    <Plus data-icon="inline-start" />
                    Add header
                  </Button>
                </>
              ) : (
                <>
                  {field("Account name", name, setName, {
                    maxLength: 80,
                    hint: "Choose a name you recognize. The provider does not verify it.",
                  })}
                  {prompt === "key"
                    ? field("Key", key, setKey, { type: "password" })
                    : prompt === "client"
                      ? field("Client ID", client, setClient, {
                          hint:
                            "Register the callback address " +
                            window.location.origin +
                            "/api/tool-oauth/callback with your provider.",
                        })
                      : null}
                </>
              )}
            </fieldset>
            {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
            <DialogFooter>
              <Button type="button" disabled={save.isPending} variant="outline" onClick={cancel}>
                Cancel
              </Button>
              <PendingButton
                type="submit"
                icon={setup.kind === "server" ? Plus : Plug}
                pending={save.isPending}
                disabled={invalid || agentId === undefined}
              >
                {setup.kind === "server" ? "Add server" : prompt === "key" ? "Connect" : "Continue"}
              </PendingButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
