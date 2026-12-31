import { endpoints } from "@company/shared";
import type {
  ActivityTarget,
  ApplySkillUpdateInput,
  ChangeIssueInput,
  Conversation,
  ConversationsInput,
  CustomerKind,
  InboxRequest,
  Issue,
  IssueList,
  IssueSummary,
  Me,
  Objective,
  PlanPeriod,
  PreviewImportInput,
  Project,
  Routine,
  SkillSummary,
  SpendingInput,
  ThreadPlace,
  Workspace,
} from "@company/shared";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { DataTag, QueryKey } from "@tanstack/react-query";
import { mergeResponse } from "@/features/chat/model/conversations";
import { withoutSeen, withoutSeenWork } from "@/features/inbox/model/inbox";
import type { Seen, SeenWork } from "@/features/inbox/model/inbox";
import { describeRefusal, mergeIssues, sinceOf } from "@/features/issues/model/issues";
import { mergeRequests } from "@/features/requests/model/requests";
import { call, codeOf, isUnanswered, reasonOf, signIn, verifyEmail } from "@/lib/api/call";

const meKey = ["me"];
/** Everything cached for one workspace sits under this, so it can be reloaded or forgotten at once. */
const workspaceKey = (workspaceId: string) => ["w", workspaceId];

/** Resolves to null when signed out. */
export const meQuery = queryOptions({
  queryKey: meKey,
  queryFn: async ({ client, signal }): Promise<Me | null> => {
    const before = client.getQueryData<Me | null>(meKey);
    const now = await call(endpoints.me, {}, null, signal).catch((error: unknown) => {
      if (codeOf(error) === "unauthenticated") {
        return null;
      }
      throw error;
    });
    if (before && before.user.id !== now?.user.id) {
      dropWorkspaces(client);
    }
    return now;
  },
});

/** Who can create an account. Works signed out. */
export const signUpPolicyQuery = queryOptions({
  queryKey: ["sign-ups"],
  queryFn: ({ signal }) => call(endpoints.signUpPolicy, {}, null, signal),
});

export const workspaceQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "workspace"],
    queryFn: ({ signal }) => call(endpoints.workspace, { workspaceId }, null, signal),
  });

export const peopleQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "people"],
    queryFn: ({ signal }) => call(endpoints.people, { workspaceId }, null, signal),
  });

export const personBudgetQuery = (workspaceId: string, userId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "budget", userId],
    queryFn: ({ signal }) => call(endpoints.personBudget, { workspaceId, userId }, null, signal),
    // A form begins with it, so every dialog asks again.
    gcTime: 0,
  });

export const spendingQuery = (workspaceId: string, input: SpendingInput) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "spending", input],
    queryFn: ({ signal }) => call(endpoints.spending, { workspaceId }, input, signal),
    placeholderData: keepPreviousData,
  });

export const ownUsageQuery = (workspaceId: string, month: string | null) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "usage", month],
    queryFn: ({ signal }) => call(endpoints.ownUsage, { workspaceId }, { month }, signal),
    placeholderData: keepPreviousData,
  });

/** What the caller used of their own plans. Threads and computers change it while it is open. */
export const planUsageQuery = (workspaceId: string, period: PlanPeriod) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "plan-usage", period],
    queryFn: ({ signal }) => call(endpoints.planUsage, { workspaceId }, { period }, signal),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data?.plans.some(({ device }) => device.isReading) ? 1000 : 30_000,
  });

/** The caller’s own. They go offline without telling anyone, so an open list keeps asking. */
export const devicesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "devices"],
    queryFn: ({ signal }) => call(endpoints.devices, { workspaceId }, null, signal),
    refetchInterval: 3000,
  });

/** A computer that asks to be connected. */
export const deviceRequestQuery = (requestId: string) =>
  queryOptions({
    queryKey: ["device-request", requestId],
    queryFn: ({ signal }) => call(endpoints.deviceRequest, { requestId }, null, signal),
  });

/** Every page this person can read. */
export const pagesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "pages"],
    queryFn: ({ signal }) => call(endpoints.pages, { workspaceId }, null, signal),
  });

export const pageQuery = (workspaceId: string, pageId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "page", pageId],
    queryFn: ({ signal }) => call(endpoints.page, { workspaceId, pageId }, null, signal),
  });

