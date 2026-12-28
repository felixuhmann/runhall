import { endpoints } from "@company/shared";
import type { Device } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Copy, Laptop, Unplug } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { Loaded } from "@/components/feedback";
import { Screen } from "@/components/screen";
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
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { formatInstant, harnessText, platformName } from "@/lib/messages";
import { devicesQuery, useChange } from "@/lib/queries";

/** The computers that this person connected to this workspace. */
export function Devices() {
  const { workspace } = useShell();
  const query = useQuery(devicesQuery(workspace.id));
  return (
    <Screen title="Your devices" workspace={workspace.name}>
      <p className="text-sm text-muted-foreground">
        Your own computers, connected to {workspace.name}. Only you can see them.
      </p>
      <Loaded query={query}>
        {({ devices, command }) => (
          <>
            {devices.length > 0 ? (
              <ItemGroup aria-label="Devices">
                {devices.map((device) => (
                  <DeviceItem key={device.id} device={device} />
                ))}
              </ItemGroup>
            ) : null}
            <AddDevice command={command} />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function DeviceItem({
  device: { id, name, platform, isOnline, seenAt, harnesses },
}: {
  device: Device;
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
          <p key={it.harness} className="text-sm wrap-anywhere text-muted-foreground">
            {harnessText(it)}
          </p>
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
        body="The runner stops and removes itself from that computer. If it is off now, that happens when it is on again. Run the command to connect it again."
        action="Disconnect"
        mutation={disconnect}
        onDone={() => toast.success(`${name} is disconnected.`)}
      />
    </Item>
  );
}

function AddDevice({ command }: { command: string }) {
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
    <Card>
      <CardHeader>
        <CardTitle>Add a device</CardTitle>
        <CardDescription>
          Run this in a terminal on the computer. It needs macOS or Linux and Node 22 or newer, and
          it starts by itself whenever you log in there.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <code className="block text-sm select-all wrap-anywhere">{command}</code>
      </CardContent>
      <CardFooter>
        <Button
          variant="outline"
          onClick={() => {
            void copy();
          }}
        >
          <Copy aria-hidden data-icon="inline-start" />
          Copy
        </Button>
      </CardFooter>
    </Card>
  );
}
