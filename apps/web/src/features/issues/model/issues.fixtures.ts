import type {
  ArrangedGroup,
  IssueFilter,
  IssueGroup,
  IssueList,
  IssueSummary,
  IssueView,
} from "@company/shared";
import { readAddress } from "./address.ts";
import { startIn } from "./start.ts";

export const issue = (number: number, rest: Partial<IssueSummary> = {}): IssueSummary => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  status: "todo",
  priority: "none",
  assignee: null,
  agentId: null,
  dueOn: null,
  parent: null,
  pointsTo: [],
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  position: null,
  ...rest,
});
export const looker = { me: "mira", today: "2027-01-05", projects: new Map(), deals: new Map() };
export const mira = { userId: "mira", name: "Mira" };
const usual = readAddress("");
export const start = (view: IssueView, filter: Partial<IssueFilter> = {}) =>
  startIn({ ...usual, ...filter, view }, looker);
export const within = (group: IssueGroup, key: string, filter?: Partial<IssueFilter>) =>
  startIn({ ...usual, ...filter, view: filter ? "all" : "mine", group }, looker, { group, key });
export const to = (key: string, issues: Array<IssueSummary> = []): ArrangedGroup => ({
  key,
  name: null,
  issues,
});
export const answer = (rest: Partial<IssueList>): IssueList => ({
  cursor: "20",
  all: false,
  issuePrefix: "FOR",
  issues: [],
  gone: [],
  labels: [],
  agents: [],
  projects: [],
  deals: [],
  companies: [],
  views: [],
  ...rest,
});
