import { endpoints } from "@company/shared";
import type { HarnessName, PlanLimits, PlanUsage } from "@company/shared";
import { RefreshCw } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { planNameOf, toolNameOf } from "@/features/chat/model/pauses";
import { limitLeft, limitsByPlan } from "@/features/usage/model/plan-usage";
import { ManageUsage } from "@/features/usage/parts/chat-gpt";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";
import { formatAgo } from "@/lib/format/time";

type Reading = PlanUsage["plans"][number];

/** What is left of each plan, one card for each, because several computers can share a plan. */
export function PlanLimitCards({
  workspaceId,
  plans,
  now,
}: Pick<PlanUsage, "plans"> & { workspaceId: string; now: number }) {
  return limitsByPlan(plans).map(({ harness, readings }) =>
    harness === "codex" ? (
      <ChatGptLimits key={harness} />
    ) : (
      <LimitsCard
        key={harness}
        workspaceId={workspaceId}
        harness={harness}
        readings={readings}
        now={now}
      />
    ),
  );
}

function ChatGptLimits() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{planNameOf("codex")}</h2>
        </CardTitle>
        <CardDescription>ChatGPT does not tell apps the limits of your plan.</CardDescription>
      </CardHeader>
      <CardContent>
        <ManageUsage />
      </CardContent>
    </Card>
  );
}

function LimitsCard({
  workspaceId,
  harness,
  readings,
  now,
}: {
  workspaceId: string;
  harness: HarnessName;
  readings: Array<Reading>;
  now: number;
}) {
  const [picked, setPicked] = useState<string>();
  const shown = readings.find(({ device }) => device.id === picked) ?? readings[0];
  if (!shown) {
    return null;
  }
  const { plan, limits, device } = shown;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{planNameOf(harness)}</h2>
        </CardTitle>
        {plan ? <CardDescription>{plan} plan</CardDescription> : null}
        {readings.length > 1 ? (
          <CardAction>
            <ReadFrom readings={readings} value={device.id} onChange={setPicked} />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        {limits ? (
          <ul aria-label="What is left" className="grid gap-5">
            {limits.windows.map((window) => (
              <LimitRow key={window.label} window={window} now={now} />
            ))}
          </ul>
        ) : (
          <p>{toolNameOf(harness)} did not report limits.</p>
        )}
      </CardContent>
      <CardFooter>
        <div className="grid gap-2 text-muted-foreground">
          <p className="flex flex-wrap items-center gap-2 wrap-anywhere">
            {limits
              ? `Read on ${device.name}, ${formatAgo(limits.readAt, now)}`
              : `Asked on ${device.name}`}
            {device.isOnline ? (
              <Refresh key={device.id} workspaceId={workspaceId} device={device} />
            ) : (
              <Badge variant="secondary">Offline</Badge>
            )}
          </p>
          {limits ? (
            <p>
              This is all use of the plan, also outside Runhall. The line in a bar is where even
              spending would be.
            </p>
          ) : null}
        </div>
      </CardFooter>
    </Card>
  );
}

/** The computer reads again by itself only every 10 minutes. */
function Refresh({
  workspaceId,
  device: { id: deviceId, isReading },
}: Pick<Reading, "device"> & { workspaceId: string }) {
  const refresh = useChange(workspaceId, () =>
    call(endpoints.refreshDevice, { workspaceId, deviceId }, null),
  );
  const pending = refresh.isPending || isReading;
  return (
    <PendingButton
      icon={RefreshCw}
      variant="outline"
      size="sm"
      pending={pending}
      onClick={() => {
        refresh.mutate(undefined, { onError: (error) => toast.error(explain(error)) });
      }}
    >
      {pending ? "Reading" : "Refresh"}
    </PendingButton>
  );
}

function ReadFrom({
  readings,
  value,
  onChange,
}: {
  readings: Array<Reading>;
  value: string;
  onChange: (deviceId: string) => void;
}) {
  const id = useId();
  const items = readings.map(({ device }) => ({ value: device.id, label: device.name }));
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id}>Read from</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="max-w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function LimitRow({ window, now }: { window: PlanLimits["windows"][number]; now: number }) {
  const its = limitLeft(window, now);
  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap justify-between gap-x-4">
        <span className="font-medium">{window.label}</span>
        <span>{its ? `${its.left}% left` : "Has reset since"}</span>
      </div>
      {its ? (
        <>
          <div className="relative">
            <Progress
              value={its.left}
              aria-label={window.label}
              getAriaValueText={() => `${its.left}% left`}
            />
            {its.even === null ? null : (
              <span
                aria-hidden
                className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-foreground ring-2 ring-card"
                style={{ left: `${its.even}%` }}
              />
            )}
          </div>
          <span className="text-muted-foreground">{its.text}</span>
        </>
      ) : null}
    </li>
  );
}
