import { expect, it } from "vite-plus/test";
import { projectTarget } from "./project-contracts.ts";

const web = (url: string) => projectTarget.safeParse({ kind: "web", url, title: "Plan" });

it("keeps a web address as a browser writes it", () => {
  expect(web("  HTTPS://Example.com/plän ").data).toEqual({
    kind: "web",
    url: "https://example.com/pl%C3%A4n",
    title: "Plan",
  });
});

it.each(["", "example.com", "javascript:alert(1)", "file:///etc/hosts", "https://"])(
  "refuses %j as a web address",
  (url) => {
    expect(web(url).error?.issues[0]?.message).toBe("Enter an address that starts with https://.");
  },
);

it("refuses an address that grows past 2,000 characters", () => {
  expect(web(`https://example.com/${"ä".repeat(400)}`).success).toBe(false);
});
