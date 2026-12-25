import type { Me } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Avatar, Logo } from "@/components/brand";
import { ErrorText } from "@/components/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import { callAuth } from "@/lib/api";
import { askToLeave, stopAsking } from "@/lib/leaving";
import { explain } from "@/lib/messages";
import { signedOutHere } from "@/lib/queries";

/** Ends the session and loads the next page anew. With `next` it is a full button, not an icon. */
export function SignOut({ next }: { next?: string }) {
  const client = useQueryClient();
  const signOut = useMutation({
    mutationFn: () => callAuth("sign-out", {}),
    onSuccess: async () => {
      stopAsking();
      await signedOutHere(client);
      window.location.replace(next ?? "/sign-in");
    },
  });
  return (
    <>
      <Button
        variant={next ? "primary" : "icon"}
        aria-label="Sign out"
        title="Sign out"
        pending={signOut.isPending}
        onClick={() => {
          askToLeave(() => {
            signOut.mutate();
          });
        }}
      >
        {next ? "Sign out" : <LogOut aria-hidden className="size-4" />}
      </Button>
      {signOut.error ? <ErrorText>{explain(signOut.error)}</ErrorText> : null}
    </>
  );
}

/**
 * For a link that may concern another account than the one signed in here. `next` is where to go
 * after signing out.
 */
export function StillSignedIn({ me, next }: { me: Me; next: string }) {
  return (
    <>
      <p className="mt-3 mb-8 text-muted wrap-anywhere">
        You are signed in as {me.user.email}. To use another account, sign out first.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link to="/" className={buttonVariants({ variant: "outline" })}>
          Continue as {me.user.name}
        </Link>
        <SignOut next={next} />
      </div>
    </>
  );
}

/** The frame around every screen that is not inside a workspace. */
export function AccountFrame({ me, children }: { me: Me | null; children: ReactNode }) {
  return (
    <>
      <header className="flex min-h-18 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border px-4 py-3 md:min-h-24 md:px-11">
        <Link to="/" className="rounded-sm">
          <Logo />
        </Link>
        {me ? (
          <div className="flex flex-wrap items-center gap-3 text-nav">
            <Avatar name={me.user.name} self />
            <span className="wrap-anywhere">{me.user.name}</span>
            <SignOut />
          </div>
        ) : null}
      </header>
      <main className="mx-auto w-full max-w-form px-4 py-10 md:py-16">{children}</main>
    </>
  );
}
