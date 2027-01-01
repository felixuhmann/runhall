import { expect, it } from "vite-plus/test";
import { milestoneIn, readMilestone } from "./milestones.ts";

it("says what is wrong with each box", () => {
  expect(readMilestone({ name: " ", dueOn: "" })).toEqual({
    data: undefined,
    problems: { name: "Enter a name.", dueOn: "Choose a day." },
  });
  expect(readMilestone({ name: "Beta", dueOn: "2027-02-30" }).problems).toEqual({
    dueOn: "Choose a day.",
  });
  expect(readMilestone({ name: " Beta ", dueOn: "2027-01-05" })).toEqual({
    data: { name: "Beta", dueOn: "2027-01-05" },
    problems: {},
  });
});

it("knows how a milestone stands now, or that it is gone", () => {
  const beta = {
    id: "beta",
    name: "Beta",
    dueOn: "2027-01-05",
    isDone: false,
    progress: { done: 0, of: 2 },
  };
  expect(milestoneIn({ milestoneDetails: [beta] }, "beta")).toEqual({
    name: "Beta",
    dueOn: "2027-01-05",
  });
  expect(milestoneIn({ milestoneDetails: [beta] }, "launch")).toBeNull();
  expect(milestoneIn(undefined, "beta")).toBeNull();
});
