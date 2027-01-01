import { expect, it } from "vite-plus/test";
import { fieldsOf } from "./fields.rules.ts";

it("asks for words, numbers, a yes or no and a choice, and what is needed first", () => {
  const fields = fieldsOf({
    type: "object",
    properties: {
      max_results: { type: "integer" },
      includeSpam: { type: ["boolean", "null"], description: "Also spam" },
      query: { type: "string", title: "Search" },
      order: { enum: ["newest", "oldest"] },
      filters: { type: "array", items: { type: "object" } },
    },
    required: ["query"],
  });
  const plain = { about: "", choices: [], isRequired: false };
  expect(fields).toEqual([
    { ...plain, name: "query", title: "Search", kind: "text", isRequired: true },
    { ...plain, name: "max_results", title: "Max results", kind: "number" },
    { ...plain, name: "includeSpam", title: "Include spam", kind: "flag", about: "Also spam" },
    { ...plain, name: "order", title: "Order", kind: "choice", choices: ["newest", "oldest"] },
  ]);
});

it("has nothing to ask for a tool that takes nothing", () => {
  expect(fieldsOf({ type: "object" })).toEqual([]);
});

it("leaves a tool to its agent that needs more than a form can ask", () => {
  const properties = { filter: { type: "object" }, level: { enum: [1, 2] } };
  expect(fieldsOf({ properties })).toEqual([]);
  expect(fieldsOf({ properties, required: ["filter"] })).toBeNull();
  expect(fieldsOf({ properties, required: ["level"] })).toBeNull();
});
