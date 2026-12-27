# Search by words and by meaning · 27 December 2026

Implementation notes for [Search](../../architecture/README.md#search). The founder asked for a search that is great for people and for agents. [MEM-10](../../requirements/company-brain.md#mem-10-search-precisely-or-by-meaning) stays Draft. This builds its parts 1 and 2. Filters by person, project, date or source are not built. It replaces the decision of [26 December](../2026-12-26/decisions.md#mem) to leave out search over old messages by meaning.

## What was wrong

Every word had to be on the page in one of its forms. So a question, a typo, German words for an English page or half a word found nothing. Threads came by date, whatever fitted best.

## How it was measured

[165 queries](../../../apps/api/test/search-queries.ts) of six kinds ask about the 20 pages of the invented company, among 288 other generated pages. The first weights were picked with the 86 known ones. The 79 new ones were written after that. The table shows in how many percent the right page came first, and among the first five. Before, no question, no German query, no typo and no beginning of a word found its page, and 5% of the known words did.

| Kind       | Known queries | First / first five | New queries | First / first five |
| ---------- | ------------- | ------------------ | ----------- | ------------------ |
| Words      | 22            | 91 / 95            | 15          | 80 / 87            |
| Questions  | 20            | 70 / 95            | 24          | 79 / 88            |
| German     | 12            | 83 / 92            | 16          | 75 / 75            |
| Typos      | 10            | 100 / 100          | 10          | 70 / 80            |
| Beginnings | 10            | 100 / 100          | none        |                    |
| Exact      | 12            | 92 / 100           | 14          | 100 / 100          |
| All        | 86            | 87 / 97            | 79          | 81 / 86            |

Among 2,474 public texts, mostly medical, instead of the 288 pages, 87% of the known and 73% of the new queries have the right page first, and 99% and 89% among the first five. Of 200 questions about those texts themselves, 72% of the English and 98% of the German ones have the right one first. The texts are not in the repository because of their licences.

The larger model, the least similarity and the share of the best were chosen after the new queries, so these are a little too good for others as well.

## What was chosen, and what was not

- **Half words, half meaning, on fixed scales.** The first design brought the best 100 of each list to a scale from 0 to 1. Then the best of a bad list looks as good as that of a good one, and nonsense always found something. With fixed scales a result can be left out because it does not fit.
- **The best passage counts, not the whole page.** A long page no longer wins by its length, and what is shown is what was found.
- **Each form of a word is ranked by itself.** PostgreSQL divides the rank by the number of forms in the query, which put exact codes behind other pages.
- **A trigger instead of code in the app, and no job in the queue.** Whatever writes a page, a message or a name has the passages in the same transaction. A missing meaning is the list of what is left to do.
- **No index for vectors.** Reading them all is exact and fast enough. An index for the nearest neighbours leaves out results when the reader may see only a few of them.
- **The larger of two sibling models.** `bekko-embedding-v1-a25m` puts the right page first for 82% instead of 76% of the new queries, and finds "Time off" first for "Wie viele Urlaubstage habe ich?". On the 100 English medical questions it was worse, 72% instead of 77%. It takes 70 MB more memory and a third of the speed.
- **What stands there as written gets something on top.** Without it, "45 euros", "hall 4" and "20 May" had another page first.
- **No reranker.** Two small ones, `mmarco-mMiniLMv2-L12-H384-v1` and `multilingual-reranker-small`, read the best ten passages again with the first model. Mixed with the order of the search they brought 2 to 5 points for the new queries, for 60 to 120 ms and another 120 to 170 MB of download. Alone they made codes and beginnings worse.
- **No service from outside.** The texts of the company stay on its server.

A question about something that no page has can still show pages that are near it. "Who is the CEO?" is one. Random letters find nothing in most cases, and in a large workspace now and then a page or two.

## What it costs

Measured on an Apple M5 without other tests running. The rows for 79,000 passages and for PostgreSQL are from before the larger model, which has vectors of the same size. The memory is that of the smaller model and the 70 MB that the larger one took more in a process of its own.

| What                                                          | Result                              |
| ------------------------------------------------------------- | ----------------------------------- |
| Search in 5,000 pages and 5,000 threads with one passage each | 44 ms, 57 ms at the 95th percentile |
| The same with 79,000 passages                                 | 125 ms, 220 ms                      |
| Meaning of a query                                            | 4 to 9 ms                           |
| Meaning of passages in the worker                             | about 45 long ones a second         |
| Memory of the API and of each worker                          | 620 to 670 MB, 150 to 200 MB before |
| Download                                                      | 234 MB once for a machine           |
| `onnxruntime-node`, which runs the model                      | 293 MB on disk                      |
| Passages, words and indexes for 85,000 passages               | 529 MB in PostgreSQL                |

PostgreSQL compiled the statement before each search, which took one to two seconds. The app now turns that off for its connections. It also plans the ranking without nested loops, because with old statistics one plan compared every passage with every other and did not end.

## Agents

The instructions used to say that search matches words, so models joined many words with `or` and tried again. They now ask for what they want to know, and stop when a second search in other words finds nothing. The [thirty questions](../../architecture/README.md#questions-on-a-worker) took 118 to 137 steps in seven runs on DeepSeek V4.1 Flash, instead of 192 in one run before. In each run all 20 answers link the right page, and the 10 others say that the pages do not contain it. In one of the seven, one of those 10 also linked Home with an ID that no page has. The cause is not known: the database was gone, and five more runs did not repeat it. In the first run the answer about a train ticket has the right steps, but first says that no page covers it. With the new search and the old habit of searching on, it took 151 steps. An eighth run, with the larger model and the changes below, took 134 steps, with all 20 right pages linked and no link to a page that does not exist. The answer about the train ticket again begins by saying that no page covers it.

## What a second review found

GPT-6.3 Astra reviewed the first version. Fixed: a passage that the model cannot read no longer stops the others, numbers and dates come first as written, quoted words match only as written and in their order, a failed first download no longer leaves PostgreSQL with an unknown password, forgotten spellings leave the list of words, a new name for a thread sends only its first message to the model again, and the model has a thread of its own. Before that, twenty long queries at the same moment kept other requests waiting up to 150 ms. Now it is about 1 ms, also while the worker reads.

The tests of the whole product found one more: renaming a thread while the worker saved meanings for it could end in a deadlock. So could deleting an agent with its threads. The worker now skips what someone is changing and comes back to it, and it never waits for a workspace while it has locked a passage.

Left as it is:

- A thread that changes between two calls of `find_threads` can appear twice or be skipped, because the next 20 are counted from the start.
- Quoted words are not found where a passage of 900 characters without the end of a sentence is cut between them.
