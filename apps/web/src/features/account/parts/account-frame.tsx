import type { Me } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ChartColumn, ChevronsUpDown, Laptop, LogOut } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Heading } from "@/components/common/heading";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { callAuth } from "@/features/account/api/auth";
import { signedOutHere } from "@/features/account/api/session";
import { Logo, PersonAvatar } from "@/features/people/parts/names";
import { explain } from "@/lib/api/explain";
import { askToLeave, stopAsking } from "@/lib/leaving";

/** Ends the session and loads the next page anew. */
function useSignOut(next = "/sign-in") {
  const client = useQueryClient();
  const signOut = useMutation({
    mutationFn: () => callAuth("sign-out", {}),
    onSuccess: async () => {
      stopAsking();
      await signedOutHere(client);
      window.location.replace(next);
    },
    onError: (error) => toast.error(explain(error)),
  });
  return {
    isPending: signOut.isPending,
    start: () => {
      askToLeave(() => {
        signOut.mutate();
      });
    },
  };
}

/** `next` is where to go after signing out. */
export function SignOutButton({
  next,
  variant = "default",
}: {
  next: string;
  variant?: "default" | "outline";
}) {
  const signOut = useSignOut(next);
  return (
    <PendingButton
      icon={LogOut}
      variant={variant}
      pending={signOut.isPending}
      onClick={signOut.start}
    >
      Sign out
    </PendingButton>
  );
}

/** Who is signed in. `trigger` is the button to draw it on. */
export function AccountMenu({
  me,
  trigger,
  settingsPath,
  isCompact = false,
}: {
  me: Me;
  trigger: ReactElement;
  /** Usage and devices belong to a workspace, so there are none outside of one. */
  settingsPath?: string;
  /** Shows only the initials. */
  isCompact?: boolean;
}) {
  const signOut = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} {...(isCompact && { "aria-label": me.user.name })}>
        <PersonAvatar name={me.user.name} />
        {isCompact ? null : (
          <>
            <span className="min-w-0 flex-1 truncate text-left">{me.user.name}</span>
            <ChevronsUpDown aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={isCompact ? "right" : "bottom"} align="end" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{me.user.email}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {settingsPath ? (
            <>
              <DropdownMenuItem render={<Link to={settingsPath + "/usage"} />}>
                <ChartColumn />
                Your usage
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link to={settingsPath + "/devices"} />}>
                <Laptop />
                Your devices
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuItem onClick={signOut.start}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The frame around every screen that is not inside a workspace. */
export function AccountFrame({ me, children }: { me: Me | null; children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-muted">
      <header className="flex h-12 items-center justify-between gap-4 px-4">
        <Link to="/">
          <Logo />
        </Link>
        {me ? (
          <AccountMenu me={me} trigger={<Button variant="ghost" className="min-w-0 shrink" />} />
        ) : null}
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-4 pb-16">
        {children}
      </main>
    </div>
  );
}

/** One step outside the workspaces, such as signing in. `footer` leads somewhere else. */
export function AccountCard({
  title,
  description,
  footer,
  children,
}: {
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="min-w-0">
            <Heading title={title} />
          </CardTitle>
          {description ? (
            <CardDescription className="min-w-0 wrap-anywhere">{description}</CardDescription>
          ) : null}
        </CardHeader>
        {children ? (
          <CardContent>
            <div className="grid gap-4">{children}</div>
          </CardContent>
        ) : null}
      </Card>
      {footer ? (
        <p className="text-center text-sm text-muted-foreground [&_a]:underline [&_a]:underline-offset-4">
          {footer}
        </p>
      ) : null}
    </>
  );
}

/** For a link that may concern another account than the one signed in here. */
export function StillSignedIn({ title, me, next }: { title: string; me: Me; next: string }) {
  return (
    <AccountCard
      title={title}
      description={`You are signed in as ${me.user.email}. To use another account, sign out first.`}
    >
      <div className="flex flex-wrap gap-2">
        <SignOutButton next={next} />
        <LinkButton icon={ArrowRight} to="/" variant="outline">
          Continue as {me.user.name}
        </LinkButton>
      </div>
    </AccountCard>
  );
}
