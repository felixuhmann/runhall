import { SEARCH_LIMIT, byId, customerOf, isOpen, issueKey } from "@company/shared";
import type { IssueSummary, SalesField } from "@company/shared";
import type { z } from "zod";
import type { Entry } from "../../../database/gate.ts";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { aboutDeals } from "../../deals/deals.service.ts";
import { dealForModel } from "../../deals/deals.text.ts";
import { allIssues } from "../../issues/list.service.ts";
import { projectForModel } from "../../projects/projects.text.ts";
import { newestOf, toldOf } from "../../sales-activity/sales-activity.text.ts";
import { describeFields } from "../../sales-fields/sales-fields.text.ts";
import { reads } from "../../tools/tool.ts";
import { customerWith } from "../by-name.service.ts";
import { activityOfCompany } from "../companies.service.ts";
import { activityOfContact } from "../contacts.service.ts";
import { readCustomerTool } from "../customers.schemas.ts";
import { companyForModel, contactForModel, sayChange, toldOfCompany } from "../customers.text.ts";

/** The work for a company: its projects, and the open issues that have it as customer, the newest first. */
async function workFor(
  { projects, deals, workspaces }: WorkspaceRecords,
  companyId: string,
  all: Array<IssueSummary>,
) {
  const places = { projects: byId(await projects.choices()), deals: byId(await deals.choices()) };
  const open = all.filter(
    (issue) => isOpen(issue.status) && customerOf(issue, places) === companyId,
  );
  const prefix = await workspaces.prefix();
  return {
    projects: (await projects.live())
      .filter(({ company }) => company?.id === companyId)
      .map(projectForModel),
    openIssues: {
      total: open.length,
      issues: open.slice(0, SEARCH_LIMIT).map(({ number, title, status, priority, assignee }) => ({
        key: issueKey(prefix, number),
        number,
        title,
        status,
        priority,
        assignee: assignee?.name ?? null,
      })),
    },
  };
}

type Read = z.output<typeof readCustomerTool.output>;
/** What `id` names, the part of its activity that is asked for, and the own fields of every kind. */
interface Asked {
  id: string;
  olderActivity?: number | undefined;
  fields: Array<SalesField>;
}
type Inside = Pick<Entry, "records" | "workspace">;

async function readContact(
  { records, workspace }: Inside,
  { id, olderActivity, fields }: Asked,
): Promise<Read | string> {
  const row = await customerWith(records, "contact", id);
  if (typeof row === "string") {
    return row;
  }
  const own = fields.filter(({ kind }) => kind === "contact");
  const activity = (await activityOfContact(records, row.id)).flatMap((it) =>
    it.kind === "logged" ? toldOf(it, sayChange, it.about) : toldOf(it, sayChange),
  );
  return {
    ...contactForModel(row, own),
    ownFields: describeFields(own),
    isMain: row.isMain,
    ...newestOf(activity, workspace.timeZone, olderActivity),
  };
}

async function readCompany(
  entry: Inside,
  { id, olderActivity, fields }: Asked,
): Promise<Read | string> {
  const { records, workspace } = entry;
  const row = await customerWith(records, "company", id);
  if (typeof row === "string") {
    return row;
  }
  const own = fields.filter(({ kind }) => kind === "company");
  const ofContacts = fields.filter(({ kind }) => kind === "contact");
  const issues = await allIssues(records);
  const about = await aboutDeals(entry, issues);
  const activity = (await activityOfCompany(records, row.id)).flatMap((it) =>
    toldOfCompany(it, about.currency),
  );
  return {
    ...companyForModel(row, own),
    ownFields: describeFields(own),
    contacts: (await records.contacts.ofCompany(row.id)).map((contact) =>
      contactForModel(contact, ofContacts),
    ),
    deals: (await records.deals.ofCompany(row.id)).map((deal) => dealForModel(deal, about)),
    ...(await workFor(records, row.id, issues)),
    links: (await records.companies.links(row.id)).map(({ id: linkId, title, ...link }) =>
      link.kind === "page"
        ? { id: linkId, title, pageId: link.pageId }
        : { id: linkId, title, url: link.url },
    ),
    ...newestOf(activity, workspace.timeZone, olderActivity),
  };
}

export const readCustomer = reads({
  setting: {
    title: "Read companies and contacts",
    about:
      "Opens one with its properties, contacts, deals, projects, open issues, pages, links and activity.",
  },
  description:
    "Returns a company with its contacts, deals, projects, open issues, pages and links, or a contact, and the activity, the newest first. That is what happened, and the comments, calls, meetings and emails that people and agents wrote down, with their id. A company also has those of its deals and the updates of its projects, and a contact the calls, meetings and emails in which they took part. about says which deal or company a line belongs to, if it is another. lastContact is the newest call, meeting or email. Much activity comes in parts. Of the open issues the newest 20 of total come, and find_issues with customer finds the rest. id comes from find_customers. The first of the addresses is the one to write to. Never write to a contact with doNotContact. Open a page with read_page. Pages that you cannot open are left out.",
  input: readCustomerTool.input,
  run: ({ inRecords }, { kind, ...given }) =>
    inRecords(async (entry) => {
      const asked = { ...given, fields: await entry.records.fields.all() };
      return kind === "contact" ? readContact(entry, asked) : readCompany(entry, asked);
    }),
});
