/** What someone answered so far, and the question they are at. */
export interface AnswerDraft {
  at: number;
  /** A typed answer can read like a choice on the way, so each says which it is. */
  answers: Array<{ text: string; isOwn: boolean }>;
}
export const noAnswers: AnswerDraft = { at: 0, answers: [] };
