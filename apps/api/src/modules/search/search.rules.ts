import type { SalesMatch } from "@company/shared";
import type { RunEvent } from "../runs/runs.schemas.ts";
import { replyOf } from "../runs/timeline.rules.ts";

/** A company, a contact or a deal that was found, and how well it fits. */
export type FoundSales = SalesMatch & { fit: number };

/** What fits less than this share of the best match is left out. */
export const LEAST_OF_BEST = 0.4;

/** One word of a query, or several in quotes that stand together. */
export interface Term {
  /** Terms with `or` between them share one. Finding any of them is enough. */
  unit: number;
  word: string;
  isQuoted: boolean;
  /** The last word, which someone may still be typing. */
  isBeginning: boolean;
  isExcluded: boolean;
}

/**
 * Reads a query the way people know it from other searches: "words together", `or` and `-without`.
 * `said` is what is left for the model that compares meanings.
 */
export function termsOf(query: string): { terms: Array<Term>; said: string } {
  const terms: Array<Term> = [];
  const said: Array<string> = [];
  let unit = 0;
  let isAlternative = false;
  const parts = [...query.matchAll(/(-?)"([^"]+)"|(-(?=\p{L}))?(\S+)/gu)];
  for (const [index, [, minusQuoted, quoted, minus, single = ""]] of parts.entries()) {
    const text = (quoted ?? single).replaceAll('"', "").trim();
    const isExcluded = Boolean(minusQuoted ?? minus);
    if (text.toLowerCase() === "or" && !quoted && terms.length > 0 && index < parts.length - 1) {
      isAlternative = true;
      continue;
    }
    if (!isExcluded) {
      said.push(text);
    }
    const isRepeated = terms.some((term) => term.word.toLowerCase() === text.toLowerCase());
    if (text && !isRepeated) {
      unit = isAlternative ? unit : unit + 1;
      terms.push({
        unit,
        word: text,
        isQuoted: quoted !== undefined,
        isBeginning:
          !quoted &&
          index === parts.length - 1 &&
          /^(?=.*\p{L})[\p{L}\p{N}]{2,}$/u.test(text) &&
          !isExcluded,
        isExcluded,
      });
    }
    isAlternative = false;
  }
  return { terms, said: said.join(" ") };
}

type Decision = Extract<RunEvent, { kind: "decided" }>["content"]["decision"];

function wordsOf(decision: Decision): string {
  if (decision.kind === "answer") {
    return decision.answers.map(({ question, text }) => `${question}\n${text}`).join("\n\n");
  }
  return decision.kind === "decline" ? (decision.reason ?? "") : "";
}

/**
 * What people and agents wrote, for the search and for agents that read a thread. Never what a tool
 * was asked or answered: that would find every page an agent ever read, and what it noted about a
 * person. A report stands in the thread it comes from.
 */
export function wordsIn({ kind, content }: RunEvent): string {
  switch (kind) {
    case "task":
      return `${content.title}\n\n${content.text}`;
    case "step":
      return replyOf(content.messages).text;
    case "question":
    case "message":
    case "note":
    case "stopped":
    case "copied":
      return content.text;
    case "continued":
      return content.text ?? "";
    case "decided":
      return wordsOf(content.decision);
    // Each run repeats the instruction.
    case "routine":
    case "sent":
    case "result":
    case "made":
    case "closed":
    case "results":
    case "summary":
    case "learned":
    case "undone":
    case "waited":
    case "spent":
    case "company":
      return "";
  }
}
