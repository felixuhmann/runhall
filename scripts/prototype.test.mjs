import { readFileSync } from "node:fs";
import { test, expect } from "vite-plus/test";

// Inspect the navigation markup without scanning the embedded screenshots in each match.
const walkthrough = readFileSync("design/Runhall.html", "utf8").replaceAll(
  /src="data:image\/webp;base64,[A-Za-z0-9+/=]+"/gu,
  'src=""',
);
const coverage = readFileSync("docs/PROTOTYPE.md", "utf8");
const catalog = readFileSync("docs/CATALOG.md", "utf8");
const screens = new Map();
const views = new Set();
for (const [, view, examples] of walkthrough.matchAll(
  /<section hidden data-view="(\d+)"[^>]*>([\s\S]*?)<\/section>/gu,
)) {
  expect(views.has(view)).toBe(false);
  views.add(view);
  for (const [, id, number, title, body] of examples.matchAll(
    /<template id="(s\d+)" aria-label="(\d+) +([^"]*)">([\s\S]*?)<\/template>/gu,
  )) {
    const links = [...body.matchAll(/href="#(s\d+)"/gu)].map((match) => match[1]);
    const actions = new Map(
      [...body.matchAll(/href="#(s\d+)" aria-label="→ ([^"]+)"/gu)].map(([, target, label]) => [
        label.replaceAll("&amp;", "&"),
        target,
      ]),
    );
    const delayed = body.match(/data-after="\d+" href="#(s\d+)"/u)?.[1];
    expect(screens.has(id)).toBe(false);
    const shortcuts = new Map(
      [...body.matchAll(/data-key="([^"]+)" href="#(s\d+)"/gu)].map(([, key, target]) => [
        key,
        target,
      ]),
    );
    screens.set(id, { view, number, title, links, actions, delayed, shortcuts });
  }
}

