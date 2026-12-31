import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const MIGRATION = "20261229102000_thread_words";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const url = databaseUrl("runhall_test_thread_words_" + process.pid);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, thread] = [randomUUID(), randomUUID(), randomUUID()];
const step = (...messages) => ({ messages });
const text = (value) => ({ type: "text", text: value });
const said = { by: mira, text: "Hurry" };

/** Every kind of event that a thread had before, and the words the search finds of it now. */
const events = [
  ["question", { ...said, delegateTo: null }, "Hurry"],
  [
    "step",
    step(
      {
        role: "assistant",
        content: [
          { type: "reasoning", text: "Thought" },
          text("Let me "),
          text("look."),
          { type: "tool-call", input: { query: "salaries" } },
        ],
      },
      { role: "tool", content: [{ type: "tool-result", output: { value: "secret" } }] },
    ),
    "Let me look.",
  ],
  ["result", { output: "secret" }, ""],
  ["message", { ...said, id: "m", delegateTo: null }, "Hurry"],
  ["continued", { by: mira, id: "c", text: null }, ""],
  ["step", step({ role: "assistant", content: "Because." }), "Because."],
  ["summary", { text: "So far", upTo: 2 }, ""],
  ["stopped", { text: "Bec" }, "Bec"],
  ["note", { ...said, id: "n", to: [mira] }, "Hurry"],
  [
    "decided",
    { by: mira, decision: { kind: "answer", answers: [{ question: "Which?", text: "May" }] } },
    "Which?\nMay",
  ],
  ["decided", { by: mira, decision: { kind: "decline", reason: "Too early" } }, "Too early"],
  ["decided", { by: mira, decision: { kind: "allow" } }, ""],
  ["task", { by: mira, for: mira, title: "Axles", text: "Check them" }, "Axles\n\nCheck them"],
];

const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES ('${mira}', 'Mira', 'mira@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "owner_id") VALUES ('${forma}', 'Forma', 'UTC', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id") VALUES ('${forma}', '${mira}', 'person', '${mira}');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES ('${forma}', '${mira}', 'admin');
  INSERT INTO "conversation" ("workspace_id", "id", "private_to", "started_by") VALUES ('${forma}', '${thread}', '${mira}', '${mira}');
  INSERT INTO "run" ("workspace_id", "id", "conversation_id", "for_id", "request_id") VALUES ('${forma}', '${thread}', '${thread}', '${mira}', '${thread}');
  INSERT INTO "event" ("workspace_id", "conversation_id", "run_id", "position", "kind", "content") VALUES
    ${events
      .map(
        ([kind, content], index) =>
          `('${forma}', '${thread}', '${thread}', ${index + 1}, '${kind}', '${JSON.stringify(content)}')`,
      )
      .join(",\n    ")};
  COMMIT;`;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${new URL(url).pathname.slice(1)}"`);
  const earlier = migrations.slice(0, migrations.indexOf(MIGRATION));
  await runSql(url, ...earlier.map(sqlOf), before, sqlOf(MIGRATION));
});
afterAll(() => dropDatabase(url));

it("finds what people and agents wrote before, and says that no agent wrote for them", async () => {
  const rows = await runSql(
    url,
    `SELECT "kind", "words", "content" ? 'for' AS "named" FROM "event" ORDER BY "position"`,
  );
  expect(rows).toEqual(
    events.map(([kind, , words]) => ({
      kind,
      words,
      named: ["question", "message", "note", "task"].includes(kind),
    })),
  );
});
