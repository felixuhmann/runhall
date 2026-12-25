import type { Me } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useSearchParams } from "react-router";
import { AccountFrame } from "@/components/account-frame";
import { Loaded, Unavailable } from "@/components/feedback";
import { accountPath, safeNext } from "@/lib/next";
import { dropWorkspaces, followOtherWindows, meQuery } from "@/lib/queries";
import { Ask, ConversationScreen } from "@/routes/ask";
import { Brain, Home } from "@/routes/brain";
import { InboxScreen, Welcome } from "@/routes/inbox";
import { InstallationSettings } from "@/routes/installation";
import { Invite } from "@/routes/invite";
import { Join } from "@/routes/join";
import { Models } from "@/routes/models";
import { PageScreen } from "@/routes/page";
import { AccessScreen } from "@/routes/page-access";
import { EditPage, NewPage } from "@/routes/page-editor";
import { History, OldRevision } from "@/routes/page-history";
import { ForgotPassword, ResetPassword } from "@/routes/reset-password";
import { Search } from "@/routes/search";
import { Settings } from "@/routes/settings";
import { Screen, TeamOnly, UnknownScreen, WorkspaceRoute } from "@/routes/shell";
import { SignIn, SignUp } from "@/routes/sign-in";
import { Teammate } from "@/routes/teammate";
import { Teammates } from "@/routes/teammates";
import { Trash } from "@/routes/trash";
import { VerifyEmail } from "@/routes/verify-email";
import { NewWorkspace, Start, Workspaces } from "@/routes/workspaces";

export function App() {
  const client = useQueryClient();
  const query = useQuery(meQuery);
  useEffect(() => followOtherWindows(client), [client]);
  return (
    <Loaded query={query} frame={(state) => <AccountFrame me={null}>{state}</AccountFrame>}>
      {(me) => <Screens key={me?.user.id} me={me} />}
    </Loaded>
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
            <Route path="/workspaces" element={<Workspaces me={me} />} />
            <Route path="/workspaces/new" element={<NewWorkspace me={me} />} />
            <Route path="/installation" element={<InstallationSettings me={me} />} />
            <Route path="*" element={<Unavailable />} />
          </>
        ) : (
          <Route path="*" element={<SignInFirst />} />
        )}
      </Route>
      {me ? (
        <Route path="/w/:workspaceId" element={<WorkspaceRoute me={me} />}>
          <Route element={<Screen />}>
            <Route path="welcome" element={<Welcome />} />
            <Route path="inbox" element={<InboxScreen />} />
            <Route path="settings" element={<Settings />} />
            <Route path="settings/models" element={<Models />} />
            <Route path="teammates" element={<TeamOnly />}>
              <Route index element={<Teammates />} />
              <Route path="invite" element={<Invite />} />
              <Route path=":userId" element={<Teammate />} />
            </Route>
            <Route index element={<Navigate to="inbox" replace />} />
            <Route path="*" element={<UnknownScreen />} />
          </Route>
          <Route path="brain" element={<Brain />}>
            <Route index element={<Home />} />
            <Route path="ask" element={<Ask />} />
            <Route path="ask/:conversationId" element={<ConversationScreen />} />
            <Route path="new" element={<NewPage />} />
            <Route path="search" element={<Search />} />
            <Route path="trash" element={<Trash />} />
            <Route path=":pageId">
              <Route index element={<PageScreen />} />
              <Route path="edit" element={<EditPage />} />
              <Route path="access" element={<AccessScreen />} />
              <Route path="history" element={<History />} />
              <Route path="history/:revision" element={<OldRevision />} />
            </Route>
            <Route path="*" element={<UnknownScreen />} />
          </Route>
        </Route>
      ) : null}
    </Routes>
  );
}

/** Nothing of a workspace stays in memory here, so Back cannot show one the person has left. */
function OutsideWorkspaces({ me }: { me: Me | null }) {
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

function Continue() {
  const [search] = useSearchParams();
  return <Navigate to={safeNext(search.get("next"))} replace />;
}

function SignInFirst() {
  const { pathname, search } = useLocation();
  return <Navigate to={accountPath("/sign-in", pathname + search)} replace />;
}
