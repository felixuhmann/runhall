import { describe, expect, it } from "vite-plus/test";
import { choiceOf, currentAnswer, isComplete, noAnswers, withAnswer } from "./answers.ts";

const press = (key: string, more = {}) => ({
  key,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...more,
});

describe("the keys of a question", () => {
  it("pick a choice once, and only one that is there", () => {
    const choices = ["May", "June"];
    expect(choiceOf(press("2"), choices)).toBe("June");
    expect(choiceOf(press("3"), choices)).toBeUndefined();
    expect(choiceOf(press("Enter"), choices)).toBeUndefined();
    expect(choiceOf(press("1", { repeat: true }), choices)).toBeUndefined();
    expect(choiceOf(press("1", { metaKey: true }), choices)).toBeUndefined();
  });
});

describe("the answers on the way", () => {
  const board = { text: "The board", isOwn: false };
  const first = withAnswer(noAnswers, board, 2);

  it("belong to the question someone is at, and leave the others open", () => {
    expect(first).toEqual({ at: 0, answers: [board, { text: "", isOwn: true }] });
    expect(currentAnswer(first)).toEqual(board);
    expect(currentAnswer({ ...first, at: 1 })).toEqual({ text: "", isOwn: true });
  });

  it("are complete once every question has words", () => {
    expect(isComplete(noAnswers, 2)).toBe(false);
    expect(isComplete(first, 2)).toBe(false);
    const blank = withAnswer({ ...first, at: 1 }, { text: " ", isOwn: true }, 2);
    expect(isComplete(blank, 2)).toBe(false);
    const both = withAnswer({ ...first, at: 1 }, { text: "Salaries", isOwn: true }, 2);
    expect(both.answers[0]).toEqual(board);
    expect(isComplete(both, 2)).toBe(true);
  });
});
