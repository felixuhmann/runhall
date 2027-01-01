import type { ChosenTools, McpServer, When } from "@company/shared";
import { firstOf } from "@/features/routines/model/starts";
import type { StartKind } from "@/features/routines/model/starts";

/** What an agent can be connected to, and how its tools are usually called. */
const accounts = {
  mail: /mail|outlook|inbox/iu,
  calendar: /calendar/iu,
} as const;
type Account = keyof typeof accounts;

export interface Example {
  name: string;
  /** What it does, in a few words. */
  line: string;
  instruction: string;
  kind: StartKind;
  times: Extract<When, { on: "time" }>["times"];
  needs: Array<Account>;
}

const HOURLY = { every: 60, from: "08:00", to: "18:00" };

/** Texts to begin with. They fill the form, and nothing in Runhall knows them afterwards. */
export const examples: ReadonlyArray<Example> = [
  {
    name: "Morning brief",
    line: "Calendar, issues and mail",
    instruction:
      "Write what matters today in at most ten lines: meetings with who comes, issues that are due, mail that needs an answer from me, and what changed in my projects since the last brief. Put what is most urgent first, and link to it. Say so if you cannot read the calendar or the mail. Tell me each time.",
    kind: "weekdays",
    times: { at: ["07:30"] },
    needs: ["calendar", "mail"],
  },
  {
    name: "Important mail",
    line: "Only what needs an answer",
    instruction:
      "Look at the mail that came since your last run. Tell me only about messages that need an answer or a decision from me: who wrote, what they want and until when. Newsletters, receipts and automatic messages do not count. Do not answer, move or delete anything. If nothing needs me, say nothing.",
    kind: "weekdays",
    times: HOURLY,
    needs: ["mail"],
  },
  {
    name: "Weekly project update",
    line: "One message per project",
    instruction:
      "For each project that I lead and that is under way, post one update of at most five lines: what was finished since the last update, what comes next, and what is late or blocked. Link to the issues. Do not guess: when nothing changed in a project, leave it out. Tell me which projects got an update and which look at risk.",
    kind: "week",
    times: { at: ["16:00"] },
    needs: [],
  },
  {
    name: "Follow up on quiet deals",
    line: "Friendly emails to contacts",
    instruction:
      "Find open deals with no contact for 7 days. Read the last emails and notes of each. For each one where it makes sense, write a short, friendly message to the main contact in the language of the deal and send it by email. Log it on the deal. Skip a deal and say why when a message would not fit, for example during a holiday, or when the contact does not want to be contacted. If there are no quiet deals, say nothing.",
    kind: "weekdays",
    times: { at: ["08:30"] },
    needs: ["mail"],
  },
  {
    name: "Log email of customers",
    line: "On the deal or the company",
    instruction:
      "Find emails that came in or went out since your last run, to or from a contact in Runhall. Log each on its open deal, or on the company when there is none, with one or two sentences about what it says. Look first whether it is logged already. Leave out newsletters and private mail. Send nothing. Tell me only about someone new who writes from a company that we know, so that I can add them.",
    kind: "weekdays",
    times: HOURLY,
    needs: ["mail"],
  },
  {
    name: "Work to take over",
    line: "What it could do for you",
    instruction:
      "Look at what I did since your last run: my issues and comments, my threads with you, and what changed in my projects and deals. Look for work that comes back in the same way and that you could do with the tools you have. If you find something, suggest one routine for it with suggest_routine, and tell me in one line why it would help. Never suggest what you suggested before. If you find nothing, say nothing.",
    kind: "weekdays",
    times: { at: ["17:00"] },
    needs: [],
  },
];

/** Its start, in the time zone of whoever adds it. A weekly one is for Friday. */
export function startOf({ kind, times }: Example, timeZone: string): When {
  const start = firstOf(kind, { day: "", timeZone });
  return start.on === "time"
    ? { ...start, times, ...(kind === "week" && { days: { week: ["friday"] } }) }
    : start;
}

const inWords = {
  mail: "a mail account",
  calendar: "a calendar",
} satisfies Record<Account, string>;

const named = (needs: Array<Account>) => needs.map((need) => inWords[need]).join(" and ") || null;

/** Which accounts this one needs, whether they are there or not. */
export const neededFor = ({ needs }: Pick<Example, "needs">) => named(needs);

/** The chosen tools that can be used now: their account is signed in and still offers them like that. */
export const workingTools = (
  chosen: ChosenTools,
  servers: ReadonlyArray<
    Pick<McpServer, "id" | "name"> & {
      accounts: ReadonlyArray<Pick<McpServer["accounts"][number], "status" | "tools">>;
    }
  >,
) =>
  servers.flatMap(({ id, name: server, accounts: [account] }) =>
    account?.status === "ready"
      ? chosen
          .filter(
            (tool) =>
              tool.serverId === id &&
              account.tools.some(
                ({ name, fingerprint }) => name === tool.name && fingerprint === tool.fingerprint,
              ),
          )
          .map(({ name }) => ({ name, server }))
      : [],
  );

/**
 * Which accounts this one needs that the agent does not have. Nobody says what a tool is for, so its
 * name and that of its server have to do.
 */
export function missingFor(
  { needs }: Pick<Example, "needs">,
  tools: ReadonlyArray<{ name: string; server: string }>,
): string | null {
  return named(
    needs.filter(
      (need) => !tools.some(({ name, server }) => accounts[need].test(`${server} ${name}`)),
    ),
  );
}
