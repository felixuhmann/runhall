import { endpoints } from "@company/shared";
import type { Me } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, X } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { meQuery } from "@/features/account/api/queries";
import { AccountCard, SignOutButton } from "@/features/account/parts/account-frame";
import { deviceRequestQuery } from "@/features/devices/api/queries";
import { platformName } from "@/features/devices/model/wording";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** Where the runner sends its person. The link alone allows nothing, because anyone can send one. */
export function ConnectDevice({ me }: { me: Me }) {
  const { requestId = "" } = useParams();
  const query = useQuery(deviceRequestQuery(requestId));
  if (codeOf(query.error) === "not_found") {
    return (
      <AccountCard
        title="This request is over"
        description="It was used or refused, had too many wrong codes or is older than 10 minutes. Run the command again on your computer."
        footer={<Link to="/workspaces">Your workspaces</Link>}
      />
    );
  }
  return (
    <Loaded query={query}>
      {({ name, platform }) => (
        <AccountCard
          title="Connect a computer"
          description={`${name} (${platformName[platform]}) asks to become one of your devices.`}
        >
          <Decision me={me} requestId={requestId} name={name} />
        </AccountCard>
      )}
    </Loaded>
  );
}

function Decision({ me, requestId, name }: { me: Me; requestId: string; name: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [only, ...others] = me.workspaces;
  const [chosen, setChosen] = useState<string | null>(null);
  const workspaceId = others.length === 0 ? (only?.id ?? null) : chosen;
  const [code, setCode] = useState("");
  // Shows what is left after a refusal: another account, fewer workspaces or no request at all.
  const reload = () =>
    Promise.all([
      client.refetchQueries({ queryKey: meQuery.queryKey }),
      client.refetchQueries({ queryKey: deviceRequestQuery(requestId).queryKey }),
    ]);
  const allow = useMutation({
    mutationFn: (into: string) =>
      call(endpoints.allowDevice, { workspaceId: into }, { requestId, code, userId: me.user.id }),
    onSuccess: (_, into) => {
      toast.success(`${name} is one of your devices now.`);
      void navigate(`/w/${into}/settings/devices`, { replace: true });
    },
    onError: async () => {
      await reload();
      if (client.getQueryData(meQuery.queryKey)?.user.id !== me.user.id) {
        toast.error("Another account is signed in now. Check it before you go on.");
      }
    },
  });
  const refuse = useMutation({
    mutationFn: () => call(endpoints.refuseDevice, { requestId }, null),
    onSuccess: reload,
  });
  const isWrong = codeOf(allow.error) === "wrong_code";
  const error = isWrong ? refuse.error : (allow.error ?? refuse.error);
  return (
    <>
      <div className="grid gap-2">
        <p className="wrap-anywhere">You are signed in as {me.user.email}.</p>
        <div>
          <SignOutButton next={`/connect/${requestId}`} variant="outline" />
        </div>
      </div>
      {only ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (workspaceId && code.trim()) {
              allow.mutate(workspaceId);
            }
          }}
        >
          <FieldGroup>
            {others.length === 0 ? (
              <p className="wrap-anywhere">It connects to the workspace {only.name}.</p>
            ) : (
              <FormField label="Workspace">
                {(control) => (
                  <Select
                    items={me.workspaces.map(({ id, name: label }) => ({ value: id, label }))}
                    value={workspaceId}
                    onValueChange={setChosen}
                  >
                    <SelectTrigger {...control} className="w-full">
                      <SelectValue placeholder="Choose a workspace" />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      {me.workspaces.map((workspace) => (
                        <SelectItem key={workspace.id} value={workspace.id}>
                          <span className="wrap-anywhere whitespace-normal">{workspace.name}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
            )}
            <FormField
              label="Code"
              hint="Enter the code that this computer shows now. Never enter a code that someone sent you."
              error={isWrong ? explain(allow.error) : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  value={code}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="XXXX-XXXX"
                  onChange={({ target }) => {
                    setCode(target.value);
                  }}
                />
              )}
            </FormField>
            <div className="grid gap-2 text-sm text-muted-foreground">
              <p>When an agent works with your own plan on this computer:</p>
              <ul className="grid list-disc gap-1 pl-5">
                <li>What it reads goes to your own account at the provider.</li>
                <li>
                  The thread keeps what it reads and changes on this computer, on the server of this
                  Runhall.
                </li>
                <li>This Runhall can update the runner on your computer.</li>
              </ul>
            </div>
            {error ? <ErrorText>{explain(error)}</ErrorText> : null}
            <div className="flex flex-wrap gap-2">
              <PendingButton
                icon={Check}
                type="submit"
                pending={allow.isPending}
                disabled={!workspaceId || !code.trim()}
              >
                Allow
              </PendingButton>
              <PendingButton
                icon={X}
                type="button"
                variant="outline"
                pending={refuse.isPending}
                onClick={() => {
                  refuse.mutate();
                }}
              >
                Do not allow
              </PendingButton>
            </div>
          </FieldGroup>
        </form>
      ) : (
        <>
          <p>A device belongs to a workspace, and you have none yet. Join or create one first.</p>
          <LinkButton icon={Plus} to="/workspaces/new">
            Create workspace
          </LinkButton>
        </>
      )}
    </>
  );
}
