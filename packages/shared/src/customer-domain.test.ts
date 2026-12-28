import { expect, it } from "vite-plus/test";
import { domainOfEmails, domainOfWebsite, nameOfDomain } from "./customer-domain.ts";

it.each([
  ["https://www.northstar.example/about", "northstar.example"],
  ["https://portal.northstar.example", "portal.northstar.example"],
  ["https://www.linkedin.com/company/northstar", null],
  ["https://de.linkedin.com/company/northstar", null],
  ["http://localhost:3000", null],
])("recognizes the company of the website %s by %s", (website, domain) => {
  expect(domainOfWebsite(website)).toBe(domain);
});

it("recognizes a company by the first address that is not at a mail provider", () => {
  expect(domainOfEmails(["ren@gmail.com", "ren@Northstar.example", "ren@other.example"])).toBe(
    "northstar.example",
  );
  expect(domainOfEmails(["ren@gmail.com", "ren@web.de"])).toBeNull();
  expect(domainOfEmails([])).toBeNull();
});

it("names a company after its domain", () => {
  expect(nameOfDomain("northstar.example")).toBe("Northstar");
  expect(nameOfDomain("blue-harbor.co.uk")).toBe("Blue Harbor");
});
