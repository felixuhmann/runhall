import { Prisma } from "@company/db";
import { HIT } from "../domain/page.ts";

/** How many characters one snippet is chosen from. */
const PART = 10_000;

/** Codes as written or English word forms, like the columns that hold what can be found. */
export const queryOf = (words: string) =>
  Prisma.sql`(websearch_to_tsquery('simple', ${words}) || websearch_to_tsquery('english', ${words}))`;

/**
 * The words around the hits. They come from the best part of the text, because marking hits gets
 * much slower as a text gets longer. Leaves out the Markdown of links, headings, bold text and code.
 */
export const snippetOf = (text: Prisma.Sql, query: Prisma.Sql) => Prisma.sql`(
  SELECT ts_headline(
    'english',
    regexp_replace(
      regexp_replace(part."text", '!?\\[([^][\\n]*)\\]\\([^()\\s]*\\)', '\\1', 'g'),
      '^#{1,6} |\\*\\*|\`|<page:[^>\\n]*>', '', 'gn'
    ),
    ${query},
    ${`StartSel=${HIT.start}, StopSel=${HIT.end}, MinWords=15, MaxWords=35`}
  )
  FROM (
    SELECT substr(${text}, start, ${PART}::int) AS "text"
    FROM generate_series(1, greatest(length(${text}), 1), ${PART}::int) start
    ORDER BY ts_rank(
      to_tsvector('simple', substr(${text}, start, ${PART}::int))
        || to_tsvector('english', substr(${text}, start, ${PART}::int)),
      ${query}
    ) DESC, start
    LIMIT 1
  ) part
)`;
