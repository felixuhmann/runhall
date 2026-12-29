import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { json } from "node:stream/consumers";
import { zipSync } from "fflate";
import { z } from "zod";

/** In place of the list of LiteLLM, for a few models. In dollars for a token. */
const prices = Object.fromEntries(
  ["priced", "steps-2", "steps-4", "gpt-6.2-sol"].map((name) => [
    name,
    {
      litellm_provider: "openai",
      input_cost_per_token: 0.01,
      output_cost_per_token: 0.05,
      cache_read_input_token_cost: 0.001,
      cache_creation_input_token_cost: 0.0125,
      cache_creation_input_token_cost_above_1hr: 0.02,
    },
  ]),
);

/** Text or bytes by path. A path that ends with `*` stands for a file that can be executed. */
const files = z.record(z.string(), z.string());
type Files = Record<string, string | Uint8Array>;

/** As GitHub makes it: one folder around everything, and the commit as the comment of the zip. */
function archive(repo: string, commit: string, content: Files) {
  const zip = Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(content).map(([path, value]) => [
          `${repo}-${commit}/${path.replace(/\*$/u, "")}`,
          [
            Buffer.from(value),
            { os: 3, attrs: (path.endsWith("*") ? 0o10_0755 : 0o10_0644) << 16 },
          ],
        ]),
      ),
    ),
  );
  zip.writeUInt16LE(commit.length, zip.length - 2);
  return Buffer.concat([zip, Buffer.from(commit)]);
}

/**
 * Answers in place of codeload.github.com and raw.githubusercontent.com. `PUT /:owner/:repo/:branch` with files by path makes a
 * commit on that branch and returns it, so that a person or a browser test can move a branch.
 */
export async function startGitHub(port = 0) {
  const commits = new Map<string, Buffer>();
  const refs = new Map<string, string>();
  const requests: Array<string> = [];
  /** What the next downloads get instead of an archive. */
  const faults: Array<(response: ServerResponse) => void> = [];

  function push(repository: string, content: Files, branch = "main") {
    const commit = createHash("sha1")
      .update(repository + branch + requests.length + commits.size + JSON.stringify(content))
      .digest("hex");
    commits.set(
      `${repository}/${commit}`,
      archive(repository.split("/")[1] ?? "", commit, content),
    );
    refs.set(`${repository}/${branch}`, commit);
    if (branch === "main") {
      refs.set(`${repository}/HEAD`, commit);
    }
    return commit;
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const path = decodeURIComponent(request.url ?? "").slice(1);
    if (request.method === "PUT") {
      const [owner, repo, ...branch] = path.split("/");
      const commit = push(`${owner}/${repo}`, files.parse(await json(request)), branch.join("/"));
      response.end(commit + "\n");
      return;
    }
    if (path === "") {
      response.end("Repositories");
      return;
    }
    if (path.endsWith("/model_prices_and_context_window.json")) {
      response.end(JSON.stringify(prices));
      return;
    }
    requests.push(path);
    const fault = faults.shift();
    if (fault) {
      fault(response);
      return;
    }
    const [, repository = "", ref = ""] = /^([^/]+\/[^/]+)\/zip\/(.+)$/u.exec(path) ?? [];
    const found =
      commits.get(`${repository}/${ref}`) ??
      commits.get(`${repository}/${refs.get(`${repository}/${ref}`)}`);
    response.writeHead(found ? 200 : 404);
    response.end(found);
  }

  const server = createServer((request, response) => void handle(request, response));
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (typeof address !== "object" || !address) {
    throw new Error("The server has no port");
  }
  return {
    origin: "http://127.0.0.1:" + address.port,
    requests,
    faults,
    push,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] === import.meta.filename) {
  const { origin } = await startGitHub(Number(process.argv[2]));
  console.info("GitHub stand-in at " + origin);
}
