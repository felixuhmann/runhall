import { endpoints } from "@company/shared";
import type { Device, DeviceHarness } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Copy, Laptop, SquarePen, Unplug } from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { LinkButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { agentsQuery } from "@/features/agents/api/queries";
import { onlyMePath } from "@/features/agents/model/agents";
import { devicesQuery } from "@/features/devices/api/queries";
import { harnessText, platformName } from "@/features/devices/model/wording";
import { ManageUsage } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";

/** The computers that this person connected to this workspace. */
export function Devices() {
  const { workspace } = useShell();
  const query = useQuery(devicesQuery(workspace.id));
  return (
    <Screen title="Your devices">
      <p className="text-sm text-muted-foreground">
        Your own computers, connected to {workspace.name}. Only you can see them.
      </p>
      <Loaded query={query}>
        {({ devices, command, chatGptCommand }) => (
          <>
            {devices.length > 0 ? (
              <ItemGroup aria-label="Devices">
                {devices.map((device) => (
                  <DeviceItem key={device.id} device={device} chatGptCommand={chatGptCommand} />
                ))}
              </ItemGroup>
            ) : null}
            {devices.some(({ harnesses }) => harnesses.some(({ state }) => state === "ready")) ? (
              <NextStep />
            ) : null}
            <AddDevice command={command} />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

/** What someone does with a computer that is ready. */
function NextStep() {
  const { workspace } = useShell();
  const { data: agents } = useQuery(agentsQuery(workspace.id));
  const agent = agents?.find(({ canUse }) => canUse);
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-sm">
        Next, start an Only me thread. In its model picker, choose a model under the name of your
        computer. It uses your own plan or key.
      </p>
      {agent ? (
        <LinkButton icon={SquarePen} to={onlyMePath(workspace.id, agent.id)} size="sm">
          New Only me thread
        </LinkButton>
      ) : null}
    </div>
  );
}

function DeviceItem({
  device: { id, name, platform, threadsFolder, isOnline, seenAt, harnesses },
  chatGptCommand,
}: {
  device: Device;
  chatGptCommand: string;
}) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const disconnect = useChange(workspace.id, () =>
    call(endpoints.disconnectDevice, { workspaceId: workspace.id, deviceId: id }, null),
  );
  return (
    <Item variant="outline" role="listitem">
      <ItemMedia variant="icon">
        <Laptop aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">
          {name}
          {isOnline ? <Badge>Online</Badge> : <Badge variant="secondary">Offline</Badge>}
        </ItemTitle>
        <ItemDescription>
          {platformName[platform]}
          {isOnline
            ? null
            : seenAt
              ? `, offline since ${formatInstant(seenAt)}`
              : ", has not connected yet"}
        </ItemDescription>
        {harnesses.map((it) => (
          <Fragment key={it.harness}>
            <p className="text-sm wrap-anywhere text-muted-foreground">{harnessText(it)}</p>
            {it.harness === "codex" ? (
              <ChatGptSignIn state={it.state} command={`${chatGptCommand} ${id}`} />
            ) : null}
          </Fragment>
        ))}
      </ItemContent>
      <ItemActions>
        <Button
          variant="destructive"
          size="sm"
          aria-label={`Disconnect ${name}`}
          onClick={() => {
            setIsAsking(true);
          }}
        >
          <Unplug aria-hidden data-icon="inline-start" />
          Disconnect
        </Button>
      </ItemActions>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Unplug}
        title={`Disconnect ${name}?`}
        body={`Work under way on this computer pauses. The runner stops and removes itself from it. If it is off now, that happens when it is on again. The files of your threads stay there, in ${threadsFolder}. Run the command to connect it again.`}
        action="Disconnect"
        mutation={disconnect}
        onDone={() => toast.success(`${name} is disconnected.`)}
      />
    </Item>
  );
}

/** The same command signs in, changes the account and signs out. */
function ChatGptSignIn({ state, command }: { state: DeviceHarness["state"]; command: string }) {
  if (state !== "signed_out" && state !== "ready") {
    return null;
  }
  return (
    <>
      {state === "ready" ? (
        <p className="text-sm text-muted-foreground">
          To sign out or change the account, run this there:
        </p>
      ) : null}
      <code className="block text-sm wrap-anywhere select-all">{command}</code>
      <div className="flex flex-wrap gap-2">
        <CopyCommand command={command} />
        {state === "ready" ? <ManageUsage /> : null}
      </div>
    </>
  );
}

function CopyCommand({ command }: { command: string }) {
  async function copy() {
    try {
      // Without HTTPS a browser has no clipboard.
      await navigator.clipboard.writeText(command);
      toast.success("Command copied.");
    } catch {
      toast.error("Could not copy. Select the command and copy it.");
    }
  }
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        void copy();
      }}
    >
      <Copy aria-hidden data-icon="inline-start" />
      Copy
    </Button>
  );
}

function AddDevice({ command }: { command: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Add a device</CardTitle>
        <CardDescription>
          Run this in a terminal on the computer. It needs macOS or Linux and Node 22.13 or newer,
          and it starts by itself whenever you log in there.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <code className="block text-sm wrap-anywhere select-all">{command}</code>
      </CardContent>
      <CardFooter>
        <CopyCommand command={command} />
      </CardFooter>
    </Card>
  );
}