export const revisionsQuery = (workspaceId: string, pageId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "revisions", pageId],
    queryFn: ({ signal }) => call(endpoints.pageRevisions, { workspaceId, pageId }, null, signal),
  });

export const revisionQuery = (workspaceId: string, pageId: string, revision: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "revisions", pageId, revision],
    queryFn: ({ signal }) =>
      call(endpoints.pageRevision, { workspaceId, pageId, revision }, null, signal),
  });

export const trashQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "trash"],
    queryFn: ({ signal }) => call(endpoints.trash, { workspaceId }, null, signal),
  });

const issueKeyOf = (workspaceId: string) => [...workspaceKey(workspaceId), "issue"];

/** Every issue in its short form. After the first time it loads only what changed. */
export const issuesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "issues"],
    queryFn: async ({ client, queryKey, signal }) => {
      const state = client.getQueryState<IssueList>(queryKey);
      const known = state?.data;
      const since = sinceOf(known, state?.dataUpdatedAt ?? 0);
      return mergeIssues(known, await call(endpoints.issues, { workspaceId }, { since }, signal));
    },
    refetchInterval: 5000,
  });

export const projectsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "projects"],
    queryFn: ({ signal }) => call(endpoints.projects, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Counted again for every question. */
export const fieldUsesQuery = (workspaceId: string, fieldId: string) =>
  queryOptions({
    queryKey: [...salesFieldsKey(workspaceId), fieldId],
    queryFn: ({ signal }) => call(endpoints.fieldUses, { workspaceId, fieldId }, null, signal),
    gcTime: 0,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const projectQuery = (workspaceId: string, projectId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "project", projectId],
    queryFn: ({ signal }) => call(endpoints.project, { workspaceId, projectId }, null, signal),
    refetchInterval: 5000,
  });

export const objectivesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "objectives"],
    queryFn: ({ signal }) => call(endpoints.objectives, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

export const objectiveQuery = (workspaceId: string, objectiveId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "objective", objectiveId],
    queryFn: ({ signal }) => call(endpoints.objective, { workspaceId, objectiveId }, null, signal),
    refetchInterval: 5000,
  });

/**
 * Every update of a project or an objective, the newest first. `latest` comes with the project every
 * few seconds, so only a newer one loads them all again.
 */
export const updatesQuery = (
  workspaceId: string,
  { kind, id, latest }: Pick<Project | Objective, "kind" | "id" | "latest">,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "updates", kind, id, latest?.id],
    queryFn: ({ signal }) =>
      kind === "project"
        ? call(endpoints.projectUpdates, { workspaceId, projectId: id }, null, signal)
        : call(endpoints.objectiveUpdates, { workspaceId, objectiveId: id }, null, signal),
    // Someone goes on reading while the newer one loads.
    placeholderData: (shown, query) => (query?.queryKey.includes(id) ? shown : undefined),
  });

/** Projects and objectives. */
export const trashedProjectsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "projects-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedProjects, { workspaceId }, null, signal),
  });

const companiesKey = (workspaceId: string) => [...workspaceKey(workspaceId), "companies"];
export const companiesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: companiesKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.companies, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const companyQuery = (workspaceId: string, companyId: string) =>
  queryOptions({
    queryKey: [...companiesKey(workspaceId), companyId],
    queryFn: ({ signal }) => call(endpoints.company, { workspaceId, companyId }, null, signal),
    refetchInterval: 5000,
  });

export const contactsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "contacts"],
    queryFn: ({ signal }) => call(endpoints.contacts, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const contactQuery = (workspaceId: string, contactId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "contact", contactId],
    queryFn: ({ signal }) => call(endpoints.contact, { workspaceId, contactId }, null, signal),
    refetchInterval: 5000,
  });

const dealsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "deals"];
/** All deals and the stages they can be in. */
export const dealsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: dealsKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.deals, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

const salesFieldsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "sales fields"];
/** The fields that the team made for its companies, contacts and deals. */
export const salesFieldsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: salesFieldsKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.salesFields, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const dealQuery = (workspaceId: string, dealId: string) =>
  queryOptions({
    queryKey: [...dealsKey(workspaceId), dealId],
    queryFn: ({ signal }) => call(endpoints.deal, { workspaceId, dealId }, null, signal),
    refetchInterval: 5000,
  });

const importsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "sales-imports"];
export const importsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: importsKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.salesImports, { workspaceId }, null, signal),
  });
export const importQuery = (workspaceId: string, importId: string) =>
  queryOptions({
    queryKey: [...importsKey(workspaceId), importId],
    queryFn: ({ signal }) => call(endpoints.salesImport, { workspaceId, importId }, null, signal),
  });
/** What an import would do now. Another choice shows what the last one did until its answer is here. */
export const importPreviewQuery = (workspaceId: string, input: PreviewImportInput) =>
  queryOptions({
    queryKey: [...importsKey(workspaceId), "preview", input],
    queryFn: ({ signal }) => call(endpoints.previewImport, { workspaceId }, input, signal),
    placeholderData: keepPreviousData,
  });

/** Of two companies or contacts that become one. */
export const mergeQuery = (
  workspaceId: string,
  { kind, id }: { kind: CustomerKind; id: string },
  otherId: string,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "merge", kind, id, otherId],
    queryFn: ({ signal }) =>
      kind === "company"
        ? call(endpoints.previewCompanyMerge, { workspaceId, companyId: id, otherId }, null, signal)
        : call(
            endpoints.previewContactMerge,
            { workspaceId, contactId: id, otherId },
            null,
            signal,
          ),
  });

export const trashedCustomersQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "customers-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedCustomers, { workspaceId }, null, signal),
  });

/** Those of issues, companies and deals. */
export const labelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "labels"],
    queryFn: ({ signal }) => call(endpoints.labels, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const issueQuery = (workspaceId: string, number: string) =>
  queryOptions({
    queryKey: [...issueKeyOf(workspaceId), number],
    queryFn: ({ signal }) => call(endpoints.issue, { workspaceId, number }, null, signal),
    refetchInterval: 5000,
  });

export const trashedIssuesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "issues-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedIssues, { workspaceId }, null, signal),
  });

/** Done as soon as the issue is in Trash, so nobody waits on its screen until everything has loaded again. */
export function useTrashIssue(workspaceId: string, number: number) {
  const client = useQueryClient();
  const list = issuesQuery(workspaceId);
  return useMutation({
    mutationFn: () => call(endpoints.trashIssue, { workspaceId, number: String(number) }, null),
    onSuccess: async () => {
      await client.cancelQueries(list);
      client.setQueryData(
        list.queryKey,
        (known) =>
          known && { ...known, issues: known.issues.filter((issue) => issue.number !== number) },
      );
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: workspaceKey(workspaceId) });
    },
  });
}

/**
 * Sends a change and shows its answer. When something else arrived meanwhile or is still loading,
 * nobody can tell which of the two is newer, so it loads again instead. That it is gone counts too.
 */
export async function sendAndShow<Data>(
  client: QueryClient,
  { queryKey }: { queryKey: DataTag<QueryKey, Data, Error> },
  send: () => Promise<Data>,
): Promise<Data> {
  const cache = client.getQueryCache();
  const query = cache.find({ queryKey });
  const before = query?.state;
  const saved = await send();
  const found = cache.find({ queryKey });
  const now = found?.state;
  if (
    // The counts of one that was removed and made again start from the beginning.
    found === query &&
    now?.dataUpdateCount === before?.dataUpdateCount &&
    now?.errorUpdateCount === before?.errorUpdateCount &&
    now?.fetchStatus !== "fetching"
  ) {
    client.setQueryData<Data>(queryKey, saved);
  } else {
    await client.invalidateQueries({ queryKey });
  }
  return saved;
}

/** What saves in one issue goes one after another. */
export const issueScope = (workspaceId: string, number: number) => `issue ${workspaceId} ${number}`;

/** Saves something in an issue, and shows the answer or, when it was refused, how the issue is now. */
export async function saveInIssue(
  client: QueryClient,
  workspaceId: string,
  number: number,
  save: () => Promise<Issue>,
) {
  const current = issueQuery(workspaceId, String(number));
  try {
    const saved = await sendAndShow(client, current, save);
    void client.invalidateQueries(issuesQuery(workspaceId));
    return saved;
  } catch (error) {
    if (codeOf(error)) {
      await client.invalidateQueries(current);
    }
    throw error;
  }
}

