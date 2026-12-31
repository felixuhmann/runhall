import {
  byId,
  customerOf,
  inOrder,
  issueKey,
  SEARCH_LIMIT,
  searchInput,
  todayIn,
} from "@company/shared";
import type { IssueSummary } from "@company/shared";
import type { z } from "zod";
import { PASSAGE_LENGTH } from "../../pages/tools/search-pages.ts";
import { wantedBy } from "../../search/passages.service.ts";
import { reads } from "../../tools/tool.ts";
import type { Reading } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { filterCalled } from "../filter-by-name.rules.ts";
import { findIssuesTool } from "../issues.schemas.ts";
import { forModel } from "../issues.text.ts";
import { allIssues, searchIssues } from "../list.service.ts";

/** The same filter and order as in the lists of people. It comes before the limit. */
async function find(
  { runtime, reader, inRecords }: Reading,
  { words = "", order, ...named }: z.output<typeof findIssuesTool.input>,
): Promise<z.output<typeof findIssuesTool.output> | string> {
  // A model may ask with a whole paragraph.
  const query = words.trim().slice(0, 200);
  const { error } = query ? searchInput.safeParse({ query }) : {};
  if (error) {
    return problemsIn(error);
  }
  const wanted = query ? await wantedBy(runtime, query) : null;
  return inRecords(async (entry) => {
    const { issuePrefix, timeZone } = entry.workspace;
    const { agents, labels, projects, deals, members } = entry.records;
    const all = await allIssues(entry.records);
    const known = { labels: await labels.all(), projects: await projects.choices() };
    const inside = { projects: byId(known.projects), deals: byId(await deals.choices()) };
    const companies = await entry.records.companies.live();
    const working = await agents.onIssues();
    const me = "userId" in reader ? reader.userId : reader.privateTo;
    // Someone who left still stands on closed issues.
    const people = new Map([
      ...all.flatMap(({ assignee }) => (assignee ? [[assignee.userId, assignee] as const] : [])),
      ...(await members.list()).map(
        ({ userId, user }) => [userId, { userId, name: user.name }] as const,
      ),
    ]);
    const filter = filterCalled(named, {
      people: [...people.values()],
      // Those on issues that this reader cannot use come too.
      agents: [...working, ...(await agents.usable())],
      ...known,
      deals: inside.deals,
      companies,
      me,
    });
    if (typeof filter === "string") {
      return filter;
    }
    const fitting = inOrder(
      all,
      { filters: [filter], order: order ?? "newest" },
      { me, today: todayIn(timeZone, new Date()), ...inside },
    );
    const describe = (issue: IssueSummary) => {
      const customerId = customerOf(issue, inside);
      const { project, milestone, deal, customer, ...rest } = forModel({
        issue: { ...issue, key: issueKey(issuePrefix, issue.number) },
        agent: working.find(({ id }) => id === issue.agentId)?.name ?? null,
        ...known,
        deal: (issue.dealId !== null && inside.deals.get(issue.dealId)) || null,
        customer: companies.find(({ id }) => id === customerId) ?? null,
      });
      return {
        ...rest,
        project: project?.name ?? null,
        milestone: milestone?.name ?? null,
        deal: deal?.name ?? null,
        customer: customer?.name ?? null,
      };
    };
    if (!wanted) {
      return { total: fitting.length, issues: fitting.slice(0, SEARCH_LIMIT).map(describe) };
    }
    const { total, issues: found } = await searchIssues(entry, query, wanted, PASSAGE_LENGTH, {
      ids: fitting.map(({ id }) => id),
      isOrdered: order !== undefined,
    });
    return {
      total,
      issues: found.map((match) => ({
        ...describe(match),
        found: match.snippet.map(({ text }) => text).join(""),
      })),
    };
  });
}

export const findIssues = reads({
  setting: { title: "Find issues", about: "Finds issues by their words and by what they say." },
  description:
    'Finds issues, the work that this workspace tracks. total says how many there are, and at most 20 of them come. With words, the best match comes first, by the words and the meaning of titles, descriptions and comments, and found is the passage that fits best. A key such as FOR-12 finds that issue. Use "quotes" for words that must stand together. Without words, the newest come first. Everything else is a filter: an issue has to fit one value of each that you give. Without status, finished issues count too, and open ones are backlog, todo, in_progress and in_review. assignee has names, where a first name is enough, me for the one person you work for, or none. agent has names of the agents that work on it, or none. label has names of labels, or none. project has IDs from find_projects, or none. deal has IDs from find_deals, any for all follow-ups, which are the issues of open deals, or none. customer has IDs of companies from find_customers, or none, and an issue has the customer of its project or else of its deal. due is overdue, week for this week, or none. For a question such as what is urgent or who has nothing to do, give a filter and no words. order is newest, priority with the most urgent first, due with the next day first, or manual as people sorted them.',
  input: findIssuesTool.input,
  run: find,
});
