import { expect, it } from "vite-plus/test";
import type { Json } from "./answers.rules.ts";
import { identityOf, writtenBy } from "./written.rules.ts";

/** Which of these IDs the call made and which it only touched. The others it did not write. */
function its(call: { input: Json; answer: Json; made?: Array<string> }, ...ids: Array<string>) {
  const written = new Map(writtenBy("mail", call).map((one) => [one.identity, one.isMade]));
  const made = ids.filter((id) => written.get(identityOf("mail", id)) === true);
  const touched = ids.filter((id) => written.get(identityOf("mail", id)) === false);
  return { made, touched };
}

it("made what only the answer names, in data and in a sentence", () => {
  const input = { threadId: "t-10", body: "Thanks for the status of 2 invoices" };
  const both = { made: ["18c2f0a"], touched: ["t-10"] };
  for (const answer of [
    { id: "18c2f0a", threadId: "t-10" },
    '{"messageId":"18c2f0a","threadId":"t-10","status":"sent"}',
    "Email sent successfully with ID: 18c2f0a",
    "Sent. The message ID is `18c2f0a`.",
  ]) {
    expect(
      its({ input, answer }, "18c2f0a", "t-10", "status", "sent", "invoices", "Thanks"),
    ).toEqual(both);
  }
  const address = "https://git.example/issues/12";
  expect(its({ input: {}, answer: `Created ${address}.` }, address).made).toEqual([address]);
  expect(its({ input, answer: { text: "Done." }, made: ["c-1"] }, "c-1").made).toEqual(["c-1"]);
  expect(
    its({ input: { path: "a/plan.md", content: "x" }, answer: "ok" }, "a/plan.md").made,
  ).toEqual(["a/plan.md"]);
});

it("only touched what it was given, with everything that the answer says about it", () => {
  const labeled = { messageId: "m-1", addLabelIds: ["label-1"] };
  expect(
    its({ input: labeled, answer: { id: "m-1", threadId: "t-1" } }, "m-1", "t-1", "label-1"),
  ).toEqual({ made: [], touched: ["m-1", "t-1", "label-1"] });
  expect(its({ input: labeled, answer: { messageId: "m-1", threadId: "t-1" } }, "t-1")).toEqual({
    made: [],
    touched: ["t-1"],
  });
  const closed = { id: 99_887, number: 12, user: { id: 5 } };
  expect(its({ input: { issue_number: 12 }, answer: closed }, "99887", "12", "5").made).toEqual([]);
  // The tools of Runhall name an issue by its number or its key.
  expect(
    its({ input: { issue: "12" }, answer: { issue: { number: 12, key: "A-12" } } }, "A-12"),
  ).toEqual({ made: [], touched: ["A-12"] });
  const thread = { id: "t-1", messages: [{ id: "m-1" }, { id: "own-1" }] };
  expect(its({ input: { id: "t-1", text: "Yes" }, answer: thread }, "t-1", "own-1")).toEqual({
    made: ["own-1"],
    touched: ["t-1"],
  });
});

it("keeps each server apart, and no words", () => {
  const call = { input: { to: "ada@example.com" }, answer: { id: "7" } };
  const [one] = writtenBy("mail", { ...call, input: {} });
  const [other] = writtenBy("shop", { ...call, input: {} });
  expect(one?.identity).not.toBe(other?.identity);
  expect(JSON.stringify(writtenBy("mail", call))).not.toMatch(/ada|example/u);
});