/** For the text of the issue on the screen and for following it. Its properties go through `useIssueEdits`. */
export function useIssueSave<Input>(
  workspaceId: string,
  number: number,
  save: (input: Input) => Promise<Issue>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => saveInIssue(client, workspaceId, number, () => save(input)),
    scope: { id: issueScope(workspaceId, number) },
  });
}

const reloadIssues = (client: QueryClient, workspaceId: string) =>
  Promise.all([
    client.invalidateQueries(issuesQuery(workspaceId)),
    client.invalidateQueries({ queryKey: issueKeyOf(workspaceId) }),
  ]);

/** What someone asks of one issue. `issue` is what they saw. */
export interface IssueEdit {
  issue: IssueSummary;
  input: ChangeIssueInput | "trash";
}
export interface RefusedEdit {
  issue: IssueSummary;
  reason: string;
}

const isEdits = (sent: unknown): sent is Array<IssueEdit> => Array.isArray(sent);

const EDITS_AT_ONCE = 6;

/**
 * Changes one issue or many, each alone. Gives back those that were refused and why, once every list
 * and screen shows how all of them stand. Whatever comes after waits for it. One that got no answer
 * is sent once more, because a change that was saved already counts as saved.
 */
export function useIssueEdits({ id: workspaceId, issuePrefix }: Workspace) {
  const client = useQueryClient();
  const mutationKey = [...workspaceKey(workspaceId), "issue-edits"];
  const send = async ({ issue: { number }, input }: IssueEdit): Promise<string | null> => {
    const target = { workspaceId, number: String(number) };
    const attempt = () =>
      input === "trash"
        ? call(endpoints.trashIssue, target, null)
        : call(endpoints.changeIssue, target, input);
    try {
      await attempt().catch((error: unknown) => {
        if (isUnanswered(error)) {
          return attempt();
        }
        throw error;
      });
      return null;
    } catch (error) {
      const activity =
        codeOf(error) === "changed_elsewhere"
          ? await call(endpoints.issue, target, null).then(
              (issue) => issue.activity,
              () => [],
            )
          : [];
      return describeRefusal(
        error instanceof Error ? error : new Error("Unknown"),
        input,
        activity,
        issuePrefix,
      );
    }
  };
  const edits = useMutation({
    mutationKey,
    scope: { id: mutationKey.join(" ") },
    mutationFn: async (asked: Array<IssueEdit>): Promise<Array<RefusedEdit>> => {
      const waiting = asked.values();
      const refused: Array<RefusedEdit> = [];
      const work = async () => {
        for (const edit of waiting) {
          const reason = await send(edit);
          if (reason !== null) {
            refused.push({ issue: edit.issue, reason });
          }
        }
      };
      await Promise.all(Array.from({ length: EDITS_AT_ONCE }, work));
      return refused;
    },
    onSettled: () => reloadIssues(client, workspaceId),
  });
  const running = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: ({ state }) =>
      isEdits(state.variables) ? state.variables.map(({ issue }) => issue.id) : [],
  });
  return { edits, running: new Set(running.flat()) };
}

/** Changes a label or a saved view. Every list, issue, company and deal that is open shows it afterwards. */
export function useListChange<Output, Input>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all([
        reloadIssues(client, workspaceId),
        client.invalidateQueries({ queryKey: companiesKey(workspaceId) }),
        client.invalidateQueries({ queryKey: dealsKey(workspaceId) }),
        client.invalidateQueries(labelsQuery(workspaceId)),
      ]),
  });
}

export const searchQuery = (workspaceId: string, query: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "search", query],
    queryFn: ({ signal }) => call(endpoints.search, { workspaceId }, { query }, signal),
  });

/** Keeps what the stream added while this request was on its way. */
export const conversationQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "conversation", conversationId],
    queryFn: async ({ client, queryKey, signal }) => {
      const params = { workspaceId, conversationId };
      const loaded = await call(endpoints.conversation, params, null, signal);
      return mergeResponse(client.getQueryData<Conversation>(queryKey), loaded);
    },
  });

/** Adds the answer to a change to its thread, unless the app has forgotten that meanwhile. */
export function addToThread(client: QueryClient, workspaceId: string, update: Conversation) {
  client.setQueryData(
    conversationQuery(workspaceId, update.id).queryKey,
    (saved) => saved && mergeResponse(saved, update),
  );
}

