import type { Me } from "@company/shared";
import type { QueryClient } from "@tanstack/react-query";
import { meKey } from "@/lib/api/keys";
import { signIn } from "./auth.ts";

/** Forgets every workspace, or every workspace except `keep`. */
export function dropWorkspaces(client: QueryClient, keep?: string) {
  client.removeQueries({
    predicate: ({ queryKey: [scope, id] }) => scope === "w" && id !== keep,
  });
}

export async function forgetAccount(client: QueryClient) {
  await client.cancelQueries();
  dropWorkspaces(client);
  client.getMutationCache().clear();
  client.setQueryData(meKey, null);
}

// One channel both sends and listens, because a channel does not hear itself.
const session = new BroadcastChannel("runhall-session");

/** Signs in and tells this browser's other windows, which share the session. */
export async function signInHere(input: { email: string; password: string }) {
  session.postMessage(await signIn(input));
}

/** Clears this window, then tells the others that nobody is signed in. */
export async function signedOutHere(client: QueryClient) {
  await forgetAccount(client);
  session.postMessage(null);
}

/** Switches this window to the account another window just signed in to, or signs it out. */
export function followOtherWindows(client: QueryClient): () => void {
  const follow = ({ data }: MessageEvent<unknown>) => {
    if (data === null) {
      void forgetAccount(client);
    } else if (data !== client.getQueryData<Me | null>(meKey)?.user.id) {
      void forgetAccount(client).then(() => client.resetQueries({ queryKey: meKey }));
    }
  };
  session.addEventListener("message", follow);
  return () => {
    session.removeEventListener("message", follow);
  };
}
