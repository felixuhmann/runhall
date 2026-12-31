import { endpoints } from "@company/shared";
import type { Me } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { AccountFrame } from "@/components/account-frame";
import { Loaded, Unavailable } from "@/components/feedback";
import { LeaveBlocker } from "@/components/leave-guard";
import { localTimeZone } from "@/components/time-zone";
import { call } from "@/lib/api";
import { accountPath, useAccountSearch } from "@/lib/next";
import { dropWorkspaces, followOtherWindows, meQuery } from "@/lib/queries";
import { AgentNote } from "@/routes/agent-note";
import { AgentSettings } from "@/routes/agent-settings";
import { AgentsFrame, AllAgents } from "@/routes/agents";
import { ConnectDevice } from "@/routes/connect-device";
import { Devices } from "@/routes/devices";
import {
  InboxScreen,
  IssueNewsScreen,
  NewsScreen,
  RequestScreen,
  RoutineNewsScreen,
  SalesNewsScreen,
  Welcome,
} from "@/routes/inbox";
import { InstallationSettings } from "@/routes/installation";
import { IssueScreen } from "@/routes/issue";
import { IssuesScreen } from "@/routes/issues";
import { ObjectiveScreen, ProjectScreen } from "@/routes/project";
import { ObjectivesScreen, ProjectsScreen } from "@/routes/projects";
import { CompanyScreen, ContactScreen } from "@/routes/customer";
import { DealScreen } from "@/routes/deal";
import { DealsScreen } from "@/routes/deals";
import { FollowUpsScreen } from "@/routes/follow-ups";
import { RenewalsScreen } from "@/routes/renewals";
import { CompaniesScreen, ContactsScreen, SalesTrash } from "@/routes/sales";
import { SalesReportsScreen } from "@/routes/sales-reports";
import { ImportScreen, ImportedScreen } from "@/routes/sales-import";
import { SalesSettings } from "@/routes/sales-settings";
import { Join } from "@/routes/join";
import { McpServers } from "@/routes/mcp-servers";
import { Models } from "@/routes/models";
import { Members } from "@/routes/members";
import { Home, PageScreen } from "@/routes/page";
import { Plugins } from "@/routes/plugins";
import { DraftScreen } from "@/routes/draft";
import { History, OldRevision } from "@/routes/page-history";
import { ForgotPassword, ResetPassword } from "@/routes/reset-password";
import { Roles } from "@/routes/roles";
import { AddSkill } from "@/routes/add-skill";
import { SkillScreen } from "@/routes/skill";
import { Skills } from "@/routes/skills";
import { GeneralSettings } from "@/routes/settings";
import { UnknownScreen, WorkspaceRoute } from "@/routes/shell";
import { SignIn, SignUp } from "@/routes/sign-in";
import { Trash } from "@/routes/trash";
import { VerifyEmail } from "@/routes/verify-email";
import { NewWorkspace, Start, Workspaces } from "@/routes/workspaces";

const AgentScreen = lazy(async () => ({ default: (await import("@/routes/agent")).AgentScreen }));
const ThreadScreen = lazy(async () => ({
  default: (await import("@/routes/agent")).ThreadScreen,
}));
const Spending = lazy(async () => ({ default: (await import("@/routes/spending")).Spending }));
const YourUsage = lazy(async () => ({ default: (await import("@/routes/spending")).YourUsage }));

