# Folio release checks

Production remains unverified. No live database or deployment was changed. Start with [hosting and Vercel](hosting.md).

## Release configuration

- The optional read-only preview requires FOLIO_VERCEL_DEMO=1 outside Vercel production. Set DEMO_ACCOUNT_PASSWORD to a unique value of 16 or more characters for seeded logins. Never enter personal credentials in preview.
- For recovery set MAIL_WEBHOOK to an HTTPS endpoint and MAIL_TOKEN to a random bearer token of at least 32 characters. Production returns 503 when either is missing or invalid. The handler POSTs JSON containing to, subject, text and relative resetUrl. The recipient service must validate the bearer token, use a trusted base URL, deliver only to the requested address and suppress body logging. Redirects are blocked. A five-second timeout or remote failure generates a generic server log. The response remains uniform, but synchronous delivery can reveal timing differences. Monitor failures and test delivery before launch. Development uses .mailbox.
- Authentication requests use the auth_limits table shared by all processes. MySQL atomically increments a hashed address bucket with a 20-request limit per database-clock minute. Recovery also limits each normalized email to three requests per minute. Expired buckets are cleaned opportunistically. Fixed windows allow bursts around boundaries. Use an upstream firewall as additional protection. Confirm the address seen by the API behind any proxy. Only trust Vercel headers in the Vercel runtime. The isolated test runner raises only the local IP limit.

## Existing v2 or v3 database

Stop writes and verify a restorable encrypted backup including grants, triggers and routines. Rehearse on a clone named library on a separate server. From the repository root use a privileged MySQL client with certificate verification and password prompt.

```sh
mysql --ssl-mode=VERIFY_IDENTITY --ssl-ca=ca.pem -h HOST -u SETUP_USER -p library --execute="source database/migrate_v2_to_v3.sql"
mysql --ssl-mode=VERIFY_IDENTITY --ssl-ca=ca.pem -h HOST -u SETUP_USER -p library --execute="source database/migrate_v3_to_v4.sql"
```

Use the default library name because grants reference it. Stop on errors and never use --force. MySQL DDL commits implicitly. If ownership disagrees the procedure signals before altering fines. Correct the discrepancy on a clone and remove the helper normalize_fines before retrying. For partial DDL failure restore the backup and prior application together. Compare row counts, amounts by status, SHOW GRANTS and borrower totals before reopening writes.

```sql
SELECT l.member_id, SUM(f.amount) FROM fines f JOIN loans l ON l.id=f.loan_id
WHERE f.status='unpaid' GROUP BY l.member_id;
```

Checkout locks the active member, copy and book, then reads the current open count under lock and checks the FIFO head. The generated open_copy key and unique reservation pair provide additional guards. Call procedures through withTx to commit audit and business changes together. Conflicting operations can still deadlock. The caller rolls back and surfaces a conflict. Retry after reading current state.

### Phone migration before starting v4

Keep writes stopped. Preserve the exact existing 64-hex FIELD_ENC_KEY and its backup. Configure the clone connection and DB_AUTH_PASSWORD in a private .env. The migration runs as folio_auth. Start with a clone and compare known phone records securely. Legacy CBC cannot authenticate its source data. Successful padding and UTF-8 validation alone cannot prove the original key or integrity.

~~~sh
node --env-file=.env scripts/migrate-phones.js
node --env-file=.env scripts/migrate-phones.js --apply
node --env-file=.env scripts/migrate-phones.js
~~~

The first command checks every nonempty record without updates. The second locks the affected records, verifies existing GCM tags, re-encrypts legacy phones with random 12-byte nonces and a user-bound tag, rereads each value and commits one transaction. An error rolls back the transaction. Schedule a maintenance window because this holds locks and loads encrypted records into memory. The final command must report zero outstanding rows. Check sample users through authenticated endpoints, with no phone values in logs. Deploy code and converted database together. Restore both from backup for rollback. Repeat on production only after explicit approval.

## Discovery and measurements

backend/recommendations.js groups events per user and book using the strongest signal divided by 1 + age in days / 180. Ratings above three, loans, favorites, collection items and chapter progress contribute. An interaction excludes the book even for a low rating. Jaccard overlap on positive book sets normalizes for different history sizes. Followed readers get an affinity boost. Genre, author, author follows, language and medium contribute to content. REC_CONTENT, REC_PEERS, REC_QUALITY and REC_POPULARITY default to 45, 30, 15 and 10 on bounded components. Category and author-list row numbers discount repetition. New readers rely on quality and popularity. Reason codes identify matching signals. Chapter completion is a proxy for engagement.