/** Whatever shows where threads stand, so that a change to one reloads all of it. */
export const threadsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "threads"];

/** Those in one place with one agent, or with all. Newest activity first. */
export const conversationsQuery = (
  workspaceId: string,
  agentId: string | null,
  place: ThreadPlace,
) =>
  infiniteQueryOptions({
    queryKey: [...threadsKey(workspaceId), "list", agentId, place],
    queryFn: ({ pageParam: after, signal }) =>
      call(endpoints.conversations, { workspaceId }, { agentId, place, after }, signal),
    initialPageParam: null as ConversationsInput["after"],
    getNextPageParam: ({ next }) => next,
    // Rows move as things happen and as time passes, so the parts already loaded go out of date.
    refetchInterval: 5000,
  });

export const threadQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "one", conversationId],
    queryFn: ({ signal }) => call(endpoints.thread, { workspaceId, conversationId }, null, signal),
    refetchInterval: 5000,
  });

/** The routines of an agent that this person sees. */
export const agentRoutinesQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routines", agentId],
    queryFn: ({ signal }) => call(endpoints.agentRoutines, { workspaceId, agentId }, null, signal),
    refetchInterval: 5000,
  });

/** One routine with its last runs, which go on while it is open. */
export const routineQuery = (workspaceId: string, routineId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routine", routineId],
    queryFn: ({ signal }) => call(endpoints.routine, { workspaceId, routineId }, null, signal),
    refetchInterval: 5000,
  });

const seenKey = (workspaceId: string) => [...workspaceKey(workspaceId), "seen"];
const seenWorkKey = (workspaceId: string) => [...workspaceKey(workspaceId), "seen-work"];

/** What waits for this person and what is new for them, also while they look at another window. */
export const inboxQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "inbox"],
    queryFn: async ({ client, signal }) => {
      const loaded = await call(endpoints.inbox, { workspaceId }, null, signal);
      return withoutSeenWork(
        withoutSeen(loaded, client.getQueryData<Seen>(seenKey(workspaceId)) ?? {}),
        client.getQueryData<SeenWork>(seenWorkKey(workspaceId)) ?? {},
      );
    },
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
  });

/**
 * Takes the news of a thread up to `through` out of the inbox, also out of a list that is still on
 * its way. With an empty `through` the next list brings them back.
 */
export function markSeen(
  client: QueryClient,
  workspaceId: string,
  conversationId: string,
  through: string,
) {
  const seen = { ...client.getQueryData<Seen>(seenKey(workspaceId)), [conversationId]: through };
  client.setQueryData<Seen>(seenKey(workspaceId), seen);
  client.setQueryData(
    inboxQuery(workspaceId).queryKey,
    (inbox) => inbox && withoutSeen(inbox, seen),
  );
}

/** What has news of its own beside threads. */
export type NewsTarget = { kind: "issue"; id: string; number: number } | ActivityTarget;
const tellSeen = (workspaceId: string, target: NewsTarget, through: number) =>
  target.kind === "issue"
    ? call(endpoints.readIssueNews, { workspaceId, number: String(target.number) }, { through })
    : call(
        endpoints.readSalesNews,
        { workspaceId },
        { about: { kind: target.kind, id: target.id }, through },
      );

/**
 * Tells the server that this person has seen the news of a target up to `through`, and takes them out
 * of the inbox at once, also out of a list that is still on its way. A list from after the answer is
 * right by itself, so a failed request only forgets what it said, unless a newer one is on its way.
 * Then the next look sends it again. What is known already is not sent.
 */
export async function markNewsSeen(
  client: QueryClient,
  workspaceId: string,
  target: NewsTarget,
  through: number,
) {
  const { id } = target;
  const { queryKey } = inboxQuery(workspaceId);
  const known = () => client.getQueryData<SeenWork>(seenWorkKey(workspaceId)) ?? {};
  const set = (position: number) =>
    client.setQueryData<SeenWork>(seenWorkKey(workspaceId), { ...known(), [id]: position });
  if (through <= (known()[id] ?? 0)) {
    return;
  }
  set(through);
  client.setQueryData(queryKey, (inbox) => inbox && withoutSeenWork(inbox, known()));
  try {
    await tellSeen(workspaceId, target, through);
  } catch (error) {
    if (known()[id] === through) {
      set(0);
    }
    throw error;
  } finally {
    await client.invalidateQueries({ queryKey });
  }
}

