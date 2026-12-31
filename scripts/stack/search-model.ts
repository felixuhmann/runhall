// Fetches the model for search, once for all checkouts of this machine, and prints its folder.
// Its files are data. They are pinned to one revision and refused if their SHA-256 differs.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";

const REPOSITORY = "https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m";
const REVISION = "44f0b8af0f487acd0ccf1a7cb7ae7a29a6dfc09c";
const FILES = [
  ["onnx/model.onnx", "d676a3d4f769e63de4bf6778068761eced1721f29b1b6909e94b3f9544e2edd3"],
  ["tokenizer.json", "8bd47075711f75a143d1b78e01a41cc65c1c591b00d3cfeffc23db07adce1392"],
  ["tokenizer_config.json", "2ee40d1066ac855e1ea38ac422dbe1f3ddf84c9d415e79272adce569668f3de4"],
] as const;

const isRight = (bytes: Uint8Array, sum: string) =>
  createHash("sha256").update(bytes).digest("hex") === sum;

export async function searchModel(
  folder = resolve(homedir(), ".cache/runhall/search-model", REVISION),
) {
  mkdirSync(folder, { recursive: true });
  for (const [path, sum] of FILES) {
    const file = resolve(folder, basename(path));
    if (existsSync(file) && isRight(readFileSync(file), sum)) {
      continue;
    }
    process.stderr.write("Fetching " + path + " of the model for search\n");
    const response = await fetch(REPOSITORY + "/resolve/" + REVISION + "/" + path);
    if (!response.ok) {
      throw new Error("Could not fetch " + path + ": " + response.status);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!isRight(bytes, sum)) {
      throw new Error("Refused " + path + ", because its SHA-256 is not the pinned one");
    }
    // Named last, so that another checkout never reads half of it.
    writeFileSync(file + "." + process.pid, bytes);
    renameSync(file + "." + process.pid, file);
  }
  return folder;
}

if (process.argv[1] === import.meta.filename) {
  process.stdout.write((await searchModel(process.argv[2])) + "\n");
}
