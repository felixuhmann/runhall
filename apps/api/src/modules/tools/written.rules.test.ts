import { expect, it } from "vite-plus/test";
import type { Json } from "./answers.rules.ts";
import { identityOf, namesOf, writtenBy } from "./written.rules.ts";

interface Call {
  input: Json;
  answer: Json;
  made?: Array<string>;
}
/** Which of these IDs the call made. */
function madeOf(call: Call, ...ids: Array<string>) {
  const written = writtenBy("mail", call);
  return ids.filter((id) => written.includes(identityOf("mail", id)));
}
const twice = (value: object) => `${JSON.stringify(value)}\n${JSON.stringify(value, null, 2)}`;

it("made the one thing that its answer names, in data and in a sentence", () => {
  const input = { threadId: "t-10", body: "Thanks for the status of 2 invoices" };
  for (const answer of [
    { id: "18c2f0a", threadId: "t-10" },
    { success: true, data: { id: "18c2f0a", labels: ["label-1"], user: { id: "contact-9" } } },
    '{"messageId":"18c2f0a","threadId":"t-10","status":"sent"}',
    twice({ messageId: "18c2f0a", threadId: "t-10" }),
    "Email sent successfully with ID: 18c2f0a",
    "Sent. The message ID is `18c2f0a`, the thread ID: t-10.",
  ]) {
    const others = ["t-10", "label-1", "contact-9", "status", "sent", "invoices", "Thanks"];
    expect(madeOf({ input, answer }, "18c2f0a", ...others)).toEqual(["18c2f0a"]);
  }
  expect(madeOf({ input, answer: { text: "Done." }, made: ["c-1"] }, "c-1")).toEqual(["c-1"]);
});

it("made nothing that it was given, that its answer only shows, or that others stand in", () => {
  const ids = ["m-1", "m-3", "own-1", "t-1", "99887766", "A-12", "contact-9", "12"];
  const calls: Array<Call> = [
    { input: { messageId: "m-1" }, answer: { id: "m-1", threadId: "t-1" } },
    { input: { url: "https://mail.example/M-1", flag: true }, answer: { id: "m-1" } },
    { input: { issue_number: 12 }, answer: { id: 99_887_766, number: 12, user: { id: 5 } } },
    // The tools of Runhall name an issue by its number or its key.
    { input: { issue: "12" }, answer: { issue: { number: 12, key: "A-12" } } },
    { input: { issue: "a-12" }, answer: { issue: { number: 12, key: "A-12" } } },
    { input: { id: "t-1" }, answer: { id: "t-1", messages: [{ id: "m-3" }, { id: "own-1" }] } },
    { input: { replyTo: "m-1" }, answer: { id: "t-1", messages: [{ id: "m-3" }] } },
    { input: { replyTo: "m-1" }, answer: { threadId: "t-1" } },
    { input: { replyTo: "m-1" }, answer: { thread: { id: "t-1" } } },
    { input: {}, answer: twice({ id: "t-1", messages: [{ messageId: "m-3" }] }) },
    { input: {}, answer: [{ id: "m-3" }] },
    { input: {}, answer: { message: { id: "own-1" }, latest: { id: "m-3" } } },
    { input: {}, answer: { messageId: "own-1", contactId: "contact-9" } },
    { input: {}, answer: "Sent with ID: own-1. Latest ID: m-3." },
    // It began a conversation that has the ID of its first message.
    { input: {}, answer: { id: "t-1", threadId: "t-1" } },
    // An email and a contact of the same server can both have it.
    { input: {}, answer: { id: 12 } },
  ];
  for (const call of calls) {
    expect(madeOf(call, ...ids)).toEqual([]);
  }
});

it("knows an entry only by its own ID and those of everything in it", () => {
  expect(namesOf({ messageId: "m-1", threadId: "t-1", user: { id: "u-1" } })).toEqual(["m-1"]);
  expect(namesOf({ messageId: "m-1", senderId: "u-1" })).toEqual(["m-1", "u-1"]);
  expect(namesOf({ id: "m-1", latest: { id: "m-2" } })).toEqual(["m-1", "m-2"]);
  expect(namesOf({ id: "m-1", replies: [{ id: "m-2" }], labels: ["New"] })).toEqual(["m-1", "m-2"]);
  for (const entry of [
    { threadId: "t-1", text: "Hi" },
    { issue: "RUN-1", text: "Hi" },
    { threadId: "t-1", messages: [{ id: "m-1" }] },
    { id: "m-1", replies: [{ text: "Hi" }] },
    { text: "Hi" },
  ]) {
    expect(namesOf(entry)).toEqual([]);
  }
});

it("keeps each server apart, and no words", () => {
  const call = { input: { to: "ada@example.com" }, answer: { id: "mail-7" } };
  const [one, other] = [writtenBy("mail", call), writtenBy("shop", call)];
  expect([one, other]).toEqual([[expect.any(String)], [expect.any(String)]]);
  expect(one).not.toEqual(other);
  expect(JSON.stringify(one)).not.toMatch(/ada|example|mail-7/u);
});
