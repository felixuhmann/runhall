import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { LEAST_OF_BEST } from "../modules/search/search.rules.ts";
import type { Term } from "../modules/search/search.rules.ts";

/** What to look for: the words, and what the model for search made of the query. */
export interface Wanted {
  terms: Array<Term>;
  /** The query without what it leaves out. */
  said: string;
  meaning: Array<number>;
  /** Without it, a passage counts only if it has one of the words. */
  isReadable: boolean;
}

/**
 * How well a passage fits, from 0 to 1. Half is which of the words it has, where a rare word counts
 * more. The other half is how close its meaning is. The numbers were measured, see "Search" in
 * docs/architecture.
 */
const LEAST = 0.1;
/** The similarity of two texts that have nothing to do with each other, and of a very good match. */
const [FAR, NEAR] = [0.25, 0.6];
/** A word in the heading counts twice. From this rank on, more of the same word adds nothing. */
const WEIGHTS = Prisma.sql`'{0.5, 0.5, 1, 1}'::real[]`;
const FULL_RANK = 0.9;
const BEGINNING = 0.6;
/** What a passage gets on top when the whole query stands in it as written. */
const WRITTEN = 0.25;
/** How many similar words stand in for one that nobody wrote. */
const SIMILAR = 5;

/** A vector as PostgreSQL reads it, with the digits that it keeps. */
export const vector = (meaning: Array<number>) =>
  "[" + meaning.map((value) => value.toPrecision(5)).join() + "]";

type Owner =
  | "page_id"
  | "conversation_id"
  | "issue_id"
  | "project_id"
  | "company_id"
  | "contact_id"
  | "deal_id"
  | "routine_id";

/**
 * Common table expressions that end with `best`: the best passage of each page, thread, issue,
 * project, company, contact, deal or routine, with its `fit`. `seen` selects the IDs of those that whoever acts
 * can see, and only these are counted, so that the order says nothing about the others. `of` is the
 * column of the passage that names them.
 */
