import type { MentionChoice } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addressedTo, isFor, offeredFor } from "./mentions.ts";

const person = (id: string, name: string): MentionChoice => ({
  kind: "person",
  id,
  name,
  email: id + "@forma.example",
});
const agent = (id: string, name: string): MentionChoice => ({
  kind: "agent",
  id,
  name,
  face: "✍️",
  job: "Writes",
});
const writer = agent("writer", "Writer");
const jay = agent("jay", "Jay");
const jayLee = person("2", "Jay Lee");
const namesake = person("3", "Jay Lee");
const everyone = [writer, jay, jayLee, namesake];

it("offers names with the typed letters, and full names that begin a longer text", () => {
  expect(offeredFor("@jay", everyone, writer.id)).toEqual([jay, jayLee, namesake]);
  expect(offeredFor("@Jay Lee Check the totals.", everyone, writer.id)).toEqual([jayLee, namesake]);
  expect(offeredFor("@Jay Lee\nCheck the totals.", everyone, writer.id)).toHaveLength(2);
  expect(offeredFor("@Jay Leeds is a town.", everyone, writer.id)).toEqual([jay]);
  expect(offeredFor("@Jaya Check the totals.", everyone, writer.id)).toEqual([]);
});

it("does not offer someone else for the full name of the agent that has the chat", () => {
  expect(offeredFor("@Writer Hello", everyone, writer.id)).toEqual([]);
  expect(offeredFor("@Jay Lee Hello", [jay, agent("lee", "Jay Lee")], "lee")).toEqual([]);
});

it("keeps what stood after the name, and who it is for as long as the name stands there", () => {
  expect(addressedTo(jayLee, "@ja")).toBe("@Jay Lee ");
  expect(addressedTo(jayLee, "@Jay Lee Check the totals.")).toBe("@Jay Lee Check the totals.");
  expect(isFor("@Jay Lee Hello", jayLee, true)).toBe(true);
  expect(isFor("@Jay Leeds Hello", jayLee, true)).toBe(false);
  expect(isFor("@Jay Lee Hello", jayLee, false)).toBe(false);
  expect(isFor("@Writer Hello", writer, false)).toBe(true);
});