/** One card, which stays after someone decided. An answer from before that never opens it again. */
export const inboxRequestQuery = (workspaceId: string, requestId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "request", requestId],
    queryFn: async ({ client, queryKey, signal }) => {
      const loaded = await call(endpoints.request, { workspaceId, requestId }, null, signal);
      const known = client.getQueryData<InboxRequest>(queryKey);
      const [card = loaded.card] = mergeRequests(known ? [known.card] : [], [loaded.card]);
      return { ...loaded, card };
    },
    refetchInterval: 5000,
  });

/** Who can own a shared thread. */
export const threadPeopleQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "people", conversationId],
    queryFn: ({ signal }) =>
      call(endpoints.threadPeople, { workspaceId, conversationId }, null, signal),
  });

/**
 * What sharing a thread with this agent would show. Someone decides about exactly this, so it only
 * changes when they ask, and nothing of it is kept.
 */
export const sharePreviewQuery = (workspaceId: string, conversationId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "share-preview", conversationId, agentId],
    queryFn: ({ signal }) =>
      call(endpoints.sharePreview, { workspaceId, conversationId }, { agentId }, signal),
    staleTime: Infinity,
    gcTime: 0,
  });

/** Never changes, because a finished step does not. */
export const stepResultsQuery = (workspaceId: string, conversationId: string, position: number) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "step", conversationId, position],
    queryFn: ({ signal }) =>
      call(
        endpoints.stepResults,
        { workspaceId, conversationId, position: String(position) },
        null,
        signal,
      ),
    staleTime: Infinity,
  });

const COMMAND_POLL_MS = 2000;
/** How a command stands that its agent no longer waits for. Asks again until it has ended. */
export const commandQuery = (workspaceId: string, conversationId: string, commandId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "command", conversationId, commandId],
    queryFn: ({ signal }) =>
      call(endpoints.command, { workspaceId, conversationId, commandId }, null, signal),
    refetchInterval: ({ state }) =>
      state.data?.outcome.kind === "running" ? COMMAND_POLL_MS : false,
  });

/** Never changes, so that people decide about what they saw. */
export const requestContentQuery = (workspaceId: string, requestId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "request", requestId],
    queryFn: ({ signal }) =>
      call(endpoints.requestContent, { workspaceId, requestId }, null, signal),
    staleTime: Infinity,
  });

/** What an agent may do, for whoever can edit it. */
export const agentToolsQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-tools", agentId],
    queryFn: ({ signal }) => call(endpoints.agentTools, { workspaceId, agentId }, null, signal),
  });

/** Every agent this person can use or edit. */
export const agentsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agents"],
    queryFn: ({ signal }) => call(endpoints.agents, { workspaceId }, null, signal),
  });

export const agentQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent", agentId],
    queryFn: ({ signal }) => call(endpoints.agent, { workspaceId, agentId }, null, signal),
  });

/** What the agent changed lately, while its page is open. */
export const agentChangesQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-changes", agentId],
    queryFn: ({ signal }) => call(endpoints.agentChanges, { workspaceId, agentId }, null, signal),
    refetchInterval: 5000,
  });

/** What the agent knows about this person. Opening it never shows a note that was cleared since. */
export const noteQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "note", agentId],
    queryFn: ({ signal }) => call(endpoints.note, { workspaceId, agentId }, null, signal),
    gcTime: 0,
  });

export const skillServersQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-servers", agentId],
    queryFn: ({ signal }) => call(endpoints.skillServers, { workspaceId, agentId }, null, signal),
  });

export const serversQuery = (workspaceId: string, agentId?: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "servers", agentId],
    queryFn: ({ signal }) =>
      agentId
        ? call(endpoints.agentServers, { workspaceId, agentId }, null, signal)
        : call(endpoints.mcpServers, { workspaceId }, null, signal),
  });

export const pluginsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "plugins"],
    queryFn: ({ signal }) => call(endpoints.plugins, { workspaceId }, null, signal),
  });

export const agentVersionsQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-versions", agentId],
    queryFn: ({ signal }) => call(endpoints.agentVersions, { workspaceId, agentId }, null, signal),
  });

