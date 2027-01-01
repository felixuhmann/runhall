import type { McpServer, ToolAccount, ToolOwner } from "@company/shared";
import { Plug, RefreshCw, Trash2, Unplug, Users } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { useChangeAccount, useRemoveServer } from "@/features/connections/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatInstant } from "@/lib/format/time";
import type { Setup } from "./tool-sign-in.tsx";

export function RemoveServer({ server }: { server: McpServer }) {
  const { workspace } = useShell();
  const [open, setOpen] = useState(false);
  const remove = useRemoveServer(workspace.id, server.id);
  return (
    <>
      <IconButton size="icon" label={"Remove " + server.name} onClick={() => setOpen(true)}>
        <Trash2 />
      </IconButton>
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
  const refresh = useChangeAccount(workspace.id, server.id, {
    revision: account?.revision ?? "",
    owner,
    action: { kind: "refresh" },
  });
  const [asked, setAsked] = useState<Asked>();
  const ready = account?.status === "ready";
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
              onClick={() => setAsked({ kind: "revoke", account })}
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
            onClick={() => setAsked({ kind: "inherit", account, fallback: server.fallback })}
          >
            <Users data-icon="inline-start" />
            Use workspace default
          </Button>
        ) : null}
      </div>
      {refresh.error ? <ErrorText>{explain(refresh.error)}</ErrorText> : null}
      {asked ? (
        <GiveUpAccount
          serverId={server.id}
          owner={owner}
          asked={asked}
          close={() => {
            setAsked(undefined);
          }}
        />
      ) : null}
    </div>
  );
}

/** The account as it was when someone asked, so that they give up what they saw. */
type Asked =
  | { kind: "revoke"; account: ToolAccount }
  | { kind: "inherit"; account: ToolAccount; fallback: McpServer["fallback"] };

const questionOf = (asked: Asked) =>
  asked.kind === "inherit"
    ? {
        title: "Use workspace default?",
        body: `Remove ${asked.account.label}. ${describeFallback(asked.fallback)}`,
        icon: Users,
        action: "Use workspace default",
      }
    : {
        title: "Revoke access?",
        body: `Runhall will forget the credentials for ${asked.account.label}. Sign in again to restore access.`,
        icon: Unplug,
        action: "Revoke",
      };

function describeFallback(fallback: McpServer["fallback"]) {
  if (!fallback) {
    return "No workspace account is connected yet.";
  }
  return fallback.status === "ready"
    ? `The agent will use ${fallback.label}.`
    : "The workspace account needs to be reconnected.";
}

function GiveUpAccount({
  serverId,
  owner,
  asked,
  close,
}: {
  serverId: string;
  owner: ToolOwner;
  asked: Asked;
  close: () => void;
}) {
  const { workspace } = useShell();
  const change = useChangeAccount(workspace.id, serverId, {
    revision: asked.account.revision,
    owner,
    action:
      asked.kind === "inherit"
        ? { kind: "inherit", workspaceRevision: asked.fallback?.revision ?? null }
        : { kind: "revoke" },
  });
  return (
    <Confirm
      {...questionOf(asked)}
      isOpen
      onOpenChange={(open) => {
        if (!open && !change.isPending) {
          close();
        }
      }}
      mutation={change}
      onDone={close}
    />
  );
}