The disposable test creates three pairs with shared favorites and hides each target's latest favorite. All variants use the same exclusions and diversity penalty. Metrics at ten from one run follow. Diversity is distinct primary categories divided by ten.

| Mode | Precision | Recall | NDCG | Coverage | Diversity | Mean ms |
|---|---:|---:|---:|---:|---:|---:|
| Popularity | .067 | .667 | .207 | .119 | .533 | 25.62 |
| Content | .067 | .667 | .500 | .238 | .800 | 20.52 |
| Peers | .100 | 1 | 1 | .119 | .567 | 20.80 |
| Hybrid | .100 | 1 | 1 | .218 | .800 | 20.40 |

These deliberately similar pairs favor collaborative filtering. No real-world improvement follows from this tiny holdout. Each profile hides one recent favorite. The test asserts that the hybrid retrieves all three at rank one.

The [110,000-loan plans](benchmark-results.md) compare the query at 8e4380b with the current query on identical rows. The script warms each plan, compares complete results for the benchmark reader and reports the median root iterator time across five EXPLAIN ANALYZE executions. Original 984 ms, optimized 438 ms, a 55.5% reduction. The earlier 574 ms came from a different run. The new copy index covers member and date. The most recent loan dominates older loans of equal strength, so grouping them before the UNION preserves the maximum decayed weight. One left join now computes both neighbor size and intersection. Seen items are excluded from peer aggregation after similarity calculation. The matrix still scales with global activity. The wider secondary index consumes additional space and write bandwidth. The separate bulk-write comparison measures the member-date index only.

Reproduce from PowerShell at repository root with MySQL client and server binaries available. Only use the trusted baseline commit because the benchmark loads it as code.

~~~powershell
$env:MYSQL_BIN_DIR = "C:/Program Files/MySQL/MySQL Server 8.0/bin"
$env:BASELINE_QUERY = "$env:TEMP/folio-prior.cjs"
git show 8e4380b:backend/recommendations.js | Set-Content -Encoding utf8 $env:BASELINE_QUERY
npm.cmd run benchmark
Remove-Item Env:BASELINE_QUERY
~~~

The overdue probe returned zero records. Staff timing covers one status aggregate. Wildcard and full-text probes use different semantics on 100 books. There is no measured end-to-end search speedup.

## Remaining release checks

- Verify hosted certificates, grants, backup restore, per-instance connection budget, proxy address handling and real reset delivery. Exercise preview cold starts and inspect cookies. Production is still unverified.
- Database roles can access multiple rows within granted tables. Ownership relies on the application. Keep role credentials server-side and isolate environments.
- Review accessibility with a screen reader and physical touch devices. Chrome and automated axe checks cover selected flows. Staff filters apply to the loaded batch and several lists remain unbounded.

## v4 to v5 and local verification

Fresh setup includes the new constraint. For upgrades complete earlier migrations first, back up and pause catalog writes. Run the SELECT in [migrate_v4_to_v5.sql](../database/migrate_v4_to_v5.sql) first. Resolve conflicting primary choices or invalid flags with the catalog owner. Then run the file once in the target schema with a DDL account. One InnoDB ALTER installs the flag check, virtual marker and unique key together. Invalid rows cause failure without automatic edits. Verify with SHOW CREATE TABLE book_categories. DDL commits implicitly. To revert the constraint, drop index uq_primary_category, column primary_marker and check chk_primary_flag together.

See [Windows setup](../README.md), [latest results](test-report.md) and [peer response](peer-review-response.md). Production deployment, real email delivery and acceptance of application-side encryption by the assessor remain unverified.

## Benchmark rerun

On 23 December 2026, Windows, Ryzen AI 9 HX 370, 31.1 GiB usable RAM, MySQL 8.0.46 and Node 24.20.0, the [benchmark](../scripts/run-benchmark.js) compared 37 identical rows for member 43 on 100,000 loans. The assertion compares all selected fields by ID because tied dates have no defined order. One warm-up per plan preceded five EXPLAIN ANALYZE root iterator timings in milliseconds.

| Plan | Runs | Median |
|---|---|---:|
| Without member/date index | 51.7, 43.3, 40.2, 40.3, 39.2 | 40.3 |
| With member/date index | .236, .205, .162, .160, .159 | .162 |

After two 5,000-row batches, the 110,000-loan comparison returned equal results for the benchmark reader with median 1,484 ms for 8e4380b and 632 ms for the current query. An earlier run without the baseline gave 22.1 and .070 ms for the index comparison and 367 ms for current recommendations. Host load and warm caches vary. These measurements exclude HTTP and browser work. Use the baseline commands above in a scratch checkout because the generator replaces [historical evidence](benchmark-results.md). The audit redirected output and preserved that file.
