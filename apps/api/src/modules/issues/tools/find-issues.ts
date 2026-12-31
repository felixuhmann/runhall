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
import type { Reading } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { filterCalled } from "../filter-by-name.rules.ts";
import type { findIssuesTool } from "../issues.schemas.ts";
import { forModel } from "../issues.text.ts";
import { allIssues, searchIssues } from "../list.service.ts";

/** The same filter and order as in the lists of people. It comes before the limit. */
export async function findIssues(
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
