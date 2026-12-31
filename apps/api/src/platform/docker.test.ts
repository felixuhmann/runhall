import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vite-plus/test";
import { dockerClient } from "./docker.ts";

/** A Docker that refuses to remove the container with these words, and does all else. */
async function refusing(words: string) {
  const asked: Array<string> = [];
  const server = createServer(({ method, url }, answer) => {
    asked.push(`${method} ${url?.replace(/^\/v[\d.]+/u, "")}`);
    const isRefused = method === "DELETE" && url?.includes("/containers/");
    answer.writeHead(isRefused ? 409 : 200, { "content-type": "application/json" });
    answer.end(JSON.stringify(isRefused ? { message: words } : {}));
  });
  const socket = join(tmpdir(), randomUUID().slice(0, 8) + ".sock");
  server.listen(socket);
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
  });
  return { docker: dockerClient(socket), asked };
}

it("waits for a container that another worker removes, and then removes what it used", async () => {
  const { docker, asked } = await refusing("removal of container one is already in progress");
  await docker.removeAll("one");
  expect(asked).toEqual([
    "DELETE /containers/one?force=true",
    "POST /containers/one/wait?condition=removed",
    "DELETE /volumes/one",
    "DELETE /networks/one",
  ]);
});

it("goes no further when Docker refuses to remove a container for another reason", async () => {
  const { docker, asked } = await refusing("container one is paused");
  await expect(docker.removeAll("one")).rejects.toMatchObject({
    message: "Docker refused",
    code: "409 container one is paused",
  });
  expect(asked).toEqual(["DELETE /containers/one?force=true"]);
});