export function App() {
  const client = useQueryClient();
  const query = useQuery(meQuery);
  useEffect(() => followOtherWindows(client), [client]);
  const userId = query.data?.user.id;
  useEffect(() => {
    if (userId) {
      // Agents only need it. If it fails, the next visit says it again.
      call(endpoints.setTimeZone, {}, { timeZone: localTimeZone }).catch(() => undefined);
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
          <Route index element={<Navigate to="inbox" replace />} />
          <Route path="welcome" element={<Welcome />} />
          <Route path="inbox">
            <Route index element={<InboxScreen />} />
            <Route path="requests/:requestId" element={<RequestScreen />} />
            <Route path="news/:conversationId" element={<NewsScreen />} />
            <Route path="routines/:routineId" element={<RoutineNewsScreen />} />
            <Route path="issues/:number" element={<IssueNewsScreen />} />
            <Route path="companies/:id" element={<SalesNewsScreen kind="company" />} />
            <Route path="deals/:id" element={<SalesNewsScreen kind="deal" />} />
          </Route>
          <Route path="issues">
            <Route index element={<IssuesScreen />} />
            <Route path=":number" element={<IssueScreen />} />
          </Route>
          <Route path="projects">
            <Route index element={<ProjectsScreen />} />
            <Route path=":projectId" element={<ProjectScreen tab="overview" />} />
            <Route path=":projectId/issues" element={<ProjectScreen tab="issues" />} />
            <Route path=":projectId/updates" element={<ProjectScreen tab="updates" />} />
            <Route path="objectives" element={<ObjectivesScreen />} />
            <Route path="objectives/:objectiveId" element={<ObjectiveScreen tab="overview" />} />
            <Route
              path="objectives/:objectiveId/updates"
              element={<ObjectiveScreen tab="updates" />}
            />
          </Route>
          <Route path="sales">
            <Route index element={<Navigate to="deals" replace />} />
            <Route path="deals" element={<DealsScreen />} />
            <Route path="deals/import" element={<ImportScreen key="deal" kind="deal" />} />
            <Route path="deals/:dealId" element={<DealScreen />} />
            <Route path="follow-ups" element={<FollowUpsScreen />} />
            <Route path="renewals" element={<RenewalsScreen />} />
            <Route path="reports" element={<SalesReportsScreen />} />
            <Route path="companies" element={<CompaniesScreen />} />
            <Route
              path="companies/import"
              element={<ImportScreen key="company" kind="company" />}
            />
            <Route path="companies/:companyId" element={<CompanyScreen tab="overview" />} />
            <Route path="companies/:companyId/deals" element={<CompanyScreen tab="deals" />} />
            <Route
              path="companies/:companyId/projects"
              element={<CompanyScreen tab="projects" />}
            />
            <Route path="companies/:companyId/issues" element={<CompanyScreen tab="issues" />} />
            <Route
              path="companies/:companyId/contacts"
              element={<CompanyScreen tab="contacts" />}
            />
            <Route path="contacts" element={<ContactsScreen />} />
            <Route path="contacts/import" element={<ImportScreen key="contact" kind="contact" />} />
            <Route path="contacts/:contactId" element={<ContactScreen />} />
            <Route path="imports/:importId" element={<ImportedScreen />} />
            <Route path="trash" element={<SalesTrash />} />
          </Route>
          <Route path="settings">
            <Route index element={<GeneralSettings />} />
            <Route path="members" element={<Members />} />
            <Route path="roles" element={<Roles />} />
            <Route path="models" element={<Models />} />
            <Route path="spending" element={<Spending />} />
            <Route path="sales" element={<SalesSettings />} />
            <Route path="usage" element={<YourUsage />} />
            <Route path="devices" element={<Devices />} />
            <Route path="installation" element={<InstallationSettings />} />
          </Route>
          <Route path="brain">
            <Route index element={<Home />} />
            <Route path="trash" element={<Trash />} />
            <Route path=":pageId" element={<PageScreen />} />
            <Route path=":pageId/history" element={<History />} />
            <Route path=":pageId/history/:revision" element={<OldRevision />} />
          </Route>
          <Route path="agents" element={<AgentsFrame />}>
            <Route index element={<AllAgents />} />
            <Route path="threads/:conversationId" element={<ThreadScreen />} />
            <Route path=":agentId" element={<AgentScreen />} />
            <Route path=":agentId/threads/:conversationId" element={<ThreadScreen />} />
            <Route
              path=":agentId/threads/:conversationId/drafts/:recordingId"
              element={<DraftScreen />}
            />
            <Route path=":agentId/note" element={<AgentNote />} />
            <Route path=":agentId/settings/:tab?" element={<AgentSettings />} />
          </Route>
          <Route path="connections">
            <Route index element={<Navigate to="skills" replace />} />
            <Route path="skills" element={<Skills />} />
            <Route path="mcp-servers" element={<McpServers />} />
            <Route path="skills/new/:way?" element={<AddSkill key="skill" isPlugin={false} />} />
            <Route path="plugins" element={<Plugins />} />
            <Route path="plugins/new/:way?" element={<AddSkill key="plugin" isPlugin />} />
            <Route path="skills/:skillId/:tab?" element={<SkillScreen />} />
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
  const { next } = useAccountSearch();
  return <Navigate to={next} replace />;
}

function SignInFirst() {
  const { pathname, search } = useLocation();
  return <Navigate to={accountPath("/sign-in", pathname + search)} replace />;
}
