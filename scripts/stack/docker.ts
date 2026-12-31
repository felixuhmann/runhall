import { execFileSync } from "node:child_process";

/** Runs the Docker command and returns what it wrote. */
export const docker = (...options: Array<string>) =>
  execFileSync("docker", options, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();

/** The socket behind the Docker command, which is not at the same place on every system. */
export const dockerSocket = () =>
  docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}").replace("unix://", "");
