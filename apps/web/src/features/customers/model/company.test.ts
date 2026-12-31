import { describe, expect, it } from "vite-plus/test";
import { companyOfEmail, shortAddress, typedAddress } from "./company.ts";
import { companies } from "./customers.fixtures.ts";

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
