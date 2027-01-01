import type { McpServer, ToolAccount, ToolOwner } from "@company/shared";
import { ArrowUpRight, Plug } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { useConnectAccount } from "@/features/connections/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { SetupDialog } from "./setup-dialog.tsx";

export function ConnectAccount({
  server,
  owner,
  account,
  title,
  close,
}: {
  server: McpServer;
  owner: ToolOwner;
  account: ToolAccount | undefined;
  title: string;
  close: () => void;
}) {
  const { workspace } = useShell();
  const { pathname, search } = useLocation();
  const [requestId] = useState(() => crypto.randomUUID());
  const given = account?.label ?? "";
  const [label, setLabel] = useState(given);
  /** What the server asked for in answer to the first try. */
  const [asked, setAsked] = useState<"key" | "client">();
  const [key, setKey] = useState("");
  const [client, setClient] = useState("");
  const connect = useConnectAccount(workspace.id, server.id);
  return (
    <SetupDialog
      title={title}
      description={server.name + " · " + server.address}
      isUnsaved={key !== "" || client !== "" || label !== given}
      isReady
      save={connect}
      submit={{ icon: Plug, label: asked === "key" ? "Connect" : "Continue" }}
      onSubmit={() => {
        connect.mutate(
          () => ({
            requestId,
            owner,
            returnTo: pathname + search,
            revision: account?.revision ?? null,
            label,
            method:
              asked === "key"
                ? { kind: "key", key }
                : { kind: "discover", clientId: client.trim() || null },
          }),
          {
            onSuccess: ({ kind }) => {
              if (kind === "connected") {
                toast.success("Account connected.");
                close();
              } else if (kind !== "authorize") {
                setAsked(kind);
              }
            },
          },
        );
      }}
      close={close}
      next={
        connect.data?.kind === "authorize" ? (
          <SignInElsewhere url={connect.data.url} close={close} />
        ) : null
      }
    >
      <TextField
        label="Account name"
        hint="Choose a name you recognize. The provider does not verify it."
        required
        maxLength={80}
        value={label}
        onText={setLabel}
      />
      {asked === "key" ? (
        <TextField
          label="Key"
          type="password"
          autoComplete="new-password"
          required
          value={key}
          onText={setKey}
        />
      ) : null}
      {asked === "client" ? (
        <TextField
          label="Client ID"
          hint={`Register the callback address ${window.location.origin}/api/tool-oauth/callback with your provider.`}
          required
          value={client}
          onText={setClient}
        />
      ) : null}
    </SetupDialog>
  );
}

const SignInElsewhere = ({ url, close }: { url: string; close: () => void }) => (
  <>
    <p className="text-sm wrap-anywhere">Sign in at {new URL(url).host}.</p>
    <DialogFooter>
      <Button variant="outline" onClick={close}>
        Cancel
      </Button>
      <Button nativeButton={false} render={<a href={url} referrerPolicy="no-referrer" />}>
        <ArrowUpRight data-icon="inline-start" />
        Continue to sign in
      </Button>
    </DialogFooter>
  </>
);
