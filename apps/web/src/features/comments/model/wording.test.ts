import { describe, expect, it } from "vite-plus/test";
import { NO_MODEL } from "@/features/issues/model/wording";
import { explain } from "@/lib/api/explain";
import { Refusal } from "@/lib/api/refusal";
import { explainComment } from "./wording.ts";

describe("why a comment was not saved", () => {
  it("names the place that is in Trash", () => {
    expect(explainComment(new Refusal("not_found"), "deal")).toBe(
      "The deal is in Trash or the comment was deleted, so this was not saved. You can still copy your words.",
    );
  });

  it("asks to take out a name that nobody has any more", () => {
    expect(explainComment(new Refusal("invalid"), "issue")).toContain("Take out the name");
  });

  it("says that the agent has no model", () => {
    expect(explainComment(new Refusal("model_removed"), "issue")).toBe(NO_MODEL);
  });

  it("explains everything else as anywhere", () => {
    const lost = new TypeError("Failed to fetch");
    expect(explainComment(lost, "issue")).toBe(explain(lost));
  });
});
