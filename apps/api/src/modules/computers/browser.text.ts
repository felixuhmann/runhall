import type { PageAction } from "@company/computer";

/** How people name a page. */
export const siteOf = (url: string) => URL.parse(url)?.host || url.slice(0, 120);

const visits = {
  open: "Opened",
  read: "Read",
  click: "Clicked",
  select: "Selected an option",
  fill: "Filled a field",
  hover: "Moved the pointer",
  press: "Pressed a key",
};

/** The line in a thread that says what happened on a page. */
export const visitTitle = (action: PageAction["action"], url: string) =>
  visits[action] + " · " + siteOf(url);

/** What a card shows, each value under its name. */
export const fieldsOf = (values: Record<string, string>) => ({
  kind: "fields" as const,
  fields: Object.entries(values).map(([name, value]) => ({ name, value })),
});

/**
 * The tools that give back a picture, each with an input as a script writes it. The model sees the
 * picture with its next request.
 */
export const PICTURE_TOOLS: Record<string, string> = {
  browser_look: "{}",
  screen_look: "{ area: null }",
  screen_act: '{ action: "click", x: 640, y: 400 }',
};
