import { existsSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { askAsAgent, spawnAsAgent } from "../agent.ts";
import { SCREEN } from "../contract.ts";

export const VNC_SOCKET = "/run/runhall/vnc.sock";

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