export const ranked = (
  { terms, said, meaning, isReadable }: Wanted,
  { seen, of }: { seen: Prisma.Sql; of: Owner },
) => {
  const owner = Prisma.raw(`p."${of}"`);
  /** The passages of `mine` that have `query` of `from`, where each match counts by its "factor". */
  const having = (from: Prisma.Sql) => Prisma.sql`
    SELECT "unit", mine."id", mine."owner", "word", "factor",
      "factor" * least(1, found."rank" / ${FULL_RANK}::float8) AS "rank"
    FROM (${from}) form CROSS JOIN LATERAL passages_with(${of}, ${WEIGHTS}, query) found JOIN mine ON mine."id" = found."id"`;
  return Prisma.sql`
  seen AS MATERIALIZED (${seen}),
  -- Every passage that whoever acts can see. Reading them takes the longest, so it happens once.
  mine AS MATERIALIZED (
    SELECT p."id", ${owner} AS "owner", greatest(0, least(1,
      (coalesce(-(p."meaning" <#> ${vector(meaning)}::halfvec), 0) - ${FAR}::float8) / ${NEAR - FAR}::float8
    )) AS "closeness"
    FROM "passage" p JOIN seen ON seen.id = ${owner}
    WHERE p."workspace_id" = scope_workspace() AND ${owner} IS NOT NULL
  ),
  typed AS MATERIALIZED (
    SELECT term.*, CASE WHEN "isQuoted" THEN ARRAY[as_written("word")] ELSE forms_of("word") END AS forms,
      CASE WHEN "isBeginning" THEN to_tsquery('simple', "word" || ':*') END AS beginning,
      NOT "isQuoted" AND (numnode(phraseto_tsquery('english', "word")) = 0
        OR numnode(phraseto_tsquery('german', "word")) = 0) AS "isCommon"
    FROM jsonb_to_recordset(${JSON.stringify(terms)}::jsonb)
      AS term("unit" int, "word" text, "isQuoted" bool, "isBeginning" bool, "isExcluded" bool)
    WHERE forms_of("word") IS NOT NULL
  ),
  -- Common words such as "the" count only when there are no others.
  term AS MATERIALIZED (
    SELECT * FROM typed WHERE NOT "isExcluded"
      AND (NOT "isCommon" OR (SELECT bool_and("isCommon") FROM typed WHERE NOT "isExcluded"))
  ),
  written AS MATERIALIZED (${having(Prisma.sql`
    SELECT "unit", "word", unnest(forms) AS query, 1::float8 AS "factor" FROM term
    UNION ALL SELECT "unit", "word", beginning, ${BEGINNING}::float8 FROM term WHERE "isBeginning"`)}
  ),
  -- A word that nobody wrote, such as one with a typo, stands for those that look like it.
  similar_words AS MATERIALIZED (
    SELECT *, dense_rank() OVER (PARTITION BY "unit" ORDER BY "factor" DESC, "word") AS "place" FROM (
      ${having(Prisma.sql`
    SELECT term."unit", other.word, unnest(forms_of(other.word)) AS query, other.alike::float8 AS "factor"
    FROM term CROSS JOIN LATERAL words_like(lower(regexp_replace(term."word", '[^[:alpha:]]+$', ''))) other
    WHERE term."word" ~ '^[[:alpha:]]{4,}[^[:alnum:]]*$' AND NOT "isQuoted"
      AND NOT EXISTS (SELECT 1 FROM written WHERE written."unit" = term."unit")`)}
    ) every_similar
  ),
  hit AS MATERIALIZED (
    SELECT "unit", "id", "owner", max("rank") AS "rank" FROM (
      SELECT "unit", "id", "owner", "rank" FROM written
      UNION ALL SELECT "unit", "id", "owner", "rank" FROM similar_words WHERE "place" <= ${SIMILAR}
    ) every_hit GROUP BY "unit", "id", "owner"
  ),
  -- The weights of BM25: a word in few pages says more.
  weight AS MATERIALIZED (
    SELECT "unit", ln(1 + ((SELECT count(*) FROM seen) - count(DISTINCT "owner") + 0.5)
      / (count(DISTINCT "owner") + 0.5))::float8 AS "weight"
    FROM (SELECT DISTINCT "unit" FROM term) every_unit LEFT JOIN hit USING ("unit") GROUP BY "unit"
  ),
  covered AS MATERIALIZED (
    SELECT "id", sum("rank" * "weight") / (SELECT sum("weight") FROM weight) AS "share"
    FROM hit JOIN weight USING ("unit") GROUP BY "id"
  ),
  -- Such as a name, a date or an amount.
  as_said AS MATERIALIZED (
    SELECT "id" FROM passages_with(${of}, ${WEIGHTS}, as_written(${said}))
  ),
  left_out AS MATERIALIZED (
    SELECT mine."owner" FROM typed CROSS JOIN unnest(forms) form CROSS JOIN LATERAL passages_with(${of}, ${WEIGHTS}, form) found
    JOIN mine ON mine."id" = found."id" WHERE "isExcluded"
    UNION SELECT seen.id FROM seen JOIN term ON "isQuoted"
      LEFT JOIN hit ON hit."unit" = term."unit" AND hit."owner" = seen.id WHERE hit."id" IS NULL
  ),
  fitting AS (
    SELECT mine.*, "share", round((coalesce("share", 0) / 2 + "closeness" / 2
      + CASE WHEN as_said."id" IS NULL THEN 0 ELSE ${WRITTEN}::float8 END)::numeric, 6)::float8 AS "fit"
    FROM mine LEFT JOIN covered USING ("id") LEFT JOIN as_said USING ("id")
  ),
  best AS MATERIALIZED (
    SELECT DISTINCT ON ("owner") "owner", "id" AS "passage", "fit" FROM fitting
    WHERE greatest("fit", "share") >= ${LEAST}::float8 AND (${isReadable} OR "share" > 0)
      AND NOT EXISTS (SELECT 1 FROM left_out WHERE left_out."owner" = fitting."owner")
    ORDER BY "owner", "fit" DESC, "id"
  ),
  looked_for AS MATERIALIZED (
    SELECT string_agg(regexp_replace(query::text, '<(-|\\d+)>', '|', 'g'), ' | ')::tsquery AS query FROM (
      SELECT unnest(forms || beginning) AS query FROM term
      UNION SELECT unnest(forms_of("word")) FROM (SELECT DISTINCT "word" FROM similar_words WHERE "place" <= ${SIMILAR}) other
    ) every_query
  )`;
};

/**
 * Runs a query with `ranked`. When many passages came since the database last counted them, it
 * would plan for a few and compare each with every other, which never ends.
 */
export async function rankedBy<T>(tx: Transaction, query: () => Promise<T>): Promise<T> {
  await tx.$executeRaw`SET LOCAL enable_nestloop = off`;
  const rows = await query();
  await tx.$executeRaw`SET LOCAL enable_nestloop = on`;
  return rows;
}

/**
 * Leaves out what fits far worse than the best of `from`, which has a `fit`. More than 1 does not
 * count here, so that a title with the whole query does not hide the pages that only mention it.
 */
export const closeToBest = (from: Prisma.Sql) =>
  Prisma.sql`"fit" >= (SELECT least(1, max("fit")) FROM ${from}) * ${LEAST_OF_BEST}::float8`;

/** The words of a passage `p` that were looked for, as they stand there, also similar ones. */
export const foundIn = Prisma.sql`ARRAY(
  SELECT DISTINCT token FROM ts_parse('default', translate(p."text", '/', ' '))
  WHERE tokid <> 12 AND words_in(token, 'C', 'D') @@ (SELECT query FROM looked_for)
)`;
