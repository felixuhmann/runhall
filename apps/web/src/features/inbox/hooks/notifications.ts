import type { InboxRequest, Workspace } from "@company/shared";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router";
import { requestPath, wants } from "@/features/inbox/model/inbox";

/** Whether this browser tells this person about new requests, or why it cannot. */
export type NotifyState = "on" | "off" | "blocked" | "unsupported";

const settingKey = (userId: string) => `runhall-notify-${userId}`;
const listeners = new Set<() => void>();
/** Some browsers on phones have the constructor and always throw. Known after the first try. */
let isRefused = false;

function stateFor(userId: string): NotifyState {
  if (!("Notification" in window) || isRefused) {
    return "unsupported";
  }
  if (Notification.permission === "denied") {
    return "blocked";
  }
  return Notification.permission === "granted" && localStorage.getItem(settingKey(userId))
    ? "on"
    : "off";
}

function follow(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  window.addEventListener("focus", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    window.removeEventListener("focus", listener);
  };
}

export const useNotifyState = (userId: string) =>
  useSyncExternalStore(follow, () => stateFor(userId));

const changed = () => {
  for (const listener of listeners) {
    listener();
  }
};

function notify(title: string, options: NotificationOptions, onClick?: () => void) {
  try {
    const shown = new Notification(title, options);
    shown.addEventListener("click", () => {
      window.focus();
      shown.close();
      onClick?.();
    });
  } catch {
    isRefused = true;
    changed();
  }
}

/** Only after a click, because browsers and people refuse a question that comes by itself. */
export async function turnOn(userId: string) {
  if ((await Notification.requestPermission()) === "granted") {
    localStorage.setItem(settingKey(userId), "on");
    notify("Notifications are on", { body: "Runhall tells you when an agent needs you." });
  }
  changed();
}

export function turnOff(userId: string) {
  localStorage.removeItem(settingKey(userId));
  changed();
}

const TOLD = "runhall-notified";
/** More than anyone gets while their windows are open. */
const TOLD_LENGTH = 200;
const told = () => new Set((localStorage.getItem(TOLD) ?? "").split(" "));
const tell = (id: string) => {
  localStorage.setItem(TOLD, [...told(), id].slice(-TOLD_LENGTH).join(" "));
};

/** How long the other windows have to say that someone looks at the request there. */
const ANSWER_MS = 300;

/**
 * Tells this person about each request once, however many windows are open, and not about one they
 * look at in any of them. What was open when the window loaded is not new.
 */
export function useNotifier(
  userId: string,
  workspace: Pick<Workspace, "id" | "name">,
  waiting: Array<InboxRequest> | undefined,
) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const known = useRef<Set<string>>(null);
  const channel = useRef<BroadcastChannel>(null);
  const seenElsewhere = useRef(new Set<string>());

  const looksAt = useEffectEvent(
    (paths: Array<string>) =>
      document.visibilityState === "visible" &&
      document.hasFocus() &&
      paths.some((path) => pathname.endsWith(path)),
  );
  useEffect(() => {
    const windows = new BroadcastChannel("runhall-looks");
    channel.current = windows;
    windows.addEventListener(
      "message",
      ({ data }: MessageEvent<{ id: string; paths?: Array<string> }>) => {
        if (!data.paths) {
          seenElsewhere.current.add(data.id);
        } else if (looksAt(data.paths)) {
          windows.postMessage({ id: data.id });
        }
      },
    );
    return () => {
      windows.close();
    };
  }, []);

  const announce = useEffectEvent(({ card }: InboxRequest) =>
    navigator.locks.request(TOLD, async () => {
      const paths = [
        requestPath(workspace.id, card.id),
        ...card.threads.flatMap(({ conversationId }) => [
          `/ask/${conversationId}`,
          `/threads/${conversationId}`,
        ]),
      ];
      if (stateFor(userId) !== "on" || told().has(card.id)) {
        return;
      }
      channel.current?.postMessage({ id: card.id, paths });
      await new Promise((resolve) => {
        setTimeout(resolve, ANSWER_MS);
      });
      tell(card.id);
      if (!looksAt(paths) && !seenElsewhere.current.has(card.id)) {
        notify(wants(card), { body: workspace.name, tag: card.id }, () => {
          void navigate(requestPath(workspace.id, card.id));
        });
      }
    }),
  );
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const before = known.current;
    known.current = new Set([...(before ?? []), ...waiting.map(({ card }) => card.id)]);
    for (const request of before ? waiting : []) {
      if (!before?.has(request.card.id) && stateFor(userId) === "on") {
        void announce(request);
      }
    }
  }, [waiting, userId]);
}
