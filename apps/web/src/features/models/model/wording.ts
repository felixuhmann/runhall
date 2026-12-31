import type { ModelFailure, Payer, HarnessName, ReadyHarness } from "@company/shared";

export function explainModel({ reason, status }: ModelFailure): string {
  switch (reason) {
    case "address_refused":
      return "Runhall does not connect to this address. Use a public one that starts with https://, or ask whoever runs this server to allow it.";
    case "unreachable":
      return "Nothing answered at this address.";
    case "key_refused":
      return "The endpoint refused the API key.";
    case "unknown_model":
      return "The endpoint does not offer this model. Check its name and the address.";
    case "no_tools":
      return "This model did not use the tool it was given. Agents need one that can.";
    case "no_answer":
      return "This model used a tool but did not answer with its result.";
    case "timed_out":
      return "This model took too long to answer.";
    case "endpoint_error":
      return status === 400
        ? "The endpoint refused this model with error 400. Check its name, and that it can use tools."
        : `The endpoint failed${status ? ` with error ${status}` : " while answering"}. Try again later.`;
  }
}

export const payers: Record<Payer, string> = {
  plan: "your plan",
  api_key: "your own API key",
  cloud: "your own cloud account",
};
export const payerText = (harness: HarnessName, pays: Payer) =>
  harness === "codex" ? "Using ChatGPT plan" : `Uses ${payers[pays]}`;
/** Why a coding tool that is ready has no models. Its computer asks again with each report. */
export const noModels = (harness: HarnessName) =>
  `${harness === "codex" ? "OpenAI did not say which models your plan has. It may be busy, or not take your plan here." : "It did not say which models it has."} Runhall asks again within 10 minutes.`;
/** Stands above the models of a coding tool: who pays, or why there are none. */
export const offerText = ({ harness, pays, models }: ReadyHarness) =>
  models.length > 0 ? payerText(harness, pays) : noModels(harness);
