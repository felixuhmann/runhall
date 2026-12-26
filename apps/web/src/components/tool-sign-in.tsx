import { endpoints } from "@company/shared";
import type { ToolAccount, ToolOwner, ToolServer } from "@company/shared";
import { ArrowUpRight, Plug, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LeaveGuard } from "@/components/leave-guard";
import { formDraft } from "@/lib/leaving";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export type Setup =
  | { kind: "server" }
  | {
      kind: "account";
      server: ToolServer;
      owner: ToolOwner;
      account: ToolAccount | undefined;
      title: string;
    };

export function ToolSignIn({ setup, close }: { setup: Setup; close: () => void }) {
  const { workspace } = useShell();
  const workspaceId = workspace.id;
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(setup.kind === "account" ? (setup.account?.label ?? "") : "");
  const [address, setAddress] = useState("");
  const [method, setMethod] = useState("oauth");
  const [key, setKey] = useState("");
  const [client, setClient] = useState("");
  const [discard, setDiscard] = useState(false);
  const save = useChange(workspaceId, async () => {
    if (setup.kind === "server") {
      return call(endpoints.addServer, { workspaceId, serverId: id }, { name, address });
    }
    const { server, account, owner } = setup;
    return call(
      endpoints.connectAccount,
      { workspaceId, serverId: server.id },
      {
        requestId: id,
        owner,
        serverRevision: server.revision,
        revision: account?.revision ?? null,
        label: name,
        method:
          method === "oauth"
            ? { kind: "oauth", clientId: client.trim() || null }
            : method === "key"
              ? { kind: "key", key }
              : { kind: "none" },
      },
    );
  });
  const [draft] = useState(formDraft);
  const dirty = Boolean(
    key ||
    client ||
    address ||
    name !== (setup.kind === "account" ? (setup.account?.label ?? "") : ""),
  );
  useEffect(() => draft.set(dirty && !save.data), [dirty, draft, save.data]);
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
      <LeaveGuard draft={draft} />
      <DialogContent className="max-h-svh overflow-y-auto" showCloseButton={!save.isPending}>
        <DialogHeader>
          <DialogTitle>{setup.kind === "server" ? "Add server" : setup.title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {setup.kind === "server"
              ? "Use the public HTTPS address of an MCP server that accepts Streamable HTTP."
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
            <p className="text-sm wrap-anywhere">
              Sign in at {new URL(authorization.url).host}.
              {authorization.scopes.length
                ? " Requested access: " + authorization.scopes.join(", ")
                : ""}
            </p>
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
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate(undefined, {
                onSuccess: (result) => {
                  if (result?.kind === "authorize") {
                    return;
                  }
                  toast.success(result ? "Account connected." : "Server added.");
                  close();
                },
              });
            }}
          >
            <fieldset className="grid min-w-0 gap-4" disabled={save.isPending}>
              <FormField
                label={setup.kind === "server" ? "Server name" : "Account label"}
                hint={
                  setup.kind === "account"
                    ? "Choose a label you recognize. The server does not verify it."
                    : undefined
                }
              >
                {(control) => (
                  <Input
                    {...control}
                    required
                    maxLength={80}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                )}
              </FormField>
              {setup.kind === "server" ? (
                <FormField label="Server address">
                  {(control) => (
                    <Input
                      {...control}
                      type="url"
                      required
                      placeholder="https://mail.example/mcp"
                      value={address}
                      onChange={(event) => setAddress(event.target.value)}
                    />
                  )}
                </FormField>
              ) : (
                <>
                  <FormField label="Sign-in method">
                    {(control) => (
                      <Select
                        value={method}
                        items={{ oauth: "OAuth", key: "API key", none: "No sign-in required" }}
                        onValueChange={(value) => {
                          if (value) {
                            setMethod(value);
                          }
                        }}
                        disabled={save.isPending}
                      >
                        <SelectTrigger {...control}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="oauth">OAuth</SelectItem>
                          <SelectItem value="key">API key</SelectItem>
                          <SelectItem value="none">No sign-in required</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                  {method === "key" ? (
                    <FormField label="API key">
                      {(control) => (
                        <Input
                          {...control}
                          type="password"
                          autoComplete="new-password"
                          required
                          value={key}
                          onChange={(event) => setKey(event.target.value)}
                        />
                      )}
                    </FormField>
                  ) : null}
                  {method === "oauth" ? (
                    <FormField
                      label="Client ID (optional)"
                      hint={
                        "For a registered client, use this callback address: " +
                        window.location.origin +
                        "/api/tool-oauth/callback"
                      }
                    >
                      {(control) => (
                        <Input
                          {...control}
                          value={client}
                          onChange={(event) => setClient(event.target.value)}
                        />
                      )}
                    </FormField>
                  ) : null}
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
              >
                {setup.kind === "server"
                  ? "Add server"
                  : method === "oauth"
                    ? "Sign in"
                    : "Connect"}
              </PendingButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
