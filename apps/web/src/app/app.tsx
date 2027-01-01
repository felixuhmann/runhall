import type { Me } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Outlet, Route, Routes } from "react-router";
import { Continue, OutsideWorkspaces, SignInFirst } from "@/app/outside-workspaces";
import { WorkspaceRoute } from "@/app/shell/shell";
import { Loaded, Unavailable } from "@/components/common/feedback";
import { LeaveBlocker } from "@/components/common/leave-guard";
import { localTimeZone } from "@/components/common/time-zone";
import { saveTimeZone } from "@/features/account/api/mutations";
import { meQuery } from "@/features/account/api/queries";
import { followOtherWindows } from "@/features/account/api/session";
import { AccountFrame } from "@/features/account/parts/account-frame";
import { ForgotPassword } from "@/features/account/screens/forgot-password";
import { Join } from "@/features/account/screens/join";
import { NewWorkspace } from "@/features/account/screens/new-workspace";
import { ResetPassword } from "@/features/account/screens/reset-password";
import { SignIn } from "@/features/account/screens/sign-in";
import { SignUp } from "@/features/account/screens/sign-up";
import { VerifyEmail } from "@/features/account/screens/verify-email";
import { Start, Workspaces } from "@/features/account/screens/workspaces";
import { ConnectDevice } from "@/features/devices/screens/connect-device";
import { workspaceRoutes } from "./workspace-routes.tsx";

export function App() {
  const client = useQueryClient();
  const query = useQuery(meQuery);
  useEffect(() => followOtherWindows(client), [client]);
  const userId = query.data?.user.id;
  useEffect(() => {
    if (userId) {
      // Agents only need it. If it fails, the next visit says it again.
      saveTimeZone(localTimeZone).catch(() => undefined);
    }
  }, [userId]);
  return (
    <>
      <LeaveBlocker />
      <Loaded query={query} frame={(state) => <AccountFrame me={null}>{state}</AccountFrame>}>
        {(me) => <Screens key={me?.user.id} me={me} />}
      </Loaded>
    </>
  );
}

function Screens({ me }: { me: Me | null }) {
  return (
    <Routes>
      <Route element={<OutsideWorkspaces me={me} />}>
        <Route path="/join/:workspaceId/:token" element={<Join me={me} />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword me={me} />} />
        <Route path="/verify-email" element={<VerifyEmail me={me} />} />
        <Route element={me ? <Continue /> : <Outlet />}>
          <Route path="/sign-in" element={<SignIn />} />
          <Route path="/sign-up" element={<SignUp />} />
        </Route>
        {me ? (
          <>
            <Route path="/" element={<Start me={me} />} />
            <Route path="/connect/:requestId" element={<ConnectDevice me={me} />} />
            <Route path="/workspaces" element={<Workspaces me={me} />} />
            <Route path="/workspaces/new" element={<NewWorkspace me={me} />} />
            <Route path="*" element={<Unavailable />} />
          </>
        ) : (
          <Route path="*" element={<SignInFirst />} />
        )}
      </Route>
      {me ? (
        <Route path="/w/:workspaceId" element={<WorkspaceRoute me={me} />}>
          {workspaceRoutes}
        </Route>
      ) : null}
    </Routes>
  );
}
