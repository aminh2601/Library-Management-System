# Response to the supplied peer review

The project brief supplied four themes from another student group. No reviewer names, direct quotations, review date or satisfaction scores were supplied.

| Feedback | Team response and existing implementation | Work prompted by review |
|---|---|---|
| Make originality visible | One catalog connects a physical copy and its loan history with digital editions, saved positions and discovery. Show Pride and Prejudice in all three formats, resume a chapter, then show how engagement changes the candidate set. | Documented the existing signals and ranking below. The digital files are sample excerpts. |
| Make the relationships maintainable | Separate tables preserve loan history, avoid repeating book metadata and keep personal progress scoped to a reader and chapter. | Added the [domain map, core diagram and routine contracts](database-design.md). Retained the complete ERD and exercised the existing simultaneous checkout test. |
| Prioritize the scope | Protect the circulation and reporting path first. | Added release priorities to [requirements](requirements.md) and reconciled them with the [plan](MASTER_PLAN.md). |
| Measure recommendation usefulness | The existing test compares four rankings on hidden favorites. | Moved peer observations strictly before the target cutoff, asserted timing and reproduced the comparison. No change to production scoring. |

The primary-category constraint, report snapshot, Windows cleanup and optional demonstration fixture are separate release work.

## Existing ranking

[SQL generator](../backend/recommendations.js) uses the strongest event per reader and book after dividing strength by 1 + age in days / 180. A favorite contributes 4, a loan 2, a review twice the positive part of rating minus 3, a collection entry 1 and a chapter its percentage divided by 40 or 4 when complete. Only public collections and the target's own collections contribute. Even a weak or zero-rated interaction excludes a seen title. Browsing clicks are absent.

* Content has weight 45. The strongest matching category and author totals each use x/(3+x), weighted 35% and 25%. Following an author contributes 20%, matching a language and medium 10% each.
* Collaborative filtering has weight 30. Jaccard overlap divides common positive titles by their union. A followed reader adds 0.2 to similarity, capped at 1. Sum similarity times event weight for each candidate and scale the sum x by x/(2+x).
* Average rating divided by five has weight 15 and popularity x/(10+x) has weight 10. These supply the fallback without history or follows.
* Divide the combined score by 1 plus 0.12 per preceding title in the same category and 0.25 per preceding title with the same author list, ranked by base score then ID. Return up to 12 unseen, unarchived titles.

## Reproduction on 23 December 2026

Run `npm.cmd run test:isolated` and inspect [discovery.test.js](../tests/discovery.test.js). Three target accounts each keep two favorites. Their third favorites (3, 6, 9) are removed before scoring. Three matching peers retain older observations. The test rolls back the fixture. Only synthetic favorite timestamps are controlled. This does not simulate a historical snapshot of the entire catalog.

| Mode at K=10 | Precision | Recall | NDCG | Coverage | Diversity | Mean ms |
|---|---:|---:|---:|---:|---:|---:|
| Popularity | .067 | .667 | .207 | .119 | .533 | 38.62 |
| Content | .067 | .667 | .500 | .238 | .800 | 24.95 |
| Collaborative | .100 | 1 | 1 | .119 | .567 | 23.68 |
| Hybrid | .100 | 1 | 1 | .218 | .800 | 39.35 |

Precision divides hits by 30 slots, recall by three targets. With one relevant item, NDCG averages 1/log2(rank+1) for a hit and zero for a miss. Coverage counts distinct recommended IDs over 101 active books including the earlier concurrency fixture. Diversity averages distinct displayed category strings divided by ten. Each mode retains the same candidate exclusions and diversity adjustment. Mean wall time includes Node, SQL round trips and metric processing over three users, without warm-up or HTTP.

The peers mirror the targets by design. Both peer and hybrid ranking placed every hidden favorite first. Hybrid reached more titles than peers. The sample cannot establish superiority, satisfaction or real-world accuracy. No behavior study was performed.
