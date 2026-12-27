import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const folder = fileURLToPath(new URL("..", import.meta.url));
/** Every checkout has its own, so that tests in one never remove what another one uses. */
const checkout = createHash("sha256").update(folder).digest("hex").slice(0, 12);

export const LABEL = { name: "runhall.test", value: checkout };
export const NETWORK = "runhall-test-" + checkout;
export const IMAGE = "runhall-computer-test:" + checkout;
/** The same files under another ID, as after an update. */
export const NEXT_IMAGE = IMAGE + "-next";

const run = (...options: Array<string>) =>
  execFileSync("docker", options, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();

export const dockerSocket = () =>
  process.env.DOCKER_SOCKET ??
  run("context", "inspect", "--format", "{{.Endpoints.docker.Host}}").replace("unix://", "");

function removeAll() {
  const label = "label=" + LABEL.name + "=" + LABEL.value;
  const found = (...list: Array<string>) =>
    run(...list, "--quiet", "--filter", label)
      .split("\n")
      .filter(Boolean);
  for (const id of found("ps", "--all")) {
    run("rm", "--force", id);
  }
  for (const id of found("volume", "ls")) {
    run("volume", "rm", id);
  }
  for (const id of found("network", "ls")) {
    run("network", "rm", id);
  }
}

/** Builds the image once for all test files and removes what they, or a killed run before them, left. */
export function setup() {
  removeAll();
  run("build", "--quiet", "--tag", IMAGE, folder);
  run("build", "--quiet", "--tag", NEXT_IMAGE, "--label", "runhall.next=1", folder);
  run("network", "create", "--label", LABEL.name + "=" + LABEL.value, NETWORK);
}

export function teardown() {
  removeAll();
  run("image", "rm", IMAGE, NEXT_IMAGE);
}
