import { expect, it } from "vite-plus/test";
import { ended } from "../tools/wording.text.ts";
import { namingIn, peopleCalled } from "../workspaces/people-by-name.rules.ts";
import { filterCalled, labelsCalled } from "./filter-by-name.rules.ts";

it("finds people by their name or their first name, and nobody by an empty one", () => {
  const people = ["Sam", "Sam Fox", "Jay Park", "Jay Fox", "Ana  Rivera"].map((name) => ({ name }));
  const called = (name: string) => peopleCalled(people, name).map((person) => person.name);
  expect(called(" sam ")).toEqual(["Sam"]);
  expect(called("SAM FOX")).toEqual(["Sam Fox"]);
  expect(called("ana")).toEqual(["Ana  Rivera"]);
  expect(called("jay")).toEqual(["Jay Park", "Jay Fox"]);
  for (const nobody of ["Fox", "Ja", "Kim", "", "  "]) {
    expect(called(nobody)).toEqual([]);
  }
});

it("names people after an @, and says which name is not clear", () => {
  const people = ["Ana Rivera", "Ana", "Jay Park", "Jay Fox", "Zoé (Ext.)"].map((name) => ({
    userId: name,
    name,
  }));
  const read = (text: string) => namingIn(text, people);
  expect(read("@Ana, @ana rivera's and (@Zoé (Ext.)): done")).toEqual({
    body: "<person:Ana>, <person:Ana Rivera>'s and (<person:Zoé (Ext.)>): done",
    unclear: [],
  });
  expect(read("@zoé and @Jay Fox")).toEqual({
    body: "<person:Zoé (Ext.)> and <person:Jay Fox>",
    unclear: [],
  });
  expect(read("Ask @jay.").unclear).toEqual(["jay"]);
  for (const words of ["Ana", "me@ana.example", "@Anabel", "@types/node", "@ Ana", "@"]) {
    expect(read(words)).toEqual({ body: words, unclear: [] });
  }
});

const labels = ["Bug", "Überfällig"].map((name) => ({ id: name, name }));

it("finds labels by their name once, or says which there are", () => {
  expect(labelsCalled(labels, [" bug ", "BUG", "überfällig"])).toEqual(labels);
  expect(labelsCalled(labels, [])).toEqual([]);
  expect(labelsCalled(labels, ["Bug", ""])).toBe(
    "There is no label called “”. The labels are Bug and Überfällig. create_label makes a new one.",
  );
  const many = Array.from({ length: 60 }, (_, index) => ({ id: "", name: `L${index}` }));
  const why = labelsCalled(many, ["Bug"]);
  expect(why).toContain("The first 50 labels are L0, ");
  expect(why).not.toContain("L50");
});

const projects = [
  {
    id: "a1",
    name: "Mobile",
    status: "backlog" as const,
    leadId: null,
    companyId: null,
    milestones: [],
  },
];

const companies = [{ id: "c1", name: "Northstar" }];
const deals = new Map([
  ["d1", { id: "d1", name: "Portal", companyId: "c1", state: "open" as const }],
]);

it("reads the names in a filter, where one name can stand for several people", () => {
  const people = ["Jay Park", "Jay Fox", "Ana"].map((name) => ({ userId: name, name }));
  const agents = ["Cleo", "Cleo", "Scout"].map((name, index) => ({ id: `${name} ${index}`, name }));
  const read = (named: object, me: string | null = "Ana") =>
    filterCalled(named, { people, agents, labels, projects, deals, companies, me });
  const nothing = {
    status: [],
    priority: [],
    assignee: [],
    agent: [],
    label: [],
    project: [],
    deal: [],
    customer: [],
    due: [],
  };
  expect(read({})).toEqual(nothing);
  expect(read({ assignee: ["jay", " Me", "NONE"], label: ["bug", "None"] })).toEqual({
    ...nothing,
    assignee: ["Jay Park", "Jay Fox", "me", "none"],
    label: ["none", "Bug"],
  });
  expect(
    filterCalled(
      { label: ["none"] },
      { people, agents, labels: [{ id: "N", name: "None" }], projects, deals, companies, me: null },
    ),
  ).toEqual({ ...nothing, label: ["N"] });
  expect(read({ assignee: ["Kim"] })).toBe(
    "There is no person called “Kim”. The people are Jay Park, Jay Fox, and Ana.",
  );
  expect(read({ agent: ["cleo", " None"] })).toEqual({
    ...nothing,
    agent: ["Cleo 0", "Cleo 1", "none"],
  });
  expect(read({ agent: ["Ana"] })).toBe(
    "There is no agent called “Ana”. The agents are Cleo and Scout.",
  );
  expect(read({ label: ["Kim"] })).toContain("There is no label called “Kim”.");
  expect(read({ project: ["A1", "None"] })).toEqual({ ...nothing, project: ["a1", "none"] });
  expect(read({ project: ["Mobile"] })).toContain("There is no project with the ID “Mobile”.");
  expect(read({ deal: ["Any", "D1", "None"] })).toEqual({
    ...nothing,
    deal: ["any", "d1", "none"],
  });
  expect(read({ deal: ["Portal"] })).toContain("There is no deal with the ID “Portal”.");
  expect(read({ customer: ["C1", "None"] })).toEqual({ ...nothing, customer: ["c1", "none"] });
  expect(read({ customer: ["Northstar"] })).toContain(
    "There is no company with the ID “Northstar”.",
  );
  expect(read({ assignee: ["me"] }, null)).toContain("so “me” is nobody");
});

it("ends a sentence once", () => {
  expect(["Send it", "Send it.", "Sent?", "Wait…"].map(ended)).toEqual([
    "Send it.",
    "Send it.",
    "Sent?",
    "Wait…",
  ]);
});
