# Search by words and by meaning · 27 December 2026

Implementation notes for [Search](../../architecture/README.md#search). The founder asked for a search that is great for people and for agents. [MEM-10](../../requirements/company-brain.md#mem-10-search-precisely-or-by-meaning) stays Draft. This builds its parts 1 and 2. Filters by person, project, date or source are not built. It replaces the decision of [26 December](../2026-12-26/decisions.md#mem) to leave out search over old messages by meaning.

## What was wrong

Every word had to be on the page in one of its forms. So a question, a typo, German words for an English page or half a word found nothing. Threads came by date, whatever fitted best.

## How it was measured

[86 queries](../../../apps/api/test/search-queries.ts) of six kinds ask about the 20 pages of the invented company, among 288 other generated pages. The table shows in how many percent the right page came first, and among the first five.

| Kind       | Queries | Before  | After     |
| ---------- | ------- | ------- | --------- |
| Words      | 22      | 5 / 5   | 91 / 95   |
| Questions  | 20      | 0 / 0   | 70 / 95   |
| German     | 12      | 0 / 0   | 83 / 92   |
| Typos      | 10      | 0 / 0   | 90 / 100  |
| Beginnings | 10      | 0 / 0   | 100 / 100 |
| Exact      | 12      | 92 / 92 | 100 / 100 |

Among 2,474 public texts, mostly medical, instead of the 288 pages, 83% of the queries still have the right page first and 99% among the first five. Those texts are not in the repository because of their licences.

The weights were picked with these same queries. The numbers are too good for others and serve to notice when the search gets worse.

## What was chosen, and what was not

- **Half words, half meaning, on fixed scales.** The first design brought the best 100 of each list to a scale from 0 to 1. Then the best of a bad list looks as good as that of a good one, and nonsense always found something. With fixed scales a result can be left out because it does not fit.
- **The best passage counts, not the whole page.** A long page no longer wins by its length, and what is shown is what was found.
- **Each form of a word is ranked by itself.** PostgreSQL divides the rank by the number of forms in the query, which put exact codes behind other pages.
- **A trigger instead of code in the app, and no job in the queue.** Whatever writes a page, a message or a name has the passages in the same transaction. A missing meaning is the list of what is left to do.
- **No index for vectors.** Reading them all is exact and fast enough. An index for the nearest neighbours leaves out results when the reader may see only a few of them.
- **No reranker.** It would take far longer than the search itself. It is the next thing to try, because questions have the right page among the first five far more often than first.
- **No service from outside.** The texts of the company stay on its server.

A question about something that no page has can still show pages that are near it. Random letters find nothing in most cases, and in a large workspace now and then a page or two.

## What it costs

Measured on an Apple M5 without other tests running.

| What                                                          | Result                              |
| ------------------------------------------------------------- | ----------------------------------- |
| Search in 5,000 pages and 5,000 threads with one passage each | 41 ms, 49 ms at the 95th percentile |
| The same with 79,000 passages                                 | 125 ms, 220 ms                      |
| Meaning of a query                                            | 1 ms                                |
| Meaning of passages in the worker                             | about 100 a second                  |
| Memory of the API and of each worker                          | 550 to 600 MB, 150 to 200 MB before |
| Download                                                      | 164 MB once for a machine           |
| `onnxruntime-node`, which runs the model                      | 293 MB on disk                      |
| Passages, words and indexes for 85,000 passages               | 529 MB in PostgreSQL                |

PostgreSQL compiled the statement before each search, which took one to two seconds. The app now turns that off for its connections. It also plans the ranking without nested loops, because with old statistics one plan compared every passage with every other and did not end.

## Agents

The instructions used to say that search matches words, so models joined many words with `or` and tried again. They now ask for what they want to know, and stop when a second search in other words finds nothing. The [thirty questions](../../architecture/README.md#questions-on-a-worker) took 118 to 137 steps in seven runs on DeepSeek V4.1 Flash, instead of 192 in one run before. In each run all 20 answers link the right page, and the 10 others say that the pages do not contain it. In one of the seven, one of those 10 also linked Home with an ID that no page has. The cause is not known: the database was gone, and five more runs did not repeat it. In the first run the answer about a train ticket has the right steps, but first says that no page covers it. With the new search and the old habit of searching on, it took 151 steps.
