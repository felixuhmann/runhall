import { expect, it } from "vite-plus/test";
import type { Json } from "./answers.rules.ts";
import { identityOf, writtenBy } from "./written.rules.ts";

interface Call {
  input: Json;
  answer: Json;
  made?: Array<string>;
}
/** Which of these IDs the call made. */
function madeOf(call: Call, ...ids: Array<string>) {
  const written = writtenBy("mail", call);
  return ids.filter((id) =>
    written.some(({ identity, isMade }) => isMade && identity === identityOf("mail", [id])),
  );
}

it("made the one thing that its answer names, in data and in a sentence", () => {
  const input = { threadId: "t-10", body: "Thanks for the status of 2 invoices" };
  for (const answer of [
    { id: "18c2f0a", threadId: "t-10" },
    { success: true, data: { id: "18c2f0a", labels: [{ id: "label-1" }] } },
    '{"messageId":"18c2f0a","threadId":"t-10","status":"sent"}',
    "Email sent successfully with ID: 18c2f0a",
    "Sent. The message ID is `18c2f0a`, the thread ID: t-10.",
  ]) {
    const others = ["t-10", "label-1", "status", "sent", "invoices", "Thanks"];
    expect(madeOf({ input, answer }, "18c2f0a", ...others)).toEqual(["18c2f0a"]);
  }
  const address = "https://git.example/issues/12";
  expect(madeOf({ input: {}, answer: `Created ${address}.` }, address)).toEqual([address]);
  expect(madeOf({ input, answer: { text: "Done." }, made: ["c-1"] }, "c-1")).toEqual(["c-1"]);
});

it("made nothing that it was given, or that its answer only shows", () => {
  const ids = ["m-1", "m-3", "own-1", "t-1", "99887766", "A-12", "contact-9"];
  const calls: Array<Call> = [
    { input: { messageId: "m-1" }, answer: { id: "m-1", threadId: "t-1" } },
    { input: { issue_number: 12 }, answer: { id: 99_887_766, number: 12, user: { id: 5 } } },
    // The tools of Runhall name an issue by its number or its key.
    { input: { issue: "12" }, answer: { issue: { number: 12, key: "A-12" } } },
    { input: { issue: "a-12" }, answer: { issue: { number: 12, key: "A-12" } } },
    { input: { id: "t-1" }, answer: { id: "t-1", messages: [{ id: "m-3" }, { id: "own-1" }] } },
    { input: { replyTo: "m-1" }, answer: { id: "t-1", messages: [{ id: "m-3" }] } },
    { input: { replyTo: "m-1" }, answer: { threadId: "t-1" } },
    { input: {}, answer: [{ id: "m-3" }] },
    { input: {}, answer: { message: { id: "own-1" }, latest: { id: "m-3" } } },
    { input: {}, answer: { messageId: "own-1", contactId: "contact-9" } },
    { input: {}, answer: "Sent with ID: own-1. Latest ID: m-3." },
  ];
  for (const call of calls) {
    expect(madeOf(call, ...ids)).toEqual([]);
  }
});

it("keeps each server apart, and no words", () => {
  const call = { input: { to: "ada@example.com" }, answer: { id: "mail-7" } };
  const [one, other] = ["mail", "shop"].map((server) =>
    writtenBy(server, call).map(({ identity }) => identity),
  );
  expect(one).toHaveLength(2);
  expect(one?.filter((identity) => other?.includes(identity))).toEqual([]);
  expect(JSON.stringify(writtenBy("mail", call))).not.toMatch(/ada|example|mail-7/u);
});
