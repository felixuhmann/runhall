import { describe, expect, it } from "vite-plus/test";
import {
  dealListName,
  dealPath,
  dealViews,
  dealsPath,
  hasDealFilter,
  isBoardOf,
  readDealAddress,
  withoutDealFilters,
} from "./address.ts";
import type { DealAddress } from "./address.ts";
import { dealStartIn } from "./start.ts";

const usual: DealAddress = {
  view: "all",
  state: [],
  owner: [],
  stage: [],
  company: [],
  source: [],
  label: [],
  closes: [],
  closed: [],
  lostReason: [],
  followUp: [],
  fields: [],
  order: "closes",
  layout: "board",
  saved: null,
  edit: null,
};

describe("the address of deals", () => {
  it("leaves out what is usual, and brings the list along to a deal", () => {
    expect(dealsPath("w", usual)).toBe("/w/w/sales/deals");
    expect(dealPath("w", "portal", { ...usual, view: "mine", order: "value" })).toBe(
      "/w/w/sales/deals/portal?view=mine&order=value",
    );
  });

  it("shows won and lost deals in a table with a name of its own", () => {
    expect(dealListName(usual)).toBe("Deals");
    expect(dealListName({ ...usual, view: "mine" })).toBe("My deals");
    expect(dealListName({ ...usual, state: ["won"] })).toBe("Won deals");
    expect(dealListName({ ...usual, state: ["won", "lost"] })).toBe("Deals");
    expect(isBoardOf(usual)).toBe(true);
    expect(isBoardOf({ ...usual, state: ["open"] })).toBe(true);
    expect(isBoardOf({ ...usual, state: ["open", "lost"] })).toBe(false);
    expect(isBoardOf({ ...usual, closed: ["month"] })).toBe(false);
    expect(isBoardOf({ ...usual, lostReason: ["price"] })).toBe(false);
  });

  it("is a saved view by its ID alone until someone changes it", () => {
    const id = "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a";
    const written = readDealAddress("?view=mine&state=won&closed=quarter&order=value");
    const view = { id, name: "Our quarter", revision: 3, ...dealViews.keep(written) };
    const short = readDealAddress(`?saved=${id}&source=event`);
    const shown = dealViews.resolve(short, [view]) ?? usual;
    expect(shown).toEqual({ ...written, saved: id });
    expect(dealViews.resolve(short, [])).toBeNull();
    expect(dealsPath("w", shown)).toBe(`/w/w/sales/deals?saved=${id}`);
    expect(dealPath("w", "portal", shown)).toBe(`/w/w/sales/deals/portal?saved=${id}`);
    expect([dealListName(shown, view), dealListName(shown)]).toEqual(["Our quarter", "Saved view"]);

    const changed = { ...shown, ...dealViews.changeOf(shown, { closed: [] }, view) };
    expect(dealsPath("w", changed)).toBe(
      `/w/w/sales/deals?view=mine&state=won&order=value&saved=${id}&edit=3`,
    );
    expect(hasDealFilter(changed)).toBe(true);
    // My deals narrows a view like a filter.
    const wide = { ...changed, ...withoutDealFilters(changed) };
    expect([wide.view, hasDealFilter(wide)]).toEqual(["all", false]);
  });

  it("drops an order and days that do not exist", () => {
    expect(
      readDealAddress("?order=loud&closed=month,week,2026-03-31..2026-03-01&closes=earlier,soon"),
    ).toMatchObject({ order: "closes", closed: ["month"], closes: ["earlier"] });
  });

  it("says what a deal starts with that is added there", () => {
    expect(dealStartIn(usual, "ana")).toEqual({
      ownerId: "ana",
      companyId: null,
      stageId: null,
      source: null,
      labelIds: [],
    });
    expect(
      dealStartIn(
        {
          ...usual,
          owner: ["sam"],
          company: ["northstar"],
          stage: ["lead", "proposal"],
          source: ["none"],
          label: ["eu"],
        },
        "ana",
      ),
    ).toEqual({
      ownerId: "sam",
      companyId: "northstar",
      stageId: null,
      source: null,
      labelIds: ["eu"],
    });
    expect(dealStartIn({ ...usual, owner: ["none"] }, "ana").ownerId).toBeNull();
    expect(dealStartIn({ ...usual, owner: ["none"], view: "mine" }, "ana").ownerId).toBe("ana");
  });
});
