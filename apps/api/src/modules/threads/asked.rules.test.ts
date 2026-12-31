import type { Conversation } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import type { RunEvent } from "../runs/runs.schemas.ts";
import { isSameStart, isSameWords } from "./asked.rules.ts";

const JAY = "00000000-0000-4000-8000-000000000001";
const ANA = "00000000-0000-4000-8000-000000000002";
const BOT = "00000000-0000-4000-8000-000000000003";
const CLEO = "00000000-0000-4000-8000-000000000004";
const file = { id: "00000000-0000-4000-8000-00000000000f", name: "a.txt", size: 1 };
const toAna = { kind: "person", id: ANA } as const;
const toCleo = { kind: "agent", id: CLEO } as const;
const words = { by: JAY, for: null, files: [file], delegateTo: null, skills: [] };

const message = (delegateTo: string | null): RunEvent => ({
  kind: "message",
  content: { ...words, id: "1", text: "Go on", routineId: null, delegateTo },
});

describe("a thread that a browser begins again", () => {
  const asked = { agentId: BOT, shared: true, question: "Hello", files: [file.id] };
  const began = (event: Conversation["events"][number]) => ({
    events: [event],
    shared: true,
    agent: { id: BOT, name: "Bot", face: "", kind: "public" as const },
  });
  const question = began({ position: 1, kind: "question", text: "Hello", ...words });
  const note = began({
    position: 1,
    kind: "note",
    text: "Hello",
    by: JAY,
    for: null,
    files: [file],
    to: [ANA],
  });

  it("is the same one for the same words to the same agent", () => {
    expect(isSameStart(question, JAY, asked)).toBe(true);
    expect(isSameStart(note, JAY, { ...asked, mention: toAna })).toBe(true);
  });

  it("is another one when anything differs", () => {
    const others = [
      { ...asked, question: "Hi" },
      { ...asked, files: [] },
      { ...asked, shared: false },
      { ...asked, agentId: CLEO },
      { ...asked, mention: toCleo },
      { ...asked, mention: toAna },
    ];
    expect(others.map((other) => isSameStart(question, JAY, other))).not.toContain(true);
    expect(isSameStart(question, ANA, asked)).toBe(false);
    expect(isSameStart(note, JAY, asked)).toBe(false);
    expect(isSameStart({ ...question, events: [] }, JAY, asked)).toBe(false);
  });
});

describe("words that a browser sends again", () => {
  const said = { text: "Go on", files: [file.id] };
  it("are the same for the same agent", () => {
    expect(isSameWords(message(null), JAY, said)).toBe(true);
    expect(isSameWords(message(CLEO), JAY, { ...said, mention: toCleo })).toBe(true);
  });

  it("are others when anything differs", () => {
    expect(isSameWords(message(null), ANA, said)).toBe(false);
    expect(isSameWords(message(null), JAY, { ...said, text: null })).toBe(false);
    expect(isSameWords(message(null), JAY, { ...said, mention: toCleo })).toBe(false);
    expect(isSameWords(message(null), JAY, { ...said, mention: toAna })).toBe(false);
    expect(isSameWords(message(CLEO), JAY, said)).toBe(false);
  });

  it("are not those of an event without words", () => {
    const stopped: RunEvent = { kind: "stopped", content: { text: "Go on", command: null } };
    expect(isSameWords(stopped, JAY, said)).toBe(false);
  });
});
