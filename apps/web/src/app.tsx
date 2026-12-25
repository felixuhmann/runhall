import type { Me } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useSearchParams } from "react-router";
import { AccountFrame } from "@/components/account-frame";
import { Loaded, Unavailable } from "@/components/feedback";
import { accountPath, safeNext } from "@/lib/next";
import { dropWorkspaces, followOtherWindows, meQuery } from "@/lib/queries";
import { InboxScreen, Welcome } from "@/routes/inbox";
import { InstallationSettings } from "@/routes/installation";
import { Join } from "@/routes/join";
import { Models } from "@/routes/models";
import { Members } from "@/routes/members";
import { Home, PageScreen } from "@/routes/page";
import { EditPage, NewPage } from "@/routes/page-editor";
import { History, OldRevision } from "@/routes/page-history";
import { ForgotPassword, ResetPassword } from "@/routes/reset-password";
import { GeneralSettings } from "@/routes/settings";
import { TeamOnly, UnknownScreen, WorkspaceRoute } from "@/routes/shell";
import { SignIn, SignUp } from "@/routes/sign-in";
import { Trash } from "@/routes/trash";
import { VerifyEmail } from "@/routes/verify-email";
import { NewWorkspace, Start, Workspaces } from "@/routes/workspaces";

const Ask = lazy(async () => ({ default: (await import("@/routes/ask")).Ask }));
const ConversationScreen = lazy(async () => ({
  default: (await import("@/routes/ask")).ConversationScreen,
}));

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
            <Route path="*" element={<Unavailable />} />
          </>
        ) : (
          <Route path="*" element={<SignInFirst />} />
        )}
      </Route>
      {me ? (
        <Route path="/w/:workspaceId" element={<WorkspaceRoute me={me} />}>
          <Route index element={<Navigate to="inbox" replace />} />
          <Route path="welcome" element={<Welcome />} />
          <Route path="inbox" element={<InboxScreen />} />
          <Route path="settings">
            <Route index element={<GeneralSettings />} />
            <Route element={<TeamOnly />}>
              <Route path="members" element={<Members />} />
            </Route>
            <Route path="models" element={<Models />} />
            <Route path="installation" element={<InstallationSettings />} />
          </Route>
          <Route path="brain">
            <Route index element={<Home />} />
            <Route path="ask" element={<Ask />} />
            <Route path="ask/:conversationId" element={<ConversationScreen />} />
            <Route path="new" element={<NewPage />} />
            <Route path="trash" element={<Trash />} />
            <Route path=":pageId" element={<PageScreen />} />
            <Route path=":pageId/edit" element={<EditPage />} />
            <Route path=":pageId/history" element={<History />} />
            <Route path=":pageId/history/:revision" element={<OldRevision />} />
          </Route>
          <Route path="*" element={<UnknownScreen />} />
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