/** Team skills, this person's own and those of agents they can use, also the archived ones. */
export const skillsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skills"],
    queryFn: ({ signal }) => call(endpoints.skills, { workspaceId }, null, signal),
  });

/**
 * Those that a message can start: the agent's own, then the person's, then the team's. A public agent
 * uses none of the person's. `latest` asks the server, because sending must not rely
 * on a list that is late or old.
 */
export function useStartable(workspaceId: string, agentId: string, isPublic: boolean) {
  const client = useQueryClient();
  const query = skillsQuery(workspaceId);
  const { data = [], isPending } = useQuery(query);
  const usable = (skills: Array<SkillSummary>) =>
    skills
      .filter(
        ({ isArchived, isMine, owner }) =>
          !isArchived && !(isMine && isPublic) && (!owner || owner.id === agentId),
      )
      .toSorted((one, other) => rankOf(one) - rankOf(other));
  return {
    skills: usable(data),
    isPending,
    latest: async () => usable(await client.query(query)),
  };
}

const rankOf = ({ isMine, owner }: SkillSummary) => (owner ? 0 : isMine ? 1 : 2);

export const skillQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill", skillId],
    queryFn: ({ signal }) => call(endpoints.skill, { workspaceId, skillId }, null, signal),
  });

export const skillVersionsQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-versions", skillId],
    queryFn: ({ signal }) => call(endpoints.skillVersions, { workspaceId, skillId }, null, signal),
  });

/** A version of a skill never changes, and neither do its files. */
export const skillVersionQuery = (workspaceId: string, skillId: string, number: number) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-version", skillId, number],
    queryFn: ({ signal }) =>
      call(endpoints.skillVersion, { workspaceId, skillId, number: String(number) }, null, signal),
    staleTime: Infinity,
  });

export const skillFileQuery = (
  workspaceId: string,
  skillId: string,
  number: number,
  path: string,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-file", skillId, number, path],
    queryFn: ({ signal }) =>
      call(endpoints.skillFile, { workspaceId, skillId, number: String(number) }, { path }, signal),
    staleTime: Infinity,
  });

/** What an update from one version to one commit changes. Neither ever changes. */
export const skillUpdateQuery = (
  workspaceId: string,
  skillId: string,
  update: ApplySkillUpdateInput,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-update", skillId, update],
    queryFn: ({ signal }) => call(endpoints.skillUpdate, { workspaceId, skillId }, update, signal),
    staleTime: Infinity,
  });

/**
 * Looks for an update while someone has the skill open. The server asks the source at most once an
 * hour. It sits outside the workspace, so that no other change repeats it.
 */
export const skillCheckQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: ["skill-check", workspaceId, skillId],
    queryFn: async ({ client, signal }) => {
      const checked = await call(
        endpoints.checkSkill,
        { workspaceId, skillId },
        { isAsked: false },
        signal,
      );
      client.setQueryData(skillQuery(workspaceId, skillId).queryKey, checked);
      return null;
    },
    staleTime: 60_000,
    retry: false,
  });

export const desktopQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "desktop", conversationId],
    queryFn: ({ signal }) => call(endpoints.desktop, { workspaceId, conversationId }, null, signal),
  });

export const recordingQuery = (workspaceId: string, recordingId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "recording", recordingId],
    queryFn: ({ signal }) => call(endpoints.recording, { workspaceId, recordingId }, null, signal),
    // Nothing of a draft stays in the browser once its screen is closed.
    gcTime: 0,
  });

/** Those in a thread that the caller has neither saved nor discarded. */
export const recordingsQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "recordings", conversationId],
    queryFn: ({ signal }) =>
      call(endpoints.recordings, { workspaceId, conversationId }, null, signal),
  });

/** The computer this person works on with an agent. */
export const computerQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "computer", agentId],
    queryFn: ({ signal }) => call(endpoints.computer, { workspaceId, agentId }, null, signal),
  });

/** Who can get a message after `@`. In an Only me thread these are only agents. */
export const mentionsQuery = (workspaceId: string, agentId: string, isShared: boolean) =>
  queryOptions({
    queryKey: ["mentions", workspaceId, agentId, isShared],
    queryFn: async ({ signal }) => {
      const all = await call(endpoints.mentions, { workspaceId, agentId }, null, signal);
      return all.filter(({ kind }) => isShared || kind === "agent");
    },
  });

