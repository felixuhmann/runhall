import { endpoints } from "@company/shared";
import RFB from "@novnc/novnc";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { CornerDownLeft, Delete, RotateCcw } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { desktopQuery } from "@/features/computers/api/queries";
import { useIsSeen } from "@/hooks/use-is-seen";
import { useShell } from "@/hooks/use-shell";
import { fillPath } from "@/lib/api/call";

/** Discard the canvas as soon as the connection ends, including when somebody takes over. */
export default function Picture({
  conversationId,
  control,
  small = false,
  isCovering = false,
  leave,
  next,
}: {
  conversationId: string;
  control: boolean;
  small?: boolean;
  /** Whether it has the window to itself. It takes what the rest leaves, but never less than most of the window. */
  isCovering?: boolean;
  leave?: () => void;
  /** The button that `leave` goes to. */
  next?: string;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const queries = useQueryClient();
  const host = useRef<HTMLDivElement>(null);
  const [actual, setActual] = useState(false);
  const escape = useRef<number | undefined>(undefined);
  const remote = useRef<RFB | null>(null);
  // Sending the first Esc of the shortcut to Chromium can cancel a form submission.
  function sendEscape() {
    if (escape.current !== undefined) {
      window.clearTimeout(escape.current);
      escape.current = undefined;
      remote.current?.sendKey(0xff_1b, "Escape");
    }
  }
  const [state, setState] = useState<"connecting" | "live" | "ended">("connecting");
  const url = new URL(
    fillPath(endpoints.screen.path, { workspaceId, conversationId }),
    location.href,
  );
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const address = url.href;
  const ended = state === "ended";
  const fit = useEffectEvent(() => {
    const client = remote.current;
    if (client) {
      client.scaleViewport = !actual;
      client.clipViewport = actual;
      client.dragViewport = actual;
    }
  });
  const isSeen = useIsSeen();
  // Whoever has control can look for a code in another window meanwhile and keeps it.
  const isFollowed = control || isSeen;
  useEffect(() => {
    const element = host.current;
    if (!element || ended || !isFollowed) {
      return;
    }
    const client = new RFB(element, address);
    remote.current = client;
    client.viewOnly = !control;
    client.scaleViewport = true;
    client.focusOnClick = control;
    const onConnect = () => {
      setState("live");
      fit();
    };
    const onDisconnect = () => {
      remote.current = null;
      setState("ended");
      void queries.invalidateQueries({
        queryKey: desktopQuery(workspaceId, conversationId).queryKey,
      });
    };
    client.addEventListener("connect", onConnect);
    client.addEventListener("disconnect", onDisconnect);
    return () => {
      window.clearTimeout(escape.current);
      escape.current = undefined;
      client.removeEventListener("connect", onConnect);
      client.removeEventListener("disconnect", onDisconnect);
      remote.current?.disconnect();
      remote.current = null;
    };
  }, [address, control, ended, isFollowed, queries, workspaceId, conversationId]);
  // Also when a recording begins or is cancelled, because the button for it is gone then.
  useEffect(() => {
    if (control && state === "live") {
      remote.current?.focus({ preventScroll: true });
      // In a low window it is below the notes.
      host.current?.scrollIntoView({ block: "nearest" });
    }
  }, [control, state, next]);
  useEffect(() => {
    fit();
  }, [actual]);
  if (ended) {
    return small ? null : (
      <div>
        <Button variant="outline" onClick={() => setState("connecting")}>
          <RotateCcw aria-hidden data-icon="inline-start" />
          Reconnect
        </Button>
      </div>
    );
  }
  return (
    <div className={cn("group/picture flex flex-col gap-3", isCovering && "min-h-0")}>
      <div
        className="relative aspect-8/5 w-full overflow-hidden"
        style={
          isCovering
            ? { minHeight: "min(62.5vw - 1.25rem, max(60dvh, 20rem))" }
            : { maxHeight: "calc(100dvh - 14rem)" }
        }
      >
        {state === "connecting" ? (
          <div className="absolute inset-0 grid place-items-center">
            <Spinner aria-label="Connecting" />
          </div>
        ) : null}
        <div
          ref={host}
          className="absolute inset-0"
          role="group"
          aria-label="Live desktop"
          inert={!control && !actual}
          onBlur={sendEscape}
          onPointerDownCapture={sendEscape}
          onKeyDownCapture={(event) => {
            if (!control) {
              return;
            }
            if (event.key !== "Escape") {
              sendEscape();
              return;
            }
            event.stopPropagation();
            event.preventDefault();
            if (event.repeat) {
              return;
            }
            if (escape.current === undefined) {
              escape.current = window.setTimeout(sendEscape, 500);
              return;
            }
            window.clearTimeout(escape.current);
            escape.current = undefined;
            remote.current?.blur();
            leave?.();
          }}
        />
      </div>
      {!small && state === "live" ? (
        // In a low window it stays in sight below the picture.
        <div className="sticky -bottom-3 -mb-3 flex flex-wrap items-center gap-2 bg-background pb-3">
          <ToggleGroup
            variant="outline"
            size="sm"
            aria-label="Picture size"
            value={[actual ? "actual" : "fit"]}
            onValueChange={([next]) => {
              if (next) {
                setActual(next === "actual");
              }
            }}
          >
            <ToggleGroupItem value="fit">Fit</ToggleGroupItem>
            <ToggleGroupItem value="actual">Actual size</ToggleGroupItem>
          </ToggleGroup>
          {actual ? <p className="text-xs text-muted-foreground">Drag to move around.</p> : null}
          {control ? (
            <p className="text-xs text-muted-foreground">Only you can see this screen.</p>
          ) : null}
          {control ? (
            <p className="hidden text-xs text-muted-foreground group-has-[canvas:focus]/picture:block">
              Press Esc twice to reach {next}.
            </p>
          ) : null}
        </div>
      ) : null}
      {control && state === "live" ? (
        <div className="hidden items-center gap-2 pointer-coarse:flex">
          <Input
            type="password"
            autoComplete="off"
            placeholder="Type on the computer"
            aria-label="Type on the computer"
            onChange={(event) => {
              for (const letter of event.target.value) {
                const code = letter.codePointAt(0);
                if (code) {
                  remote.current?.sendKey(code < 256 ? code : 0x1_00_00_00 + code, null);
                }
              }
              event.target.value = "";
            }}
          />
          <Button
            size="icon"
            variant="outline"
            aria-label="Backspace"
            onClick={() => remote.current?.sendKey(0xff_08, "Backspace")}
          >
            <Delete />
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label="Enter"
            onClick={() => remote.current?.sendKey(0xff_0d, "Enter")}
          >
            <CornerDownLeft />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
