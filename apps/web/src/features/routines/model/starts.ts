import { DAY_MINUTES, eventStart, isTimed } from "@company/shared";
import type {
  AskedField,
  ChangeStart,
  EventStart,
  Repeated,
  StartDays,
  Times,
  Weekday,
  When,
} from "@company/shared";

/** The kinds of starts that someone chooses from. */
export const startKinds = [
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "week", label: "Certain weekdays" },
  { value: "month", label: "Days of the month" },
  { value: "once", label: "Once" },
  { value: "event", label: "When something happens" },
  { value: "change", label: "When a tool shows something new" },
] as const;
export type StartKind = (typeof startKinds)[number]["value"];

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;
const WEEK = [...WEEKDAYS, "saturday", "sunday"] as const;

const daysOf = {
  daily: { week: [...WEEK] },
  weekdays: { week: [...WEEKDAYS] },
  week: { week: ["monday"] },
  month: { month: [1] },
} satisfies Record<string, Repeated["days"]>;

export function kindOf(start: When): StartKind {
  if (start.on !== "time") {
    return start.on;
  }
  const { days } = start;
  if ("month" in days) {
    return "month";
  }
  const has = (all: ReadonlyArray<Weekday>) =>
    new Set(days.week).size === all.length && all.every((day) => days.week.includes(day));
  if (has(WEEK)) {
    return "daily";
  }
  return has(WEEKDAYS) ? "weekdays" : "week";
}

const MORNING = "09:00";

/** A start of this kind to begin with. It keeps the times and the time zone that `from` has. */
export function firstOf(
  kind: StartKind,
  { day, timeZone, from }: { day: string; timeZone: string; from?: When },
): When {
  const zone = from && isTimed(from) ? from.timeZone : timeZone;
  const times = from?.on === "time" ? from.times : { at: [MORNING] };
  if (kind === "event") {
    return startOn("deal_added");
  }
  if (kind === "change") {
    return { on: "change", tool: "", name: "a tool", input: {}, every: 60 };
  }
  if (kind === "once") {
    const [time = MORNING] = "at" in times ? times.at : [times.from];
    return { on: "once", at: `${day}T${time}`, timeZone: zone };
  }
  return { on: "time", days: daysOf[kind], times, timeZone: zone };
}

const ofDeal = ["label", "owner"] as const;
const ofIssue = ["label", "project", "assignee"] as const;
/** What can narrow down each of the things that happen. */
const filtersOf = {
  deal_added: ["stage", ...ofDeal],
  deal_moved: ["stage", ...ofDeal],
  deal_won: ofDeal,
  deal_lost: ofDeal,
  issue_added: ["status", ...ofIssue],
  issue_moved: ["status", ...ofIssue],
  issue_labeled: ofIssue,
  comment_added: ["about", "project"],
  contact_added: ["owner"],
} as const satisfies Record<EventStart["event"], ReadonlyArray<string>>;
export const startEvents = eventStart.options.flatMap(({ shape: { event } }) =>
  "options" in event ? event.options : [...event.values],
);
export type StartFilter = (typeof filtersOf)[EventStart["event"]][number];
/** The value of each filter: a name with its ID, or a word. */
export type Filled = {
  [Filter in StartFilter]?: string | { id: string; name: string | null } | undefined;
};

/** Only an issue is in a project. */
const fits = (event: EventStart["event"], filter: StartFilter, { about }: Filled) =>
  event !== "comment_added" || filter !== "project" || about === undefined || about === "issue";

/** The filters that can narrow this down now. */
export const openFilters = (event: EventStart["event"], filled: Filled): Array<StartFilter> =>
  filtersOf[event].filter((filter) => fits(event, filter, filled));

/** Starts when this happens. What cannot narrow it down is left out. */
export function startOn(event: EventStart["event"], filled: Filled = {}): EventStart {
  const only: Filled = {};
  for (const filter of openFilters(event, filled)) {
    if (filled[filter] !== undefined) {
      only[filter] = filled[filter];
    }
  }
  return eventStart.parse({ on: "event", event, only });
}

type Value = ChangeStart["input"][string];

/** What a tool is asked, with this in place of what it was. Undefined asks nothing. */
export function askedWith(
  input: ChangeStart["input"],
  name: string,
  value: Value | undefined,
): ChangeStart["input"] {
  const { [name]: _, ...others } = input;
  return value === undefined ? others : { ...others, [name]: value };
}

/** What an agent wrote that the form has no field for. */
export const unaskedOf = (input: ChangeStart["input"], fields: Array<AskedField>) =>
  Object.fromEntries(
    Object.entries(input).filter(([name]) => !fields.some((field) => field.name === name)),
  );

/** The first sentence, because servers write whole pages for agents. */
export const aboutOf = ({ about }: AskedField) =>
  about.trim().split(/\n|(?<=[.!?])\s/u)[0] || undefined;

/** The steps to choose from, in minutes, for one that comes again and again. */
export const STEPS = [15, 20, 30, 60, 120, 180, 240, 360, 720];
/** For looks at a tool, which need no hours from and to. */
export const LOOK_STEPS = [...STEPS, DAY_MINUTES];
const EVENING = "18:00";

/** From set times to one that runs all through the day, and back. */
export function timesOf(times: Times): Times {
  if ("every" in times) {
    return { at: [times.from] };
  }
  const [first = MORNING] = times.at;
  return { every: 60, from: first < EVENING ? first : MORNING, to: EVENING };
}

/** A time to begin with beside another one. */
export function hourAfter(time = MORNING): string {
  const hour = (Number(time.slice(0, 2)) + 1) % 24;
  return `${String(hour).padStart(2, "0")}:${time.slice(3) || "00"}`;
}

/** The days that someone ticked, in the order of the calendar. */
export const daysFrom = (isMonth: boolean, chosen: Array<string>): StartDays =>
  isMonth
    ? {
        month: [
          ...chosen
            .flatMap((day) => (day === "last" ? [] : [Number(day)]))
            .toSorted((one, other) => one - other),
          ...(chosen.includes("last") ? (["last"] as const) : []),
        ],
      }
    : { week: WEEK.filter((day) => chosen.includes(day)) };
