import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Locator } from "@playwright/test";
import { endpoints, issuePriority } from "../packages/shared/src/index.ts";
import { addCompany, addDeal, addIssue, addProject, callApi, test, workspaceIn } from "./person.ts";

const ISSUES = 5000;
const AT_ONCE = 20;
const ROUNDS = 20;
const STATUSES = ["in_review", "in_progress", "todo", "backlog", "done"] as const;
/** So many issues have sub-issues. The rest are those. */
const PARENTS = 500;
const PROJECTS = 200;
const DEALS = 200;
const COMPANIES = 1000;
const EACH = ISSUES / STATUSES.length;
/** The issues of the first customer by name, which are those of its project. */
const OF_FIRST = 3 * Math.ceil(ISSUES / (4 * PROJECTS));

declare global {
  interface Window {
    firstRow: Promise<number>;
  }
}

/** Presses something and tells how long it took until the first group on the screen says `count`. */
const press = (target: Locator, layout: "List" | "Board", count: number) =>
  target.evaluate(
    (element: HTMLElement, wanted) =>
      new Promise<number>((resolve) => {
        const start = performance.now();
        element.click();
        const look = () => {
          const pressed = document.querySelector("[aria-label=Layout] [aria-pressed=true]");
          const group = document.querySelector("[data-group]");
          if (
            pressed?.textContent === wanted.layout &&
            group?.querySelector("h2 + span")?.textContent === String(wanted.count) &&
            group.querySelector("[data-issue]")
          ) {
            // The next task after a frame runs once that frame is painted.
            setTimeout(() => {
              resolve(performance.now() - start);
            });
          } else {
            requestAnimationFrame(look);
          }
        };
        requestAnimationFrame(look);
      }),
    { layout, count },
  );

/** Three of four issues are in a project. The others have a customer of their own, or a deal. */
const placeOf = (
  index: number,
  { projects, deals, companies }: Record<"projects" | "deals" | "companies", Array<string>>,
) => {
  const projectId = projects[Math.floor(index / 4) % PROJECTS];
  if (index % 4 && projectId) {
    return { assignment: { projectId, milestoneId: null } };
  }
  return index % 8
    ? { companyId: companies[index % COMPANIES] ?? null }
    : { dealId: deals[(index / 8) % DEALS] ?? null };
};

/** Does some work for each number, a few at a time. */
async function each(from: number, to: number, work: (index: number) => Promise<void>) {
  const indexes = Array.from({ length: to - from }, (_, index) => from + index).values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const index of indexes) {
        await work(index);
      }
    }),
  );
}

