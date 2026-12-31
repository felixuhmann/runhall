import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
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

// Two features of the web app that exist only while this runs, with one file in every layer.
const web = "apps/web/src";
const a = `features/${id}-a`;
const b = `features/${id}-b`;
const layers = ["screens", "components", "hooks", "parts", "api", "model"];
const targets = [a, b].flatMap((feature) =>
  layers.map((layer) => ({
    file: `${web}/${feature}/${layer}/target.ts`,
    code: "export const target = 1",
  })),
);
const importing = ([from, to]: [string, string], index: number) => ({
  file: `${web}/${from}/${index}-web-${id}.ts`,
  code: `export { target } from "@/${to}/target"`,
});
const mayImport: Array<[string, string]> = [
  [`${a}/screens`, `${b}/components`],
  [`${a}/components`, `${a}/hooks`],
  [`${a}/components`, `${b}/parts`],
  [`${a}/parts`, `${b}/parts`],
  [`${a}/parts`, `${b}/api`],
  [`${a}/api`, `${b}/model`],
  ["app", `${b}/screens`],
];
const mayNotImport: Array<[string, string]> = [
  [`${a}/components`, `${b}/components`],
  [`${a}/hooks`, `${b}/hooks`],
  [`${a}/parts`, `${a}/components`],
  [`${a}/api`, `${a}/parts`],
  [`${a}/model`, `${a}/api`],
  ["components/common", `${a}/parts`],
  ["hooks", `${a}/model`],
  ["lib", `${a}/model`],
];

const allowed = [
  ...[{ dir: issues, role: ".repository" }, { dir: "apps/api/src/database" }].flatMap(probesIn),
  ...mayImport.map(importing),
];
const forbidden = [
  ...[
    { dir: issues, role: ".routes" },
    { dir: issues, role: ".service" },
    { dir: issues, role: ".rules" },
    { dir: `${issues}/tools` },
    { dir: "apps/api/src/modules/tools" },
    { dir: "apps/api/src/app" },
    { dir: "apps/api/src/platform" },
    { dir: `${web}/lib` },
    { dir: `${web}/${a}/api` },
  ].flatMap(probesIn),
  ...mayNotImport.map(importing),
  // The two coding tools of the runner know nothing of each other.
  {
    file: "apps/runner/src/harnesses/codex/" + id + ".ts",
    code: "export { claude } from '../claude/index.ts'",
  },
];
const written: Array<string> = [];
try {
  for (const feature of [a, b]) {
    for (const layer of layers) {
      mkdirSync(`${web}/${feature}/${layer}`, { recursive: true });
    }
  }
  for (const { file, code } of [...targets, ...allowed, ...forbidden]) {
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
  for (const feature of [a, b]) {
    rmSync(`${web}/${feature}`, { recursive: true, force: true });
  }
}
