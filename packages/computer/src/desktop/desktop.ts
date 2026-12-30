import { once } from "node:events";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { askAsAgent, spawnAsAgent } from "../agent.ts";
import { isStopped } from "../commands/commands.ts";
import { SCREEN } from "../contract.ts";
import type { ScreenAction } from "../contract.ts";
import { owners } from "../browser/focus.ts";
import { currentDriver } from "../takeover/driver.ts";
import { Problem } from "../problem.ts";
import { createQueue } from "../queue.ts";

export const VNC_SOCKET = "/run/runhall/vnc.sock";
const PICTURE = "/run/runhall/screen.jpg";
/** scrot names the scaled copy itself. */
const CLOSE_UP = "/run/runhall/screen-thumb.jpg";

let desktop: Promise<void> | null = null;

/** Starts the screen with the first need for it. */
export const startDesktop = () => (desktop ??= start());

async function start() {
  // Left over after a stop, and Xvnc would refuse to start.
  rmSync("/tmp/.X1-lock", { force: true });
  rmSync("/tmp/.X11-unix/X1", { force: true });
  const screen = `Xvnc :1 -geometry ${SCREEN.width}x${SCREEN.height} -depth 24`;
  const socket = `-rfbport -1 -rfbunixpath ${VNC_SOCKET} -rfbunixmode 0600 -nolisten tcp`;
  const access = "-SecurityTypes None -AlwaysShared -AcceptSetDesktopSize=0 -UseBlacklist=0";
  spawnAsAgent([screen, socket, access, "-MaxCutText 262144"].join(" ").split(" ")).on(
    "exit",
    () => {
      console.error("The screen ended");
      process.exit(1);
    },
  );
  while (!existsSync(VNC_SOCKET) || !(await answers(["xdpyinfo"]))) {
    await sleep(20);
  }
  await askAsAgent(["setxkbmap", "us"]);
  await askAsAgent(["xset", "s", "off", "-dpms"]);
  const programs = "xfsettingsd & xfdesktop & xfce4-panel & exec xfwm4";
  spawnAsAgent(["dbus-run-session", "sh", "-c", programs]);
  // A window that opens before the window manager gets no keyboard.
  while (!(await askAsAgent(["xprop", "-root", "_NET_SUPPORTING_WM_CHECK"])).includes("#")) {
    await sleep(20);
  }
}

const answers = (program: Array<string>) =>
  askAsAgent(program).then(
    () => true,
    () => false,
  );

/** The screen has one mouse and one clipboard, so actions wait for each other. */
const inTurn = createQueue();

/** The run that used the mouse last. It keeps it for a minute, so that threads do not mix their clicks. */
let mouse = { run: "", until: 0 };

export function releaseMouse(run: string) {
  if (mouse.run === run) {
    mouse.until = 0;
  }
}

export function useScreen(run: string, action: ScreenAction, showTab: () => Promise<boolean>) {
  return inTurn(async () => {
    await startDesktop();
    if (isStopped(run) || currentDriver()) {
      throw new Problem("failed", "This action was stopped.");
    }
    if (action.action === "look") {
      return await takePicture(action.area);
    }
    if (mouse.run !== run && Date.now() < mouse.until) {
      throw new Problem(
        "busy",
        "Another thread is using the mouse. Use the browser tools, or try again in a minute.",
      );
    }
    if (owners.size) {
      // Playwright can report focus in a background tab after filling a field.
      const active = await askAsAgent([
        "sh",
        "-c",
        'xprop -id "$(xdotool getactivewindow)" WM_CLASS',
      ]);
      if (active.toLowerCase().includes("chromium") && !(await showTab())) {
        throw new Problem("busy", "A tab of another thread may be in front. Open your page again.");
      }
    }
    if (isStopped(run) || currentDriver()) {
      throw new Problem("failed", "This action was stopped.");
    }
    mouse = { run, until: Date.now() + 60_000 };
    await perform(action);
    await sleep(500);
    return await takePicture(null);
  });
}

const wheel = { up: 4, down: 5, left: 6, right: 7 };
const buttons = { left: 1, middle: 2, right: 3 };

const xdotool = (command: string) => askAsAgent(["xdotool", ...command.split(" ")]);

async function perform(action: Exclude<ScreenAction, { action: "look" }>) {
  switch (action.action) {
    case "click":
      return await xdotool(
        `mousemove ${action.x} ${action.y} click --repeat ${action.times} --delay 80 ${buttons[action.button]}`,
      );
    case "drag": {
      const middle = `${(action.x + action.toX) >> 1} ${(action.y + action.toY) >> 1}`;
      return await xdotool(
        `mousemove ${action.x} ${action.y} mousedown 1 sleep 0.1 mousemove ${middle} sleep 0.1 mousemove ${action.toX} ${action.toY} sleep 0.1 mouseup 1`,
      );
    }
    case "scroll":
      return await xdotool(
        `mousemove ${action.x} ${action.y} click --repeat ${action.steps} --delay 20 ${wheel[action.direction]}`,
      );
    case "press":
      return await xdotool("key " + action.keys);
    case "type":
      return await paste(action.text);
  }
}

/**
 * Pasting keeps accents and capitals, which typing key by key loses. Terminals read the first selection.
 * The text stays there, because a slow program may ask for it late.
 */
async function paste(text: string) {
  await copy(text);
  await xdotool("key shift+Insert");
}

/** A driver may have copied a password. */
export const clearClipboard = () => copy("");

const copy = (text: string) =>
  Promise.all(["primary", "clipboard"].map((selection) => copyTo(selection, text)));

async function copyTo(selection: string, text: string) {
  const program = spawnAsAgent(["xclip", "-i", "-selection", selection], {
    stdio: ["pipe", "ignore", "ignore"],
  });
  program.stdin?.end(text);
  await once(program, "exit");
}

async function takePicture(area: Extract<ScreenAction, { action: "look" }>["area"]) {
  const scrot = ["scrot", "--pointer", "--overwrite", "--quality", "70", "--file", PICTURE];
  if (!area) {
    await askAsAgent(scrot);
    return readFileSync(PICTURE);
  }
  const { x, y, width, height } = area;
  const region = [x, y, width, height].join(",");
  await askAsAgent([...scrot, "--autoselect", region, "--thumb", width * 2 + "x" + height * 2]);
  return readFileSync(CLOSE_UP);
}

/** Lets go of what a driver still held down when the takeover ended. */
export const releaseKeys = () =>
  xdotool("keyup shift keyup ctrl keyup alt keyup super mouseup 1 mouseup 2 mouseup 3");
