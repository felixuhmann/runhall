import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright-core";

/** Playwright emulates focus even in background tabs. Release it and check in a world
 * where the page cannot replace document.hasFocus. */
async function hasFocus(page: Page) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await session.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const { frameTree } = await session.send("Page.getFrameTree");
    const { executionContextId } = await session.send("Page.createIsolatedWorld", {
      frameId: frameTree.frame.id,
    });
    const { result } = await session.send("Runtime.evaluate", {
      contextId: executionContextId,
      expression: "document.hasFocus()",
    });
    return result.value === true;
  } finally {
    await session.detach().catch(() => null);
  }
}

/** The page in front, and those that were too busy to say whether they are. */
export async function askForFocus(pages: Array<Page>) {
  const answers = await Promise.all(
    pages.map((page) => Promise.race([hasFocus(page).catch(() => false), sleep(1000, null)])),
  );
  return {
    focused: pages[answers.indexOf(true)],
    silent: pages.filter((_, index) => answers[index] === null),
  };
}
