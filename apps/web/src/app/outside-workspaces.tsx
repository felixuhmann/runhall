import type { Me } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { dropWorkspaces } from "@/features/account/api/session";
import { useAccountSearch } from "@/features/account/hooks/use-account-search";
import { accountPath } from "@/features/account/model/next";
import { AccountFrame } from "@/features/account/parts/account-frame";

/** Nothing of a workspace stays in memory here, so Back cannot show one the person has left. */
export function OutsideWorkspaces({ me }: { me: Me | null }) {
  const client = useQueryClient();
  useEffect(() => {
    dropWorkspaces(client);
  }, [client]);
  return (
    <AccountFrame me={me}>
      <Outlet />
    </AccountFrame>
  );
}

export function Continue() {
  const { next } = useAccountSearch();
  return <Navigate to={next} replace />;
}

export function SignInFirst() {
  const { pathname, search } = useLocation();
  return <Navigate to={accountPath("/sign-in", pathname + search)} replace />;
}