test("5,000 issues open, change their layout and group and are filtered in time", async ({
  solo: { page, workspace },
}) => {
  test.setTimeout(900_000);
  const workspaceId = workspaceIn(workspace);
  const { user } = await callApi(page, endpoints.me, {}, null);
  const labels = await Promise.all(
    ["Bug", "Feature", "Design"].map((name) =>
      callApi(page, endpoints.createLabel, { workspaceId }, { id: randomUUID(), name }),
    ),
  );
  const companies = Array.from({ length: COMPANIES }, () => randomUUID());
  const projects = Array.from({ length: PROJECTS }, () => randomUUID());
  const deals = Array.from({ length: DEALS }, () => randomUUID());
  await each(0, COMPANIES, async (index) => {
    await addCompany(page, workspace, { id: companies[index] ?? "", name: `Company ${index}` });
  });
  await each(0, PROJECTS, async (index) => {
    await addProject(page, workspace, {
      id: projects[index] ?? "",
      name: `Project ${index}`,
      companyId: companies[index * 2] ?? null,
    });
  });
  await each(0, DEALS, async (index) => {
    await addDeal(page, workspace, {
      id: deals[index] ?? "",
      name: `Deal ${index}`,
      companyId: companies[index * 2 + 1] ?? "",
    });
  });
  const add = async (index: number) => {
    const label = labels[index % 4];
    await addIssue(page, workspace, {
      title: `Issue ${index} of many, with a title as long as they usually are`,
      status: STATUSES[index % STATUSES.length] ?? "todo",
      priority: issuePriority.options[Math.floor(index / STATUSES.length) % 5] ?? "none",
      assigneeId: index % 2 ? user.id : null,
      labelIds: label ? [label.id] : [],
      ...placeOf(index, { projects, deals, companies }),
      parent: index < PARENTS ? null : (index % PARENTS) + 1,
    });
  };
  const relate = (side: "blocks" | "related", distance: number) => async (number: number) => {
    await callApi(
      page,
      endpoints.changeIssue,
      { workspaceId, number: String(number) },
      { property: "relation", side, other: number + distance, added: true, status: "todo" },
    );
  };
  await each(0, PARENTS, add);
  await each(PARENTS, ISSUES, add);
  // With the parents about 10,000 relations.
  await each(1, 2501, relate("blocks", 2500));
  await each(1, 3001, relate("related", 1));

  await page.addInitScript(() => {
    window.firstRow = new Promise((resolve) => {
      const look = () => {
        if (document.querySelector("[data-issue]")) {
          setTimeout(() => {
            resolve(performance.now());
          });
        } else {
          requestAnimationFrame(look);
        }
      };
      look();
    });
  });
  const times = { open: [], layout: [], filter: [], group: [] } as Record<
    "open" | "layout" | "filter" | "group",
    Array<number>
  >;
  const layout = (name: string) => page.getByRole("button", { name, exact: true });
  const regroup = async (name: string, count: number) => {
    await page.getByRole("button", { name: /^Group: /u }).click();
    return press(page.getByRole("menuitemradio", { name, exact: true }), "List", count);
  };
  const measure = async () => {
    await page.goto(`${workspace}/issues?view=all`);
    const open = await page.evaluate(() => window.firstRow);
    await expect(page.locator("[data-group] h2 + span").first()).toHaveText(String(EACH));
    const change = [
      await press(layout("Board"), "Board", EACH),
      await press(layout("List"), "List", EACH),
    ];
    await layout("Filter").click();
    await page.getByRole("menuitem", { name: "Priority" }).click();
    const filter = [
      await press(page.getByRole("menuitemcheckbox", { name: "High" }), "List", EACH / 5),
    ];
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    filter.push(await press(layout("Remove filter Priority"), "List", EACH));
    const group = [
      await regroup("Customer", OF_FIRST),
      await press(layout("Board"), "Board", OF_FIRST),
      await press(layout("List"), "List", OF_FIRST),
      await regroup("Status", EACH),
    ];
    return {
      open,
      layout: Math.max(...change),
      filter: Math.max(...filter),
      group: Math.max(...group),
    };
  };
  // Fills the caches.
  await measure();
  for (let round = 0; round < ROUNDS; round += 1) {
    const taken = await measure();
    times.open.push(taken.open);
    times.layout.push(taken.layout);
    times.filter.push(taken.filter);
    times.group.push(taken.group);
  }
  const sorted = Object.fromEntries(
    Object.entries(times).map(([name, all]) => [
      name,
      all.map(Math.round).toSorted((one, other) => one - other),
    ]),
  );
  const answer = async (since: string | null) => {
    const start = performance.now();
    const list = await callApi(page, endpoints.issues, { workspaceId }, { since });
    return { list, took: performance.now() - start };
  };
  const { list } = await answer(null);
  sorted.whole = [];
  sorted.poll = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    sorted.whole.push(Math.round((await answer(null)).took));
    sorted.poll.push(Math.round((await answer(list.cursor)).took));
  }
  sorted.kilobytes = [
    Math.round(JSON.stringify(list).length / 1024),
    Math.round(JSON.stringify((await answer(list.cursor)).list).length / 1024),
  ];
  // The numbers are what this test is for, also when it passes.
  // oxlint-disable-next-line no-console
  console.log(JSON.stringify(sorted));
  expect(sorted.open?.[ROUNDS - 2]).toBeLessThanOrEqual(1500);
  expect(sorted.layout?.[ROUNDS - 2]).toBeLessThanOrEqual(500);
  expect(sorted.filter?.[ROUNDS - 2]).toBeLessThanOrEqual(500);
  expect(sorted.group?.[ROUNDS - 2]).toBeLessThanOrEqual(500);
});
