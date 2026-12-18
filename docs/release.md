# Folio release checks

The public health endpoint reported vercel-demo during this review. No production data or deployment was changed.

## Fresh hosted MySQL and Vercel

1. Prefer a university-managed MySQL instance with backups or a small managed instance that permits roles, stored procedures, triggers, views and five runtime accounts. Check these privileges before selecting a free tier. Use an isolated server for each environment because role and account names are global. Require stable outbound IPs or a trusted private proxy. Allow only the setup client and runtime source through the firewall.
2. From the repo root install with `npm ci` and `npm --prefix frontend ci`. Use Node 24. Copy .env.example to .env without overwriting existing secrets. Set DB_HOST to the certificate DNS name, DB_PORT, DB_NAME=library, DB_TLS=true and optionally DB_TLS_CA to the PEM chain. Remote and Vercel connections require verified TLS. Set DB_ACCOUNT_HOST to the exact source seen by MySQL for the runtime, not the database address. Provision additional exact hosts separately if necessary.
3. For a fresh instance only, set MYSQL_SETUP_USER, MYSQL_ROOT_PASSWORD for that setup principal, ADMIN_EMAIL and a unique ADMIN_PASSWORD. Set a random DB_PASSWORD (16-100 alphanumeric, underscore or hyphen) and unique random DB_GUEST_PASSWORD, DB_READER_PASSWORD, DB_LIBRARIAN_PASSWORD, DB_ADMIN_PASSWORD and DB_AUTH_PASSWORD. Run `npm run setup` without demo users. Existing accounts are not rotated. Keep the definer account available for stored objects. Remove bootstrap credentials from the app environment.
4. In Vercel use the repository root and vercel.json. Set DB_HOST, DB_PORT, DB_NAME, the five role passwords, DB_TLS_CA if needed, COOKIE_SECURE=true and a stable 64-hex FIELD_ENC_KEY for phones. Generate a new key only for new data with `node -p "require('crypto').randomBytes(32).toString('hex')"`. Budget up to ten pool connections per warm instance. Do not set FOLIO_VERCEL_DEMO, TEST_LIBRARY or setup credentials. For disposable preview only, FOLIO_VERCEL_DEMO=1 enables read-only sample data with optional DEMO_ACCOUNT_PASSWORD of 16+ characters. Never enter personal credentials there.
5. Configure MAIL_WEBHOOK and MAIL_TOKEN for a trusted HTTPS endpoint accepting bearer-authenticated POST JSON with to, subject, text and relative resetUrl. Deliver the token only to the given address. Disable payload logging. Missing configuration yields 503. Delivery failures are logged generically to avoid disclosing account existence. Local development uses .mailbox. Verify delivery and configure shared edge throttling before launch. Express counters are per process.
6. Deploy a preview with isolated MySQL. Verify /api/health returns 200 without demo mode. It probes every pool, not individual grants. Register a test reader, add a favorite and progress, redeploy and check the same session and records. Exercise staff checkout and return, then recovery and rejection of the old session. Repeat with production configuration after approval. Missing settings and failed probes must return 503.

## Existing v2 database

Stop writes and verify a restorable encrypted backup including grants, triggers and routines. Rehearse on a clone named library on a separate server. From the repository root use a privileged MySQL client with certificate verification and password prompt.

```sh
mysql --ssl-mode=VERIFY_IDENTITY --ssl-ca=ca.pem -h HOST -u SETUP_USER -p library --execute="source database/migrate_v2_to_v3.sql"
```

Use the default library name because grants reference it. Stop on errors and never use --force. MySQL DDL commits implicitly. If ownership disagrees the procedure signals before altering fines. Correct the discrepancy on a clone and remove the helper normalize_fines before retrying. For partial DDL failure restore the backup and prior application together. Compare row counts, amounts by status, SHOW GRANTS and borrower totals before reopening writes.

```sql
SELECT l.member_id, SUM(f.amount) FROM fines f JOIN loans l ON l.id=f.loan_id
WHERE f.status='unpaid' GROUP BY l.member_id;
```

Checkout locks the active member, copy and book, then reads the current open count under lock and checks the FIFO head. The generated open_copy key and unique reservation pair provide additional guards. Call procedures through withTx to commit audit and business changes together. Conflicting operations can still deadlock. The caller rolls back and surfaces a conflict. Retry after reading current state.

## Discovery and measurements

backend/recommendations.js groups events per user and book using the strongest signal divided by 1 + age in days / 180. Ratings above three, loans, favorites, collection items and chapter progress contribute. An interaction excludes the book even for a low rating. Jaccard overlap on positive book sets normalizes for different history sizes. Followed readers get an affinity boost. Genre, author, author follows, language and medium contribute to content. REC_CONTENT, REC_PEERS, REC_QUALITY and REC_POPULARITY default to 45, 30, 15 and 10 on bounded components. Category and author-list row numbers discount repetition. New readers rely on quality and popularity. Reason codes identify matching signals. Chapter completion is a proxy for engagement.

The disposable test creates three pairs with shared favorites and hides each target's latest favorite. All variants use the same exclusions and diversity penalty. Metrics at ten from one run follow. Diversity is distinct primary categories divided by ten.

| Mode | Precision | Recall | NDCG | Coverage | Diversity | Mean ms |
|---|---:|---:|---:|---:|---:|---:|
| Popularity | .067 | .667 | .207 | .119 | .533 | 25.62 |
| Content | .067 | .667 | .500 | .238 | .800 | 20.52 |
| Peers | .100 | 1 | 1 | .119 | .567 | 20.80 |
| Hybrid | .100 | 1 | 1 | .218 | .800 | 20.40 |

These deliberately similar pairs favor collaborative filtering. No real-world improvement can be inferred. The [110k benchmark](benchmark-results.md) measured 574 ms for hybrid generation. It scans global interactions. The history index already existed. Overdue lookup returned no rows and the dashboard timing covers a status aggregate only. The 100-title wildcard and FULLTEXT probes took 0.035 and 0.012 ms with different semantics. There is no measured end-to-end search speedup. The API retains substring and author fallback for short words, stopwords and partial matches under utf8mb4_unicode_ci, so scans remain possible. Verify Vietnamese tokenization with representative local queries.

## Open release risks

- Critical until deployed and verified. The existing live preview cannot guarantee persistence.
- High. Runtime grants allow broad row reads within some tables. Ownership checks depend on the API. CBC phone encryption lacks authentication. Preserve existing keys and plan a versioned authenticated migration before collecting sensitive phones. Rate limiting and webhook delivery need production controls.
- Medium. Browser and mobile accessibility, full staff pagination, all error paths, ranking at scale and a complete semantic normalization proof remain open. Staff loans page in batches of 200 with local filtering. Other dashboard lists can still be large.
