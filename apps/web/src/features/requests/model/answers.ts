/** A typed answer can read like a choice on the way, so each says which it is. */
export interface Answer {
  text: string;
  isOwn: boolean;
}
/** What someone answered so far, and the question they are at. */
export interface AnswerDraft {
  at: number;
  answers: Array<Answer>;
}
export const noAnswers: AnswerDraft = { at: 0, answers: [] };
const unanswered: Answer = { text: "", isOwn: true };

/** The answer to the question they are at. */
export const currentAnswer = ({ at, answers }: AnswerDraft) => answers[at] ?? unanswered;

/** The draft with another answer to the question they are at. `count` is how many questions there are. */
export const withAnswer = (
  { at, answers }: AnswerDraft,
  answer: Answer,
  count: number,
): AnswerDraft => ({
  at,
  answers: Array.from({ length: count }, (_, index) =>
    index === at ? answer : (answers[index] ?? unanswered),
  ),
});

export const isComplete = ({ answers }: AnswerDraft, count: number) =>
  Array.from({ length: count }, (_, index) => answers[index]).every((it) => it?.text.trim());

/** The choice a key picks, or undefined. Keys never allow anything. */
export function choiceOf(
  {
    key,
    repeat,
    ctrlKey,
    metaKey,
    altKey,
  }: Pick<KeyboardEvent, "key" | "repeat" | "ctrlKey" | "metaKey" | "altKey">,
  choices: Array<string>,
): string | undefined {
  return repeat || ctrlKey || metaKey || altKey || !/^[1-4]$/u.test(key)
    ? undefined
    : choices[Number(key) - 1];
}