function destinations(text) {
  return [...text.matchAll(/\[(\d+) · [^\]]+\]\(\.\.\/design\/Runhall\.html#(s\d+)\)/gu)];
}

function follow(screen, ...labels) {
  for (const label of labels) {
    const target = screens.get(screen.actions.get(label));
    expect(target, screen.title + " → " + label).toBeDefined();
    screen = target;
  }
  return screen;
}

test("the graph and meetings table open records directly and keep secondary actions in menus", () => {
  const brain = follow(screens.get("s0"), "Company brain");
  const graph = follow(brain, "Graph view");
  const focus = follow(graph, "Billing v2");
  expect(follow(focus, "Reset view")).toBe(graph);
  expect(follow(focus, "Checkout retries")).toBe(follow(brain, "Issues", "Issue BIL-42"));
  expect(follow(brain, "Meetings")).toBe(follow(brain, "Notetaker"));
  expect(follow(brain, "Issue index")).toBe(follow(brain, "Issues", "Issues in company brain"));
  const meetings = follow(brain, "Notetaker");
  expect(follow(meetings, "New meeting").title).toContain("Live transcript");
  expect(meetings.actions.has("Add transcript")).toBe(false);
  expect(follow(meetings, "More actions", "Add transcript").title).toBe("Add a transcript");
  expect(follow(meetings, "Checkout retries review").title).toContain("BIL-42");
});

test("each issue mention starts a linked session for the selected agent", () => {
  const pickers = [...screens.values()].filter(({ title }) =>
    title.endsWith(" · Mention an agent"),
  );
  expect(pickers).toHaveLength(9);
  for (const picker of pickers) {
    const ref = picker.title.split(" · ")[0];
    const issue = follow(picker, "Cancel");
    expect(follow(issue, "Mention agent")).toBe(picker);
    expect(follow(issue, "Add comment", "Comment").actions.has("Open session")).toBe(false);
    for (const agent of ["Atlas", "June", "Cleo", "Otto"]) {
      const option = [...picker.actions.keys()].find((label) => label.startsWith(agent + " "));
      const linked = follow(picker, option, "Comment");
      const run = follow(linked, "Open session");
      expect(run.title).toBe(ref + " · " + agent + " · Working");
      expect(follow(run, "View result", "View issue")).toBe(linked);
    }
  }
});

test("a teammate sees the same snooze and can wake the thread for everyone", () => {
  const thread = follow(screens.get("s0"), "Chat with Cleo", "Northstar kickoff");
  const menu = follow(thread, "Manage Northstar kickoff");
  for (const action of ["Snooze for 1 hour", "Snooze until tomorrow", "Settle thread"]) {
    const state = follow(menu, action);
    const peer = follow(state, "View as Ana");
    expect(peer.title).toBe("Ana · Northstar kickoff · " + action);
    expect(follow(peer, "View as Mira")).toBe(state);
    const restore = action === "Settle thread" ? "Reopen" : "Wake now";
    expect(follow(state, restore)).toBe(thread);
    expect(follow(peer, restore, "Back to Mira")).toBe(thread);
  }
});

test("inbox rows and decision details lead back to the originating conversation", () => {
  const inbox = screens.get("s0");
  for (const [agent, action] of [
    ["Cleo", "Open draft"],
    ["Atlas", "View release choice"],
    ["June", "View decision"],
    ["Otto", "See the numbers"],
  ]) {
    const chat = follow(inbox, "Chat with " + agent);
    const origin = agent === "Cleo" ? "Open origin thread" : "Origin thread · " + agent;
    expect(follow(agent === "Cleo" ? inbox : follow(inbox, "Show queue"), origin)).toBe(chat);
    expect(follow(chat, action, "Open origin thread")).toBe(chat);
    expect(chat.actions.has("Settle thread")).toBe(false);
    expect(follow(chat, "Settle Main thread", "Reopen")).toBe(chat);
  }
});

test("hosted threads start shared and local threads require explicit sharing", () => {
  for (const agent of ["Cleo", "Atlas", "June", "Otto"]) {
    const setup = follow(screens.get("s0"), "Chat with " + agent, "New thread");
    const picker = follow(setup, "Thread environment");
    const cloud = follow(picker, "Runhall Cloud  ·  Workspace API");
    const laptop = follow(picker, "Mira’s MacBook  ·  Personal subscription");
    expect(laptop.actions.has("Start company thread")).toBe(false);
    const shared = follow(laptop, "Everyone at Forma Labs");
    expect(follow(shared, "Only me")).toBe(laptop);
    for (const form of [setup, cloud, shared]) {
      const company = follow(form, "Start company thread");
      const personal = follow(form, "Only me", "Start private thread");
      for (const thread of [company, personal]) {
        expect(thread.actions.has("Settle thread")).toBe(false);
        const row = thread.title.split(" · ")[1];
        const settled = follow(thread, "Settle " + row);
        expect(follow(settled, "Reopen")).toBe(thread);
        for (const state of [thread, settled]) {
          expect(follow(state, "Agent options", "Close")).toBe(state);
        }
      }
    }
    expect(follow(cloud, "Start company thread").title).toContain("Runhall Cloud");
    expect(follow(laptop, "Start private thread").title).toContain("Private on MacBook");
    const branch = follow(shared, "Start company thread");
    expect(branch.title).toContain("Mira’s MacBook");
    if (agent === "Cleo") {
      const peer = follow(branch, "View as Ana");
      expect(peer.title).toContain("Company server");
      expect(peer.actions.has("Thread environment")).toBe(false);
      expect(follow(peer, "Back to Mira")).toBe(branch);
      expect(follow(branch, "Settle Northstar kickoff", "View as Ana", "Reopen")).toBe(peer);
      expect(
        follow(branch, "Manage Northstar kickoff", "Snooze for 1 hour", "View as Ana", "Wake now"),
      ).toBe(peer);
    }
  }
});

test("the desktop app manages local harness access and all devices see workspace tools", () => {
  const connections = follow(screens.get("s0"), "Connections");
  expect(connections.actions.has("MCP gateway")).toBe(false);
  const catalog = follow(connections, "Browse workspace tools");
  const environments = follow(connections, "Execution environments");
  for (const host of ["Company server", "Runhall Cloud", "Mira’s MacBook"]) {
    expect(follow(environments, host, "View tools")).toBe(catalog);
  }
  const desktop = follow(environments, "Mira’s MacBook", "Open desktop app", "Local harnesses");
  expect([...desktop.actions.keys()].filter((label) => label !== "Device")).toEqual([
    "Codex",
    "Claude Code",
    "Gemini",
  ]);
  for (const client of ["Codex", "Claude Code", "Gemini"]) {
    const setup = follow(desktop, client);
    const connected = follow(setup, "Review access", "Enable integration");
    const log = follow(connected, client);
    expect(follow(log, "thread_start").title).toBe("BIL-42 · Atlas · Working");
    expect(follow(log, "Remove access", client)).toBe(setup);
  }
});

test("inbox shortcuts follow the focused draft and advance through the queue", () => {
  const inbox = screens.get("s0");
  expect(inbox.actions.has("Choose a release date for billing v2")).toBe(false);
  expect(follow(inbox, "Show queue", "Collapse queue")).toBe(inbox);
  expect(follow(inbox, "Hold Space to edit", "Use suggestion")).toBe(follow(inbox, "Change"));
  const revised = follow(inbox, "Suggest an edit", "Update draft");
  expect(follow(revised, "Show queue", "Collapse queue")).toBe(revised);
  expect(follow(revised, "Send")).toBe(follow(inbox, "Send"));
  for (const card of [inbox, revised]) {
    for (const [key, label] of [
      ["Tab", "Send"],
      ["Space", "Hold Space to edit"],
      ["e", "Change"],
      ["Meta+L", "Later"],
      ["ArrowDown", "Show queue"],
    ]) {
      expect(screens.get(card.shortcuts.get(key))).toBe(follow(card, label));
    }
  }
  expect(follow(inbox, "Change").shortcuts.has("Tab")).toBe(false);
  for (const card of [inbox, revised]) {
    expect(card.actions.has("Save draft")).toBe(false);
    expect(card.actions.has("Not this")).toBe(false);
    expect(card.shortcuts.has("Escape")).toBe(false);
    expect(card.shortcuts.has("Alt+Tab")).toBe(false);
    expect(follow(card, "Later", "Today at 14:00")).toBe(follow(inbox, "Later tab"));
  }
  const options = follow(inbox, "Inbox options");
  expect(options.actions.has("Already handled by Ana")).toBe(false);
  expect(follow(options, "Keyboard shortcuts", "Done")).toBe(inbox);
  expect(follow(options, "Inbox preferences", "Save changes")).toBe(inbox);
  expect(follow(inbox, "Later").title).toContain("return");
  expect(
    follow(
      inbox,
      "Send",
      "Move to Thursday",
      "Delegate to June",
      "Mark as read",
      "Restart preview",
    ),
  ).toBe(inbox);
});

test("teammates are filterable without duplicating membership or test plans in settings", () => {
  const home = screens.get("s0");
  const team = follow(home, "Teammates");
  expect(team.actions.has("Company agents")).toBe(false);
  const admins = follow(team, "Filter teammates", "Admins");
  expect(follow(admins, "Jay Liu")).toBe(follow(team, "Jay Liu"));
  expect(admins.actions.has("Mira Klein")).toBe(false);
  expect(follow(admins, "Clear filter")).toBe(team);
  const settings = follow(home, "Settings");
  for (const name of ["People and access", "Quality checks", "What gets remembered"]) {
    expect(settings.actions.has(name)).toBe(false);
  }
  const models = follow(settings, "Models and usage");
  for (const page of [settings, models]) {
    expect(page.actions.has("Data and privacy")).toBe(false);
    expect(page.actions.has("Hosting and backups")).toBe(false);
  }
  expect(follow(models, "General")).toBe(settings);
  const calendar = follow(home, "Connections", "Google Calendar");
  expect(follow(calendar, "Check my availability", "Cancel")).toBe(calendar);
});

test("skills have an editable configuration, agent access and version review", () => {
  const skills = follow(screens.get("s0"), "Connections", "Skills");
  const saved = follow(
    skills,
    "Meeting actions",
    "Edit instructions",
    "Choose agents",
    "Review changes",
    "Publish version 3",
  );
  expect(follow(saved, "Done")).toBe(skills);
});

test("device-specific automations and per-message model selection stay in context", () => {
  const inbox = screens.get("s0");
  const automations = follow(inbox, "Automations");
  const personal = follow(automations, "Filter by device", "Mira’s MacBook");
  expect(personal.actions.has("Launch digest")).toBe(true);
  expect(personal.actions.has("Warm lead follow-up")).toBe(false);
  const local = follow(
    automations,
    "New automation",
    "Automation device",
    "Mira’s MacBook   ·   Only me",
    "Preview workflow",
    "Open editor",
  );
  expect(follow(local, "Review leads", "Execution environment").title).toContain("MacBook");
  const thread = follow(inbox, "Chat with Cleo", "Northstar kickoff");
  expect(follow(thread, "Choose model", "GPT-5", "Choose model", "Default  ·  Agent setting")).toBe(
    thread,
  );
});

test("board cards, list rows and brain results open the same issue pages", () => {
  const boards = [...screens.values()].filter(({ title }) => title.startsWith("Issue board"));
  expect(boards).toHaveLength(4);
  for (const board of boards) {
    const list = screens.get(board.actions.get("List"));
    const brain = screens.get(board.actions.get("Issues in company brain"));
    expect(list.title).toMatch(/^Issue list/u);
    expect(brain.title).toMatch(/^Company brain · Issues/u);
    const cards = [...board.actions].filter(([label]) => /^Issue [A-Z]+-\d+$/u.test(label));
    expect(cards, board.title).toHaveLength(board.title.endsWith("Issue created") ? 9 : 8);
    for (const [label, target] of cards) {
      expect(list.actions.get(label), label).toBe(target);
      expect(brain.actions.get(label), label).toBe(target);
      const issue = screens.get(target);
      expect(issue.title.split(" · ")[0]).toBe(label.slice("Issue ".length));
      const answer = screens.get(issue.actions.get("Ask about this issue"));
      expect(answer.actions.get(label), label).toBe(target);
    }
  }
});

test("recording can pause and save the current transcript back to the originating issue", () => {
  const starts = [...screens.values()].filter(({ title }) =>
    /^Record meeting · [A-Z]+-\d+$/u.test(title),
  );
  expect(new Set(starts.map(({ title }) => title)).size).toBe(9);
  for (const start of starts) {
    const ref = start.title.split(" · ")[1];
    let id = start.actions.get("Start recording");
    for (const time of ["00:08", "00:13", "00:18"]) {
      const live = screens.get(id);
      expect(live.title).toBe("Live transcript · " + ref + " · " + time);
      const paused = screens.get(live.actions.get("Pause"));
      expect(paused.delayed).toBeUndefined();
      expect(paused.actions.get("Resume")).toBe(id);
      const savedId = live.actions.get("Stop & save");
      expect(paused.actions.get("Stop & save")).toBe(savedId);
      const saved = screens.get(savedId);
      expect(saved.title).toBe("Transcript · " + ref + " · " + time);
      const ticket = screens.get(saved.actions.get("Open " + ref));
      expect(ticket.title.startsWith(ref + " · ")).toBe(true);
      expect(ticket.actions.get("Open transcript")).toBe(savedId);
      if (time === "00:18") {
        const answer = screens.get(ticket.actions.get("Ask about this meeting"));
        expect(answer.actions.get("Open transcript")).toBe(savedId);
      }
      if (ref === "BIL-42") {
        expect(saved.actions.has("Open BIL-44")).toBe(time === "00:18");
      }
      id = live.delayed;
    }
    expect(id).toBeUndefined();
  }
});

test("alternate workspaces link only to local work or their account switcher", () => {
  const picker = screens.get(screens.get("s0").actions.get("Switch workspace"));
  expect(picker.title).toBe("Switch workspace · Forma Labs");
  for (const name of ["Personal", "Juniper", "Orbit Works", "Field notes"]) {
    const prefix = name + " · ";
    const local = [...screens.values()].filter(({ title }) => title.startsWith(prefix));
    expect(local.length).toBeGreaterThan(0);
    for (const screen of local) {
      if (name === "Personal" || name === "Field notes") {
        expect(screen.actions.has("Teammates")).toBe(false);
      }
      for (const id of screen.links) {
        const dest = screens.get(id).title;
        expect(
          dest.startsWith(prefix) || dest === "Switch workspace · " + name,
          screen.title + " → " + dest,
        ).toBe(true);
      }
    }
  }
  for (const name of ["Personal", "Juniper"]) {
    const inbox = screens.get(picker.actions.get("Open " + name));
    const projects = follow(inbox, "Projects");
    expect(follow(projects, "Studio booking", "Choose a studio date").title).toContain(name);
    expect(follow(projects, "Issues")).toBe(follow(inbox, "Issues"));
    const brain = screens.get(inbox.actions.get(name === "Personal" ? "Brain" : "Company brain"));
    const result = screens.get(brain.actions.get("Ask about the studio"));
    expect(result.title.startsWith(name + " · ")).toBe(true);
    expect(screens.get(result.actions.get("Switch workspace")).title).toBe(
      "Switch workspace · " + name,
    );
  }
});

test("the environment determines whether a run uses a personal subscription or the workspace API", () => {
  const chats = [...screens.values()].filter(({ actions }) => actions.has("Choose environment"));
  const agents = new Set();
  const alternateWorkspaces = new Set();
  for (const chat of chats) {
    const picker = screens.get(chat.actions.get("Choose environment"));
    if (/^(Personal|Juniper) · /u.test(picker.title)) {
      const [workspace, agent] = picker.title.split(" · ");
      alternateWorkspaces.add(workspace);
      const local = screens.get(picker.actions.get("Mira’s MacBook"));
      expect(local.title).toBe(workspace + " · " + agent + " · Execution on MacBook");
      expect(screens.get(local.actions.get("Run " + agent)).title).toBe(
        workspace + " · " + agent + " · Result on MacBook",
      );
      continue;
    }
    const name = picker.title.split(" · ")[0];
    agents.add(name);
    const laptop = screens.get(picker.actions.get("Mira’s MacBook"));
    expect(laptop.title).toBe(name + " · Mira’s MacBook · Personal plan");
    expect(laptop.actions.get("Company server")).toBe(chat.actions.get("Choose environment"));
    const cloud = screens.get(picker.actions.get("Runhall Cloud"));
    expect(cloud.title).toBe(name + " · Runhall Cloud · API");
    const offline = screens.get(picker.actions.get("Office Mac mini"));
    for (const environment of [picker, laptop, cloud, offline]) {
      expect(environment.actions.has("Company API key")).toBe(false);
      expect(environment.actions.has("My ChatGPT plan")).toBe(false);
    }
    expect(offline.actions.has(name)).toBe(false);
    expect(offline.actions.get("Use server")).toBe(chat.actions.get("Choose environment"));
    const personal = screens.get(laptop.actions.get(name));
    const result = personal.delayed ? screens.get(personal.delayed) : personal;
    expect(result.actions.has("Share to main thread")).toBe(true);
    expect(screens.get(cloud.actions.get(name)).actions.has("Open main thread")).toBe(true);
  }
  expect(agents).toEqual(new Set(["Run Cleo", "Run Atlas", "Run June", "Run Otto", "Run Sage"]));
  expect(alternateWorkspaces).toEqual(new Set(["Personal", "Juniper"]));
});

test("interrupted personal runs require an explicit choice before company billing", () => {
  const history = [...screens.values()].find(
    ({ title }) => title === "Execution environments · Run history",
  );
  for (const job of ["Follow up with Ren", "Summarize the retry logs"]) {
    const paused = screens.get(history.actions.get(job));
    expect(paused.delayed).toBeUndefined();
    expect(paused.actions.has("Start on company credits")).toBe(false);
    const review = screens.get(paused.actions.get("Review API cost"));
    expect(review.delayed).toBeUndefined();
    expect(review.actions.get("Keep waiting")).toBe(paused.actions.get("Keep waiting"));
    const resolved = screens.get(review.actions.get("Start on company credits"));
    expect(resolved.title).toMatch(/^Workspace run completed/u);
  }
});

test("the same view is reused when the issue, contact or agent changes", () => {
  for (const pattern of [
    /^Record meeting · [A-Z]+-\d+$/u,
    /^Transcript · [A-Z]+-\d+ · /u,
    /^(Cleo|Atlas|June|Otto) · Main thread$/u,
    /^(Ren Park|Lee Hart|Marta Chen|Noah Park)$/u,
    /^Run (Cleo|Atlas|June|Otto|Sage) · /u,
  ]) {
    const matches = [...screens.values()].filter(({ title }) => pattern.test(title));
    expect(matches.length).toBeGreaterThan(1);
    expect(new Set(matches.map(({ view }) => view)).size).toBe(1);
  }
});

test("every catalog story has prototype examples and every view is mapped", () => {
  const required = [...catalog.matchAll(/^- \[([A-Z]+-\d+) /gmu)].map((match) => match[1]);
  const mapped = [];
  const seen = new Set();
  for (const section of coverage.split(/^### /mu).slice(1)) {
    const id = section.split(" ")[0];
    mapped.push(id);
    const links = destinations(section);
    expect(links.length, id).toBeGreaterThan(0);
    for (const [, number, screen] of links) {
      expect(screens.get(screen)?.view, id).toBe(number);
      seen.add(number);
    }
  }
  expect(mapped).toEqual(required);
  expect(seen).toEqual(views);
});

test("every screen is reachable from the inbox or first-run wizard", () => {
  const reachable = new Set(["s0", "s57"]);
  expect(follow(screens.get("s57"), "Create workspace").title).toContain("Welcome");
  for (const id of reachable) {
    const screen = screens.get(id);
    expect(screen, id).toBeDefined();
    for (const next of screen.links) {
      reachable.add(next);
    }
  }
  expect(reachable).toEqual(new Set(screens.keys()));
});

test("the documented walkthroughs follow links between consecutive frames", () => {
  const tours = coverage.split("\n").filter((line) => line.startsWith("- **"));
  expect(tours.length).toBeGreaterThan(0);
  for (const line of tours) {
    const path = destinations(line).map(([, view, id]) => {
      expect(screens.get(id)?.view, line).toBe(view);
      return id;
    });
    expect(path.length).toBeGreaterThan(1);
    for (const [index, screen] of path.slice(1).entries()) {
      expect(screens.get(path[index]).links, line).toContain(screen);
    }
  }
});

test("every agent can be configured from both chat states", () => {
  const linksByNumber = new Map(
    [...screens.values()].map(({ number, links }) => [
      Number(number),
      links.map((id) => Number(screens.get(id).number)),
    ]),
  );
  for (const [chat, settings] of [
    [29, 45],
    [31, 48],
    [33, 51],
    [35, 54],
  ]) {
    for (const thread of [chat, chat + 1]) {
      const menu = thread + 8;
      expect(linksByNumber.get(thread)).toContain(menu);
      expect(linksByNumber.get(menu)).toContain(settings);
    }
    expect(linksByNumber.get(settings)).toContain(settings + 1);
    expect(linksByNumber.get(settings + 1)).toContain(settings + 2);
    expect(linksByNumber.get(settings + 2)).toContain(chat);
  }
});

test("the brain opens linked pages, scopes access and restores a trashed document", () => {
  const brain = follow(screens.get("s0"), "Company brain");
  expect(brain.title).toBe("Company brain · Home");
  expect(follow(brain, "Ask the brain", "Back to pages")).toBe(brain);
  const updated = follow(brain, "Edit page", "Save page");
  expect(follow(updated, "Refunds")).toBe(follow(brain, "New page", "Save page"));
  const doc = follow(brain, "Finance handbook");
  expect(follow(doc, "Invoicing", "Finance handbook")).toBe(doc);
  const restricted = follow(doc, "Access", "Selected readers");
  expect(restricted.title).toContain("Restricted");
  expect(follow(restricted, "Access", "Everyone at Forma Labs").title).toContain("Shared");
  const removed = follow(doc, "More actions", "Move to Trash");
  expect(removed.actions.has("Finance handbook")).toBe(false);
  expect(follow(removed, "Trash", "Restore", "Open page")).toBe(doc);
  for (const agent of ["Cleo", "Atlas", "June", "Otto"]) {
    const settings = [...screens.values()].find((screen) => screen.title === agent + " · settings");
    const broad = follow(settings, "Page access", "All permitted pages");
    expect(follow(broad, "Page access", "Selected pages")).toBe(settings);
    expect(follow(broad, "Save changes").title).toContain(agent);
  }
});

test("Notetaker matches the issue only after capture and preserves the paused transcript", () => {
  let live = follow(screens.get("s0"), "Notetaker", "New meeting");
  for (const time of ["00:08", "00:13", "00:18"]) {
    expect(live.title).toBe("Live transcript · New meeting · " + time);
    expect(live.actions.has("Open BIL-42")).toBe(false);
    const paused = follow(live, "Pause");
    expect(follow(paused, "Resume")).toBe(live);
    const saved = follow(paused, "Stop & save");
    expect(saved).toBe(follow(live, "Stop & save"));
    expect(follow(saved, "Open BIL-42").title).toContain("BIL-42");
    expect(saved.actions.has("Open BIL-44")).toBe(time === "00:18");
    live = screens.get(live.delayed);
  }
  expect(live).toBeUndefined();
});

test("projects connect the same records across customers, issues and the brain", () => {
  const home = screens.get("s0");
  const projects = follow(home, "Projects");
  expect(follow(home, "CRM", "Projects")).toBe(projects);
  expect(follow(home, "Company brain", "Projects")).toBe(projects);
  const customer = follow(home, "CRM", "Northstar");
  const project = follow(projects, "Northstar");
  expect(follow(project, "View customer")).toBe(customer);
  expect(follow(customer, "Northstar project")).toBe(project);
  expect(follow(home, "Issues", "Issue PIL-90", "Open project")).toBe(project);
  const linked = follow(project, "Link a page", "Finance handbook");
  expect(follow(linked, "Finance handbook")).toBe(
    follow(home, "Company brain", "Finance handbook"),
  );
  expect(follow(linked, "Remove link")).toBe(project);
  expect(follow(projects, "Billing v2", "Project issues", "Issue BIL-42")).toBe(
    follow(home, "Issues", "Issue BIL-42"),
  );
});

test("projects own their overview, resources, updates and project-scoped issues", () => {
  const home = screens.get("s0");
  const projects = follow(home, "Projects");
  const board = follow(home, "Issues");
  expect(projects.view).not.toBe(board.view);
  expect(follow(projects, "Issues")).toBe(board);
  expect(follow(board, "Projects")).toBe(projects);
  const billing = follow(projects, "At risk", "Billing v2");
  expect(follow(projects, "Billing v2")).toBe(billing);
  expect(follow(billing, "Resources", "Updates", "Overview")).toBe(billing);
  const list = follow(billing, "Project issues");
  expect(follow(list, "Open filtered board")).toBe(follow(board, "Filter", "Billing v2"));
  expect(list.actions.has("Issue PIL-90")).toBe(false);
  expect(follow(list, "Issue BIL-42", "Open project")).toBe(billing);
  const created = follow(projects, "New project", "Create project");
  expect(follow(created, "Projects", "Mobile launch")).toBe(created);
  expect(follow(projects, "My projects", "Northstar")).toBe(follow(projects, "Northstar"));
});

test("issues keep grouping and filters when switching between board and list", () => {
  const board = follow(screens.get("s0"), "Issues");
  const grouped = follow(board, "Group by", "Project");
  expect(grouped).not.toBe(board);
  expect(follow(grouped, "Group by", "Status")).toBe(board);
  expect(follow(grouped, "List", "Board")).toBe(grouped);
  expect(screens.get(grouped.shortcuts.get("Meta+B"))).toBe(follow(grouped, "List"));
  expect(screens.get(grouped.shortcuts.get("f"))).toBe(follow(grouped, "Filter"));
  for (const [label, expected] of [
    ["Northstar", ["PIL-90", "PIL-88", "PIL-89", "PIL-91", "PIL-92"]],
    ["Billing v2", ["BIL-42", "BIL-43"]],
    ["Growth", ["MKT-18"]],
    ["High priority", ["BIL-42", "PIL-91", "BIL-43"]],
    ["Assigned to me", ["PIL-90"]],
  ]) {
    const filtered = follow(grouped, "Filter", label);
    const list = follow(filtered, "List");
    expect(follow(list, "Board")).toBe(filtered);
    expect(follow(list, "Clear filter")).toBe(follow(grouped, "List"));
    for (const layout of [filtered, list]) {
      const shown = [...layout.actions.keys()].filter((name) => /^Issue [A-Z]+-\d+$/u.test(name));
      expect(new Set(shown)).toEqual(new Set(expected.map((ref) => "Issue " + ref)));
      for (const name of shown) {
        expect(follow(layout, name)).toBe(follow(board, name));
      }
    }
  }
});

test("issue priority and adjacent issue controls stay in the detail view", () => {
  const board = follow(screens.get("s0"), "Issues");
  const issue = follow(board, "Issue BIL-42");
  expect(follow(issue, "Change priority", "Medium").title).toContain("Medium priority");
  expect(follow(issue, "Next issue", "Previous issue")).toBe(issue);
  expect(screens.get(issue.shortcuts.get("ArrowDown"))).toBe(follow(issue, "Next issue"));
  expect(screens.get(issue.shortcuts.get("Escape"))).toBe(board);
  expect(follow(issue, "View project resources")).toBe(follow(issue, "Open project", "Resources"));
});
