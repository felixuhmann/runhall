import { describe, expect, it } from "vite-plus/test";
import { isAsShown } from "./approvals.rules.ts";

const [ONE, TWO] = ["00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000b"];
const content = {
  kind: "questions" as const,
  questions: [{ question: "Which one?", choices: ["A", "B"] }],
};
const card = { title: "Write a page", content };

const planned = (readerIds: Array<string>) => ({ readers: { readerIds, roleIds: [] } });

describe("a card that a person decided about", () => {
  it("still stands while the call does what it shows", () => {
    expect(isAsShown(card, { ...card, plan: null })).toBe(true);
  });

  it("does not stand once its title or its content is another one", () => {
    expect(isAsShown({ ...card, title: "Write two pages" }, { ...card, plan: null })).toBe(false);
    const other = { ...content, questions: [{ question: "Which two?", choices: ["A", "B"] }] };
    expect(isAsShown({ ...card, content: other }, { ...card, plan: null })).toBe(false);
  });

  it("stands for the same readers in any order, and for nobody else", () => {
    const shown = { ...card, plan: planned([ONE, TWO]) };
    expect(isAsShown({ ...card, plan: planned([TWO, ONE]) }, shown)).toBe(true);
    expect(isAsShown({ ...card, plan: planned([ONE]) }, shown)).toBe(false);
    expect(isAsShown({ ...card, plan: { readers: null } }, shown)).toBe(false);
  });

  it("does not stand when a name on it means someone else by now", () => {
    const shown = { ...card, plan: { ids: [ONE] } };
    expect(isAsShown({ ...card, plan: { ids: [ONE] } }, shown)).toBe(true);
    expect(isAsShown({ ...card, plan: { ids: [TWO] } }, shown)).toBe(false);
    expect(isAsShown({ ...card, plan: { readers: null } }, shown)).toBe(false);
  });
});
