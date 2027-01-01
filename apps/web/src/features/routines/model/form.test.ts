import { routineChoices } from "@company/shared";
import type { ChangeStart, Repeated, Routine, When } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import {
  changedIn,
  choicesOf,
  inWords,
  newValues,
  thenOf,
  valuesOf,
  wordsAbout,
  wordsAboutStart,
} from "./form.ts";
import {
  aboutOf,
  askedWith,
  daysFrom,
  firstOf,
  kindOf,
  LOOK_STEPS,
  startOn,
  timesOf,
  unaskedOf,
} from "./starts.ts";

const VIENNA = "Europe/Vienna";
const values = newValues(VIENNA);
const now = new Date("2027-01-06T10:00Z");
const first = (kind: Parameters<typeof firstOf>[0], from?: When) =>
  firstOf(kind, { day: "2027-01-07", timeZone: VIENNA, ...(from && { from }) });
const repeated = (change: Partial<Repeated>): When => ({
  on: "time",
  days: { week: ["monday"] },
  times: { at: ["09:00"] },
  timeZone: VIENNA,
  ...change,
});
const mail: ChangeStart = {
  on: "change",
  tool: "read_mail",
  name: "Mail · read",
  input: { subject: "Invoice" },
  every: 30,
};
const label = { id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e11", name: "Bug" };

describe("starts", () => {
  it("keep their times and time zone from one kind to another", () => {
    const daily: When = {
      on: "time",
      days: { week: ["monday"] },
      times: { at: ["07:30", "12:00"] },
      timeZone: "Asia/Tokyo",
    };
    expect(first("month", daily)).toEqual({ ...daily, days: { month: [1] } });
    expect(first("once", daily)).toEqual({
      on: "once",
      at: "2027-01-07T07:30",
      timeZone: "Asia/Tokyo",
    });
    expect(first("weekdays", first("event"))).toMatchObject({ timeZone: VIENNA });
    expect(first("weekdays", mail)).toMatchObject({ timeZone: VIENNA });
  });

  it.each(["daily", "weekdays", "week", "month", "once", "event"] as const)("know %s", (kind) => {
    expect(kindOf(first(kind))).toBe(kind);
    expect(wordsAboutStart(first(kind))).toBeUndefined();
  });

  it("ask a tool only what someone filled in, and keep what the form has no field for", () => {
    const field = {
      name: "subject",
      title: "Subject",
      about: "Words of the subject. The server compares them like this.\nMore.",
      kind: "text" as const,
      choices: [],
      isRequired: true,
    };
    const input = { subject: "Invoice", labels: ["new"] };
    expect(askedWith(input, "subject", undefined)).toEqual({ labels: ["new"] });
    expect(askedWith(input, "subject", "Offer")).toEqual({ subject: "Offer", labels: ["new"] });
    expect(unaskedOf(input, [field])).toEqual({ labels: ["new"] });
    expect(aboutOf(field)).toBe("Words of the subject.");
    expect(aboutOf({ ...field, about: "" })).toBeUndefined();
  });

  it("say what their tool still needs", () => {
    const field = { title: "Subject", about: "", kind: "text" as const, choices: [] };
    const fields = [
      { ...field, name: "subject", isRequired: true },
      { ...field, name: "from", isRequired: false },
    ];
    const tools = [{ tool: "read_mail", name: "Mail · read", fields }];
    expect(wordsAboutStart(mail, tools)).toBeUndefined();
    expect(wordsAboutStart({ ...mail, input: {} }, tools)).toBe("Fill in Subject.");
  });

  it("have their days in the order of the calendar", () => {
    expect(daysFrom(true, ["last", "15", "2"])).toEqual({ month: [2, 15, "last"] });
    expect(daysFrom(false, ["sunday", "monday"])).toEqual({ week: ["monday", "sunday"] });
  });

  it("go from set times to a whole day and back", () => {
    expect(timesOf({ at: ["08:00"] })).toEqual({ every: 60, from: "08:00", to: "18:00" });
    expect(timesOf({ at: ["20:00"] })).toEqual({ every: 60, from: "09:00", to: "18:00" });
    expect(timesOf({ every: 60, from: "08:00", to: "18:00" })).toEqual({ at: ["08:00"] });
  });

  it("lose only the filters that another event does not have", () => {
    const filled = { stage: { id: label.id, name: "Won" }, label };
    expect(startOn("deal_won", filled).only).toEqual({ label });
    expect(startOn("comment_added", { about: "deal", project: label }).only).toEqual({
      about: "deal",
    });
    expect(startOn("comment_added", { about: "issue", project: label }).only).toEqual({
      about: "issue",
      project: label,
    });
  });
});

describe("what is wrong", () => {
  it("has the words of the API at each field", () => {
    expect(wordsAbout(values)).toEqual({ name: "Enter a name.", instruction: "Say what to do." });
    expect(wordsAbout({ runsLeft: "often" })).toEqual({
      runsLeft: "Give a number from 1 to 1000.",
    });
    expect(wordsAbout({ runsLeft: " " })).toEqual({});
  });

  it.each<[string, When]>([
    ["Choose what to look at.", first("change")],
    ["Choose a day.", repeated({ days: { week: [] } })],
    ["Choose a day.", repeated({ days: { month: [] } })],
    [
      "Leave at least 15 minutes between two starts.",
      repeated({ times: { at: ["09:00", "09:10"] } }),
    ],
    [
      "The last time has to be later than the first.",
      repeated({ times: { every: 60, from: "18:00", to: "08:00" } }),
    ],
    ["Write the time as 08:30, with 24 hours.", repeated({ times: { at: [""] } })],
    [
      "Give a day and a time, such as 2027-01-07T09:00.",
      { on: "once", at: "T09:00", timeZone: VIENNA },
    ],
  ])("says %s", (words, start) => {
    expect(wordsAboutStart(start)).toBe(words);
    expect(thenOf(null, { when: [start], runsLeft: "" }, VIENNA, now)).toBeNull();
  });

  const days = ["", "0001-01-01", "0002-02-02", "0202-12-31", "2027-01-07", "9999-12-31"];
  const clocks = ["", "00:00", "09:00", "23:59"];
  it.each<[string, Array<When>]>([
    [
      "a start that comes once",
      days.flatMap((day) =>
        clocks.flatMap((time) =>
          [VIENNA, "Pacific/Kiritimati", "Pacific/Pago_Pago"].map((timeZone) => ({
            on: "once" as const,
            at: `${day}T${time}`,
            timeZone,
          })),
        ),
      ),
    ],
    [
      "one that repeats",
      clocks.flatMap((time) => [
        repeated({ times: { at: [time] } }),
        repeated({ times: { at: [time, time] }, days: { month: [] } }),
        repeated({ times: { every: 60, from: time, to: "" }, days: { week: [] } }),
        repeated({ times: { every: 60, from: "18:00", to: time } }),
      ]),
    ],
  ])("never throws while someone fills in %s", (_, starts) => {
    for (const start of starts) {
      const when = [start];
      wordsAboutStart(start);
      wordsAbout({ ...values, when });
      for (const runsLeft of ["", "0", "-0", "often", "1e999", "1.5"]) {
        thenOf(null, { when, runsLeft }, VIENNA, now);
      }
      expect(inWords({ when }, { namesOf: () => "", computers: [] })).toMatch(/^When to run: /u);
      expect(changedIn(values, { when })).toHaveProperty("when");
    }
  });

  it("is a time that has passed", () => {
    const when: Array<When> = [{ on: "once", at: "2027-01-05T09:00", timeZone: VIENNA }];
    expect(thenOf(null, { when, runsLeft: "" }, VIENNA, now)).toMatchObject({
      problem: { field: "when" },
    });
  });
});

const sentence = (when: Array<When>, runsLeft = "") => {
  const then = thenOf(null, { when, runsLeft }, VIENNA, now);
  return then && "sentence" in then ? then.sentence : then;
};

describe("the sentence below the starts", () => {
  it("says what they mean and when it runs first", () => {
    expect(sentence(values.when)).toMatch(
      /^Weekdays at 09:00, Vienna time\. First run tomorrow, \d\d:\d\d\.$/u,
    );
    expect(sentence(values.when, "3")).toBe(sentence(values.when));
  });

  it("says that an event starts it too, or alone", () => {
    expect(sentence([first("event")])).toBe("When a deal is added.");
    expect(sentence([...values.when, first("event")])).toMatch(
      /It also runs each time that this happens\.$/u,
    );
  });

  it("says that two starts look at the same thing", () => {
    expect(sentence([mail, { ...mail, every: 60 }])).toEqual({
      problem: { field: "when", text: expect.stringContaining("look at the same thing") },
    });
  });

  it("says how often Runhall looks", () => {
    expect(kindOf(mail)).toBe("change");
    expect(sentence([mail])).toBe("When Mail · read shows something new, every 30 minutes.");
    const daily = Math.max(...LOOK_STEPS);
    expect(sentence([{ ...mail, every: daily }])).toBe(
      "When Mail · read shows something new, every day.",
    );
  });

  it("says whose time the first run has when a start has another one", () => {
    expect(sentence([repeated({ timeZone: "Asia/Tokyo" })])).toMatch(
      /Tokyo time\. First run .+ your time\.$/u,
    );
  });
});

const routine = (change: Partial<Routine>): Routine => ({
  ...choicesOf({ ...values, name: "Brief", instruction: "Look." }),
  id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e12",
  agent: { id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e13", name: "Cleo", face: "🦊" },
  isShared: true,
  state: "on",
  nextAt: "2027-01-07T08:00:00.000Z",
  pausedBecause: null,
  pausedBy: null,
  answersIn: null,
  trouble: [],
  last: null,
  revision: 1,
  computer: null,
  ranAt: null,
  cameAt: null,
  endsWithNext: false,
  owners: [{ id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e14", name: "Mira Klein" }],
  alsoHear: [],
  runs: [],
  ...change,
});

it("lets someone rename a routine that has no run left", () => {
  const finished = routine({ state: "finished", runsLeft: 0, nextAt: null });
  const renamed = { ...valuesOf(finished), name: "Report" };
  expect(thenOf(finished, renamed, VIENNA, now)).toMatchObject({
    sentence: expect.stringContaining("It stays finished."),
  });
  // Zero is still nothing that someone can ask for.
  expect(
    thenOf(routine({ runsLeft: 3 }), { ...renamed, runsLeft: "0" }, VIENNA, now),
  ).toMatchObject({ problem: { field: "runsLeft" } });
});

it("compares the number of runs and not how someone typed it", () => {
  const typed = { ...values, name: "Brief", instruction: "Look.", runsLeft: "03" };
  const made = routineChoices.parse(choicesOf(typed));
  expect(changedIn(valuesOf(routine({ runsLeft: made.runsLeft })), typed)).toEqual({});
  expect(changedIn({ ...typed, runsLeft: "3" }, { runsLeft: "4" })).toEqual({ runsLeft: "4" });
  expect(changedIn({ ...typed, runsLeft: "3" }, { runsLeft: "often" })).toHaveProperty("runsLeft");
  expect(changedIn({ ...typed, runsLeft: "0" }, { runsLeft: "" })).toHaveProperty("runsLeft");
});

it("knows what someone changed, and forgets what they changed back", () => {
  const known = { ...values, name: "Brief", alsoHear: ["ana", "jay"] };
  expect(changedIn(known, { name: "Brief ", alsoHear: ["jay", "ana"], runsLeft: "" })).toEqual({});
  expect(changedIn(known, { name: "Report", when: known.when })).toEqual({ name: "Report" });
});

it("takes what someone wrote into a message to the agent", () => {
  const written = { name: "Brief", when: values.when, runsLeft: "", alsoHear: ["ana"] };
  expect(inWords(written, { namesOf: () => "Ana Rivera", computers: [] })).toBe(
    [
      "Name: Brief",
      "When to run: Weekdays at 09:00, Europe/Vienna",
      "Number of runs: Until someone ends it",
      "Also hears about it: Ana Rivera",
    ].join("\n"),
  );
  expect(inWords({ when: [mail] }, { namesOf: () => "", computers: [] })).toBe(
    "When to run: When Mail · read shows something new, every 30 minutes, subject: Invoice",
  );
});

it("says the time zone of each start when they differ", () => {
  const when = [
    repeated({}),
    first("event"),
    repeated({ times: { at: ["16:00"] }, timeZone: "America/New_York" }),
  ];
  expect(inWords({ when }, { namesOf: () => "", computers: [] })).toBe(
    "When to run: Mondays at 09:00, Europe/Vienna · When a deal is added · Mondays at 16:00, America/New_York",
  );
  expect(sentence(when)).toContain(
    "Mondays at 09:00, Vienna time · When a deal is added · Mondays at 16:00, New York time.",
  );
});
