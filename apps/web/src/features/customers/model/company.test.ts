import { describe, expect, it } from "vite-plus/test";
import {
  companyOfEmail,
  isCompanyAsSent,
  newCompany,
  shortAddress,
  typedAddress,
} from "./company.ts";
import { ana, companies } from "./customers.fixtures.ts";

describe("an address", () => {
  it("finds the company, or the name of a new one", () => {
    expect(companyOfEmail(" Ren@Northstar.example ", companies)).toEqual({ known: companies[0] });
    expect(companyOfEmail("ada@blue-heron.example", companies)).toEqual({ name: "Blue Heron" });
  });

  it("speaks of no company at a mail provider or while it is typed", () => {
    expect(companyOfEmail("ada@gmail.com", companies)).toBeNull();
    expect(companyOfEmail("ada@north", companies)).toBeNull();
  });

  it("may be typed without its beginning, and is shown without it", () => {
    expect(typedAddress("northstar.example/maps")).toBe("https://northstar.example/maps");
    expect(typedAddress("  ")).toBeNull();
    expect(shortAddress("https://www.northstar.example/")).toBe("northstar.example");
  });
});

it("knows a company again that an earlier try made", () => {
  const sent = {
    ...newCompany({ name: "Northstar", ownerId: ana.userId, labelIds: ["paid", "support"] }),
    id: "Northstar",
  };
  const labels = ["support", "paid"].map((id) => ({ id, name: id }));
  const made = { ...sent, owner: ana, labels };
  expect(isCompanyAsSent(made, sent)).toBe(true);
  expect(isCompanyAsSent(made, { ...sent, name: "North" })).toBe(false);
  expect(isCompanyAsSent(made, { ...sent, ownerId: null })).toBe(false);
  expect(isCompanyAsSent(made, { ...sent, labelIds: ["paid"] })).toBe(false);
  expect(isCompanyAsSent(made, { ...sent, relationship: "customer" })).toBe(false);
});
