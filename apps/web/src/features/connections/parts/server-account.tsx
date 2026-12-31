import { endpoints } from "@company/shared";
import type { McpServer, ToolAccount, ToolOwner } from "@company/shared";
import { Plug, RefreshCw, Trash2, Unplug, Users } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";
import type { Setup } from "./tool-sign-in.tsx";

export function RemoveServer({ server }: { server: McpServer }) {
  const { workspace } = useShell();
  const [open, setOpen] = useState(false);
  const remove = useChange(workspace.id, () =>
    call(endpoints.removeServer, { workspaceId: workspace.id, serverId: server.id }, null),
  );
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={"Remove " + server.name}
        onClick={() => setOpen(true)}
      >
        <Trash2 />
      </Button>
      <Confirm
        title={"Remove " + server.name + "?"}
        body={
          (server.agent ? server.agent.name + " loses" : "Everyone loses") +
          " access to this server and all its saved accounts."
        }
        icon={Trash2}
        action="Remove server"
        isOpen={open}
        onOpenChange={setOpen}
        mutation={remove}
        onDone={() => toast.success("Server removed.")}
      />
    </>
  );
}

export function Account({
  server,
  owner,
  title,
  onConnect,
}: {
  server: McpServer;
  owner: ToolOwner;
  title: string;
  onConnect: (setup: Setup) => void;
}) {
  const { workspace } = useShell();
  const heading = useId();
  const account = server.accounts.find((item) => item.owner.kind === owner.kind);
  const inherited = server.fallback;
  const target = { workspaceId: workspace.id, serverId: server.id };
  const options = { revision: account?.revision ?? "", owner };
  const refresh = useChange(workspace.id, () =>
    call(endpoints.changeAccount, target, { ...options, action: { kind: "refresh" } }),
  );
  const [confirmation, setConfirmation] = useState<{
    account: ToolAccount;
    inherit: boolean;
    fallback: McpServer["fallback"];
  }>();
  const change = useChange(workspace.id, async () => {
    if (!confirmation) {
      return;
    }
    await call(endpoints.changeAccount, target, {
      ...options,
      revision: confirmation.account.revision,
      action: confirmation.inherit
        ? { kind: "inherit", workspaceRevision: confirmation.fallback?.revision ?? null }
        : { kind: "revoke" },
    });
  });
  const ready = account?.status === "ready";
  const inherit = confirmation?.inherit;
  return (
    <div className="grid min-w-0 gap-2">
      <h3 id={heading} className="font-medium wrap-anywhere">
        {title}
      </h3>
      {account ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {account.label} ·{" "}
          {ready
            ? account.tools.length + " tools · Checked " + formatInstant(account.checkedAt)
            : "Reconnect needed"}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={refresh.isPending}
          aria-describedby={heading}
          onClick={() => onConnect({ kind: "account", title, owner, server, account })}
        >
          <Plug data-icon="inline-start" />
          {account ? "Reconnect" : "Connect"}
        </Button>
        {ready ? (
          <>
            <PendingButton
              variant="outline"
              size="sm"
              pending={refresh.isPending}
              icon={RefreshCw}
              onClick={() =>
                refresh.mutate(undefined, { onSuccess: () => toast.success("Tools refreshed.") })
              }
            >
              Refresh tools
            </PendingButton>
            <Button
              variant="ghost"
              size="sm"
              disabled={refresh.isPending}
              onClick={() => setConfirmation({ account, inherit: false, fallback: inherited })}
            >
              <Unplug data-icon="inline-start" />
              Revoke
            </Button>
          </>
        ) : null}
        {owner.kind === "agent" && account && !server.agent ? (
          <Button
            size="sm"
            variant="outline"
            disabled={refresh.isPending}
            onClick={() => setConfirmation({ account, inherit: true, fallback: inherited })}
          >
            <Users data-icon="inline-start" />
            Use workspace default
          </Button>
        ) : null}
      </div>
      {refresh.error ? <ErrorText>{explain(refresh.error)}</ErrorText> : null}
      {confirmation ? (
        <Confirm
          title={inherit ? "Use workspace default?" : "Revoke access?"}
          body={
            inherit
              ? "Remove " +
                confirmation.account.label +
                ". " +
                (confirmation.fallback
                  ? confirmation.fallback.status === "ready"
                    ? "The agent will use " + confirmation.fallback.label + "."
                    : "The workspace account needs to be reconnected."
                  : "No workspace account is connected yet.")
              : "Runhall will forget the credentials for " +
                confirmation.account.label +
                ". Sign in again to restore access."
          }
          icon={inherit ? Users : Unplug}
          isOpen
          onOpenChange={(open) => {
            if (!open && !change.isPending) {
              setConfirmation(undefined);
            }
          }}
          action={inherit ? "Use workspace default" : "Revoke"}
          mutation={change}
          onDone={() => setConfirmation(undefined)}
        />
      ) : null}
    </div>
  );
}
