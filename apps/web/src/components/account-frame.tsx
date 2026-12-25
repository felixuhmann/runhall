import type { Me } from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Avatar, Logo } from "@/components/brand";
import { ErrorText } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { callAuth } from "@/lib/api";
import { explain } from "@/lib/messages";
import { announceSignOut } from "@/lib/queries";

/** Ends the session. Leaves for the sign-in screen, or with `stay` keeps the current one. */
export function SignOut({ stay = false }: { stay?: boolean }) {
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => callAuth("sign-out", {}),
    onSuccess: () => {
      if (!stay) {
        void navigate("/sign-in");
      }
      announceSignOut();
    },
  });
  return (
    <>
      <Button
        variant={stay ? "primary" : "icon"}
        aria-label="Sign out"
        title="Sign out"
        pending={signOut.isPending}
        onClick={() => {
          signOut.mutate();
        }}
      >
        {stay ? "Sign out" : <LogOut aria-hidden className="size-4" />}
      </Button>
      {signOut.error ? <ErrorText>{explain(signOut.error)}</ErrorText> : null}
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
