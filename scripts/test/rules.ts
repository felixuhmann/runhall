import { spawnSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
const id = "probe-" + randomUUID();
const probes = [
  "import {connect} from '@company/db'",
  "import type {connect} from '@company/db'",
  "export {connect} from '@company/db'",
  "export const probe = import('@company/db')",
];
/** The end of the name decides the layer of a file in an area. */
const probesIn = ({ dir, role = "" }: { dir: string; role?: string }) =>
  probes.map((code, index) => ({ file: `${dir}/${index}-${id}${role}.ts`, code }));
const issues = "apps/api/src/modules/issues";
const allowed = [{ dir: issues, role: ".repository" }, { dir: "apps/api/src/database" }].flatMap(
  probesIn,
);
const forbidden = [
  ...[
    { dir: issues, role: ".routes" },
    { dir: issues, role: ".service" },
    { dir: issues, role: ".rules" },
    { dir: `${issues}/tools` },
    { dir: "apps/api/src/modules/tools" },
    { dir: "apps/api/src/app" },
    { dir: "apps/api/src/platform" },
    { dir: "apps/web/src" },
  ].flatMap(probesIn),
  // The two coding tools of the runner know nothing of each other.
  {
    file: "apps/runner/src/harnesses/codex/" + id + ".ts",
    code: "export { claude } from '../claude/index.ts'",
  },
];
const written: Array<string> = [];
try {
  for (const { file, code } of [...allowed, ...forbidden]) {
    writeFileSync(file, code, { flag: "wx" });
    written.push(file);
  }
  // The other formats leave out all but the first ten.
  const { stdout, stderr } = spawnSync("fallow", ["architecture", "--format", "json"], {
    encoding: "utf8",
  });
  const missed = forbidden.filter(({ file }) => !stdout.includes(file));
  const refused = allowed.filter(({ file }) => stdout.includes(file));
  if (missed.length > 0 || refused.length > 0) {
    throw new Error(JSON.stringify({ missed, refused }, null, 2) + stdout + stderr);
  }
} finally {
  for (const file of written) {
    unlinkSync(file);
  }
}