/** What anyone may start a thread on. */
export const modelChoicesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "model-choices"],
    queryFn: ({ signal }) => call(endpoints.modelChoices, { workspaceId }, null, signal),
  });

export const modelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "models"],
    queryFn: ({ signal }) => call(endpoints.modelSettings, { workspaceId }, null, signal),
  });

/** Asks the endpoint once for each time the list opens, not again while someone chooses. */
export const offeredQuery = (workspaceId: string, connectionId: string) =>
  queryOptions({
    queryKey: ["offered", workspaceId, connectionId],
    queryFn: ({ signal }) =>
      call(endpoints.offeredModels, { workspaceId, connectionId }, null, signal),
    staleTime: Infinity,
    gcTime: 0,
  });

export const joinQuery = (workspaceId: string, token: string) =>
  queryOptions({
    queryKey: ["join", workspaceId, token],
    queryFn: ({ signal }) => call(endpoints.previewInvitation, {}, { workspaceId, token }, signal),
  });

export const verifyQuery = (token: string) =>
  queryOptions({
    queryKey: ["verify", token],
    queryFn: () => verifyEmail(token),
    staleTime: Infinity,
    retry: (count, error) => reasonOf(error) === undefined && count < 2,
  });

/**
 * Nothing of a thread stays in memory once it or its agent is gone for this person. An open one is
 * asked for again, and then says so itself.
 */
function dropThreadsOf(client: QueryClient, workspaceId: string, goneId: string) {
  const threads = client.getQueriesData<Conversation>({
    queryKey: conversationQuery(workspaceId, "").queryKey.slice(0, -1),
  });
  for (const [queryKey, thread] of threads) {
    if (thread && [thread.id, thread.agent.id].includes(goneId)) {
      void client.resetQueries({ queryKey });
    }
  }
}

/** Forgets every workspace, or every workspace except `keep`. */
export function dropWorkspaces(client: QueryClient, keep?: string) {
  client.removeQueries({
    predicate: ({ queryKey: [scope, id] }) => scope === "w" && id !== keep,
  });
}

/**
 * A change to one workspace. Reloads it afterwards, also on failure: `mail_failed` saves first.
 * Changes in the same `queue` run one after another.
 */
export function useChange<Output, Input = void>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
  queue?: string,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    ...(queue ? { scope: { id: queue } } : null),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: workspaceKey(workspaceId) }),
        client.invalidateQueries({ queryKey: meKey }),
      ]),
  });
}

/** A change to a routine that answers with it as it is now. */
export function useRoutineChange<Input = void>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Routine>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (routine) => {
      client.setQueryData(routineQuery(workspaceId, routine.id).queryKey, routine);
    },
    onSettled: () => client.invalidateQueries({ queryKey: threadsKey(workspaceId) }),
  });
}

export const reloadWorkspace = (client: QueryClient, workspaceId: string) =>
  client.invalidateQueries({ queryKey: workspaceKey(workspaceId) });

async function forgetAccount(client: QueryClient) {
  await client.cancelQueries();
  dropWorkspaces(client);
  client.getMutationCache().clear();
  client.setQueryData(meKey, null);
}

export function createClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        retry: (count, error) => codeOf(error) === undefined && count < 2,
      },
      mutations: { networkMode: "always" },
    },
    queryCache: new QueryCache({
      onError: (error, { queryKey }) => {
        const code = codeOf(error);
        if (code === "unauthenticated") {
          void forgetAccount(client);
        }
        const [scope, id, what] = queryKey;
        if (code === "not_found" && scope === "w") {
          void client.invalidateQueries({ queryKey: meKey });
          if (what !== "workspace") {
            void client.invalidateQueries({ queryKey: workspaceQuery(String(id)).queryKey });
          }
          // Someone may have stopped sharing the agent, or deleted it.
          if (what === "agent" || what === "conversation") {
            void client.invalidateQueries({ queryKey: agentsQuery(String(id)).queryKey });
          }
          if (what === "agent" || (what === "threads" && queryKey[3] === "one")) {
            dropThreadsOf(client, String(id), String(queryKey.at(-1)));
          }
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (codeOf(error) === "unauthenticated") {
          void forgetAccount(client);
        }
      },
    }),
  });
  return client;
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
