# Folio — Test & Verification Report

All automated integration tests run via `npm run test:isolated` against a fresh disposable **MySQL 8.0.46** instance initialized from `database/schema.sql`, `views.sql`, `triggers.sql`, `procedures.sql`, `seed.sql`, `seed_catalog.sql`, and `grants.sql` (`TEST_LIBRARY=yes`, **0 skipped**, **0 failed**).

## 1. Test Suites Summary

| Suite File | Coverage | Outcome |
|---|---|---|
| `tests/library.test.js` | Guest catalog read, auth 401/403, book CRUD, copy availability, reservation FIFO, checkout/checkin, history delete guard (`409`), user deactivation session revocation | **Passed** |
| `tests/concurrency.test.js` | Simultaneous `POST /api/loans` race on single copy (strictly 1×`201`, 1×`409`), queue jumping `409`, double return `409`, invalid FK `409`, rollback consistency, `CHECK (returned >= borrowed)` | **Passed** |
| `tests/security.test.js` | `SHOW GRANTS` zero-DDL assertion across all runtime accounts, direct DB denial tests (`ER_TABLEACCESS_DENIED_ERROR` / `ER_PROCACCESS_DENIED_ERROR`), API RBAC & IDOR, expired sessions, AES-256-CBC phone encryption & public profile isolation, password recovery (uniform message, outbox token, expiry, session revocation, single-use) | **Passed** |
| `tests/reports.test.js` | `GROUP BY` daily/monthly/annual reports across `2025-12-31` / `2026-01-01` boundary, `DENSE_RANK()` tie handling (`1, 1, 2`), multi-author & multi-category anti-double-counting, empty period, live reconciliation (`period_sum === raw_total === COUNT(*) FROM loans`) | **Passed** |
| `tests/features-p1-and-digital.test.js` | 100 books / 10 ebooks / 5 audiobooks verification, HTTP `200` `.m4a` streaming, ebook & audiobook progress persistence and cross-user isolation, P1 renewals (`+7d`, max 1, blocked on overdue or waiting reservation), overdue fine (`2,000 VND/day`), `report_lost` + fine settlement, favorites, reviews, user/author follows, private/public collections, cold-start vs personalized recommendations | **Passed** |

## 2. Additional verification

Nine tests passed, zero failed and zero skipped. The runner serializes files sharing one database after a concurrent write caused report reconciliation to fail. Requests within race tests still overlap. Tests include near-limit checkouts on different books, concurrent returns, reservation versus checkout, concurrent renewals and settlement, short and full-text queries, preview write rejection, missing configuration, and a synthetic holdout. A new API process read the first process's session and favorite. The runner then restored a populated v2 fine layout, ran the migration with the MySQL client and checked the row count and dropped column.

Vite production build passed. Initial JavaScript went from 611.05 kB to 368.85 kB with a separate 243.42 kB staff bundle. Browser flows, network delivery, real TLS, and Vercel cold starts remain unverified. See [measurements](benchmark-results.md) and [release gates](release.md).
