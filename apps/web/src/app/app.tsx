import type { Me } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { WorkspaceRoute } from "@/app/shell/shell";
import { Loaded, Unavailable } from "@/components/common/feedback";
import { LeaveBlocker } from "@/components/common/leave-guard";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { localTimeZone } from "@/components/common/time-zone";
import { saveTimeZone } from "@/features/account/api/mutations";
import { meQuery } from "@/features/account/api/queries";
import { dropWorkspaces, followOtherWindows } from "@/features/account/api/session";
import { useAccountSearch } from "@/features/account/hooks/use-account-search";
import { accountPath } from "@/features/account/model/next";
import { AccountFrame } from "@/features/account/parts/account-frame";
import { ForgotPassword } from "@/features/account/screens/forgot-password";
import { Join } from "@/features/account/screens/join";
import { NewWorkspace } from "@/features/account/screens/new-workspace";
import { ResetPassword } from "@/features/account/screens/reset-password";
import { SignIn } from "@/features/account/screens/sign-in";
import { SignUp } from "@/features/account/screens/sign-up";
import { VerifyEmail } from "@/features/account/screens/verify-email";
import { Start, Workspaces } from "@/features/account/screens/workspaces";
import { AgentNote } from "@/features/agents/screens/agent-note";
import { AgentSettings } from "@/features/agents/screens/agent-settings";
import { AgentsFrame, AllAgents } from "@/features/agents/screens/agents";
import { McpServers } from "@/features/connections/screens/mcp-servers";
import { Plugins } from "@/features/connections/screens/plugins";
import { CompaniesScreen } from "@/features/customers/screens/companies";
import { CompanyScreen } from "@/features/customers/screens/company";
import { ContactScreen } from "@/features/customers/screens/contact";
import { ContactsScreen } from "@/features/customers/screens/contacts";
import { SalesTrash } from "@/features/customers/screens/sales-trash";
import { DealScreen } from "@/features/deals/screens/deal";
import { DealsScreen } from "@/features/deals/screens/deals";
import { FollowUpsScreen } from "@/features/deals/screens/follow-ups";
import { RenewalsScreen } from "@/features/deals/screens/renewals";
import { ConnectDevice } from "@/features/devices/screens/connect-device";
import { Devices } from "@/features/devices/screens/devices";
import { InboxScreen } from "@/features/inbox/screens/inbox";
import { IssueNewsScreen } from "@/features/inbox/screens/issue-news";
import { RequestScreen } from "@/features/inbox/screens/request";
import { RoutineNewsScreen } from "@/features/inbox/screens/routine-news";
import { SalesNewsScreen } from "@/features/inbox/screens/sales-news";
import { NewsScreen } from "@/features/inbox/screens/thread-news";
import { IssueScreen } from "@/features/issues/screens/issue";
import { IssuesScreen } from "@/features/issues/screens/issues";
import { Models } from "@/features/models/screens/models";
import { Home, PageScreen } from "@/features/pages/screens/page";
import { History } from "@/features/pages/screens/page-history";
import { OldRevision } from "@/features/pages/screens/page-version";
import { Trash } from "@/features/pages/screens/trash";
import { ObjectiveScreen } from "@/features/projects/screens/objective";
import { ObjectivesScreen } from "@/features/projects/screens/objectives";
import { ProjectScreen } from "@/features/projects/screens/project";
import { ProjectsScreen } from "@/features/projects/screens/projects";
import { RoutineScreen } from "@/features/routines/screens/routine";
import { RoutineTrashScreen } from "@/features/routines/screens/routine-trash";
import { RoutinesScreen } from "@/features/routines/screens/routines";
import { SalesSettings } from "@/features/sales-fields/screens/sales-settings";
import { ImportedScreen } from "@/features/sales-import/screens/imported";
import { ImportScreen } from "@/features/sales-import/screens/sales-import";
import { AddSkill } from "@/features/skills/screens/add-skill";
import { DraftScreen } from "@/features/skills/screens/draft";
import { SkillScreen } from "@/features/skills/screens/skill";
import { Skills } from "@/features/skills/screens/skills";
import { InstallationSettings } from "@/features/workspace/screens/installation";
import { Members } from "@/features/workspace/screens/members";
import { Roles } from "@/features/workspace/screens/roles";
import { GeneralSettings } from "@/features/workspace/screens/settings";
import { Welcome } from "./welcome.tsx";

const AgentScreen = lazy(async () => ({
  default: (await import("@/features/chat/screens/agent")).AgentScreen,
}));
const ThreadScreen = lazy(async () => ({
  default: (await import("@/features/chat/screens/agent")).ThreadScreen,
}));
const SalesReportsScreen = lazy(async () => ({
  default: (await import("@/features/sales-reports/screens/sales-reports")).SalesReportsScreen,
}));
const Spending = lazy(async () => ({
  default: (await import("@/features/usage/screens/spending")).Spending,
}));
const YourUsage = lazy(async () => ({
  default: (await import("@/features/usage/screens/your-usage")).YourUsage,
}));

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
          <Route path="agents/routines">
            <Route index element={<RoutinesScreen />} />
            <Route path="trash" element={<RoutineTrashScreen />} />
            <Route path=":routineId" element={<RoutineScreen />} />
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
