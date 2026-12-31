import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { z } from "zod";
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

/** What nothing uses. The packages are entries, which fallow leaves out if nobody tells it. */
const unused = {
  file: "packages/shared/src/period.ts",
  code: "export const probe = 1",
};

/** Imports that a file which is there already may not get. */
const db = "export type { Transaction as Probe } from '@company/db'";
const { dead_code: known } = z
  .object({ dead_code: z.object({ boundary_violations: z.array(z.string()).default([]) }) })
  .parse(JSON.parse(readFileSync(".fallow-baseline.json", "utf8")));
// One that breaks a layer in a known way may not break it in another.
const [, listed] = known.boundary_violations[0]?.split(":") ?? [];
const added = [
  {
    file: "apps/api/src/index.ts",
    code: "export { allIssues as Probe } from './modules/issues/issues.service.ts'",
  },
  {
    file: "apps/api/src/worker.ts",
    code: "export { issueRecords as Probe } from './modules/issues/issues.repository.ts'",
  },
  {
    file: "apps/api/src/app/routes.ts",
    code: "export { issueRecords as Probe } from '../modules/issues/issues.repository.ts'",
  },
  ...(listed ? [{ file: listed, code: db }] : []),
];
const changed = [...added, unused].map((it) => ({ ...it, before: readFileSync(it.file, "utf8") }));

/** A folder that no feature has. */
const stray = { file: `${web}/${a}/helpers/${id}.ts`, code: "export const probe = 1" };

/** What the linter has to find. */
const unclean = [
  {
    // Only files with a look of their own may restyle a shadcn component.
    file: `${web}/components/common/${id}.tsx`,
    rule: "no-restyle",
    code: `import { Button } from "@/components/ui/button";

export function Probe() {
  return <Button className="bg-red-500">Probe</Button>;
}
`,
  },
  // A hook does not know who uses it, also in a feature that is not split yet.
  ...[a, "features/issues"].map((feature) => ({
    file: `${web}/${feature}/hooks/hook-${id}.ts`,
    rule: "no-restricted-imports",
    code: `export { target } from "@/${a}/components/target";\n`,
  })),
  // Only api/ asks the server, however the import is written.
  ...[
    { file: `${a}/components/alias`, from: "@/lib/api/call" },
    { file: `${a}/model/ending`, from: "@/lib/api/call.ts" },
    { file: "features/issues/components/unsplit", from: "@/lib/api/send-and-show.ts" },
    { file: "app/relative", from: "../lib/api/call.ts" },
    { file: "components/common/relative", from: "../../lib/api/call" },
    { file: "hooks/relative", from: "../lib/api/send-and-show.ts" },
    { file: "lib/beside", from: "./api/call.ts" },
    { file: "lib/format/shared", from: "../api/call.ts" },
  ].map(({ file, from }) => ({
    file: `${web}/${file}-${id}.ts`,
    rule: "no-restricted-imports",
    code: `export { ${from.includes("call") ? "call" : "sendAndShow"} } from "${from}";\n`,
  })),
];
/** What it leaves alone. */
const clean = [`${a}/api`, "lib/api"].map((folder) => ({
  file: `${web}/${folder}/asks-${id}.ts`,
  code: 'export { call } from "@/lib/api/call";\n',
}));

const written: Array<string> = [];
const run = (command: string, ...args: Array<string>) =>
  spawnSync(command, args, { encoding: "utf8", maxBuffer: 1e8 });
try {
  for (const feature of [a, b]) {
    for (const layer of layers) {
      mkdirSync(`${web}/${feature}/${layer}`, { recursive: true });
    }
  }
  for (const { file, code } of [...targets, ...allowed, ...forbidden, ...unclean, ...clean]) {
    writeFileSync(file, code, { flag: "wx" });
    written.push(file);
  }
  for (const { file, code, before } of changed) {
    writeFileSync(file, `${before}\n${code};\n`);
  }
  // The other formats leave out all but the first ten.
  const { stdout, stderr } = run(
    "fallow",
    "--only-analyses=dead-code,architecture",
    "--baseline",
    ".fallow-baseline.json",
    "--format",
    "json",
  );
  const findings = z.object({
    findings: z.array(z.object({ rule: z.string(), location: z.object({ path: z.string() }) })),
  });
  const { architecture, dead_code: dead } = z
    .object({ architecture: findings, dead_code: findings })
    .parse(JSON.parse(stdout));
  const found = new Set(architecture.findings.map(({ location }) => location.path));
  const missed = [...forbidden, ...added].filter(({ file }) => !found.has(file));
  const refused = allowed.filter(({ file }) => found.has(file));
  if (missed.length > 0 || refused.length > 0) {
    throw new Error(
      JSON.stringify({ missed: missed.map(({ file }) => file), refused }, null, 2) +
        stdout +
        stderr,
    );
  }
  if (
    !dead.findings.some(
      ({ rule, location }) => rule === "unused-export" && location.path === unused.file,
    )
  ) {
    throw new Error("An export that nobody uses passes:\n" + stdout + stderr);
  }
  mkdirSync(`${web}/${a}/helpers`);
  writeFileSync(stray.file, stray.code);
  const layered = run("node", "scripts/test/layers.ts");
  if (layered.status === 0 || !layered.stderr.includes(stray.file)) {
    throw new Error("A feature may have any folder:\n" + layered.stdout + layered.stderr);
  }
  const lint = run(
    "vp",
    "lint",
    "--format=unix",
    ...[...unclean, ...clean].map(({ file }) => file),
  );
  const lines = lint.stdout.split("\n");
  const passed = unclean.filter(
    ({ file, rule }) => !lines.some((line) => line.includes(file) && line.includes(rule)),
  );
  const wrong = clean.filter(({ file }) => lines.some((line) => line.includes(file)));
  if (wrong.length > 0) {
    throw new Error("The linter refuses what may ask the server:\n" + lint.stdout + lint.stderr);
  }
  if (passed.length > 0) {
    throw new Error(
      "The linter does not find:\n" +
        passed.map(({ file, rule }) => `${rule} in ${file}\n`).join("") +
        lint.stdout +
        lint.stderr,
    );
  }
} finally {
  for (const { file, before } of changed) {
    writeFileSync(file, before);
  }
  for (const file of written) {
    unlinkSync(file);
  }
  for (const feature of [a, b]) {
    rmSync(`${web}/${feature}`, { recursive: true, force: true });
  }
}
