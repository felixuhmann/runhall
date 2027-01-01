import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { loginFilesIn } from "../../chatgpt/login.ts";
import { TOKEN_MS } from "../../chatgpt/tokens.ts";
import { keyIn, logIn, programIn } from "../../device/folder.ts";
import type { Host } from "../../system/host.ts";

/** As long as Claude Code lets a command run. */
export const COMMAND_MS = 10 * 60_000;

/** Where Codex keeps its sessions. It never sees the folder with the settings of the person. */
export const homeIn = (device: string) => resolve(device, "codex");

/** A value of a setting, as Codex reads it from the command line. */
function toml(value: Setting): string {
  if (Array.isArray(value)) {
    return `[${value.map((it) => toml(it)).join(",")}]`;
  }
  if (typeof value !== "object") {
    return JSON.stringify(value);
  }
  const pairs = Object.entries(value).map(([name, it]) => `${JSON.stringify(name)}=${toml(it)}`);
  return `{${pairs.join(",")}}`;
}
type Setting = string | number | boolean | Array<Setting> | { [name: string]: Setting };

/** Where Codex is. What npm installs only starts the program in a package beside it. */
function filesOf(program: string) {
  const { platform, arch } = process;
  try {
    const it = createRequire(program).resolve(`@openai/codex-${platform}-${arch}/package.json`);
    return dirname(it);
  } catch {
    return program;
  }
}

/** All that is different from the Codex that the person uses alone. */
const settingsFor = (
  host: Host,
  program: string,
  device: string,
  account: string,
): Record<string, Setting> => ({
  model_provider: "chatgpt_plan",
  "model_providers.chatgpt_plan": {
    name: "ChatGPT plan",
    base_url: host.chatGpt.api,
    wire_api: "responses",
    // The API takes no WebSocket with this sign-in.
    supports_websockets: false,
    // It would answer again in another way, and could run a call twice.
    request_max_retries: 0,
    stream_max_retries: 0,
    // With 0 it asks a second time only after OpenAI refused the token.
    auth: {
      command: host.node,
      args: [programIn(device), "token", device, randomUUID(), account],
      refresh_interval_ms: 0,
      // Codex stops the command after five seconds otherwise, also in the middle of a renewal.
      timeout_ms: TOKEN_MS,
    },
  },
  approval_policy: "on-request",
  approvals_reviewer: "user",
  default_permissions: "runhall",
  "permissions.runhall.filesystem": {
    ":minimal": "read",
    ":workspace_roots": { ".": "read" },
    // On Linux its sandbox starts Codex again from within.
    [filesOf(program)]: "read",
    // Codex lets everyone write here on a Mac.
    ...(host.platform === "macos" && { "/private/tmp": "deny", "/private/var/tmp": "deny" }),
    // Nothing that signs in, and nothing that could get it.
    ...Object.fromEntries(
      [
        programIn(device),
        keyIn(device),
        logIn(device),
        homeIn(device),
        ...loginFilesIn(device),
      ].map((path) => [path, "deny"]),
    ),
  },
  // A command names the files and the network that it needs, and the card shows them.
  "features.exec_permission_approvals": true,
  "features.request_permissions_tool": false,
  // What the person set up for themselves: commands of a shell, documents, skills, hooks and apps.
  allow_login_shell: false,
  "features.shell_snapshot": false,
  project_doc_max_bytes: 0,
  "skills.bundled.enabled": false,
  "features.hooks": false,
  "features.plugins": false,
  "features.apps": false,
  "features.memories": false,
  // Runhall has its own way to hand on work, to ask, and to go on later.
  "agents.enabled": false,
  "tools.experimental_request_user_input.enabled": false,
  "features.goals": false,
  "features.sleep_tool": false,
  // A command ends with its turn, and nobody can type into it.
  "features.unified_exec_tty": false,
  // Its model waits for its calls as that of Claude Code does, and not only for ten seconds.
  "features.code_mode.default_exec_yield_time_ms": COMMAND_MS,
  // OpenAI does not have it with this sign-in.
  "features.image_generation": false,
});

/** The same as arguments. They come before the command. */
export const settingArgs = (...of: Parameters<typeof settingsFor>) =>
  Object.entries(settingsFor(...of)).flatMap(([name, value]) => ["-c", `${name}=${toml(value)}`]);
