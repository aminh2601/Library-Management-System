# Folio — Test & Verification Report

All automated integration tests run via `npm run test:isolated` against a fresh disposable **MySQL 8.0.46** instance initialized from `database/schema.sql`, `views.sql`, `triggers.sql`, `procedures.sql`, `seed.sql`, `seed_catalog.sql`, and `grants.sql` (`TEST_LIBRARY=yes`, **0 skipped**, **0 failed**).

## 1. Test Suites Summary

| Suite File | Coverage | Outcome |
|---|---|---|
| `tests/library.test.js` | Guest catalog read, auth 401/403, book CRUD, copy availability, reservation FIFO, checkout/checkin, history delete guard (`409`), user deactivation session revocation | **Passed** |
| `tests/concurrency.test.js` | Simultaneous `POST /api/loans` race on single copy (strictly 1×`201`, 1×`409`), queue jumping `409`, double return `409`, invalid FK `409`, rollback consistency, `CHECK (returned >= borrowed)` | **Passed** |
| `tests/security.test.js` | `SHOW GRANTS` zero-DDL assertion across all runtime accounts, direct DB denial tests (`ER_TABLEACCESS_DENIED_ERROR` / `ER_PROCACCESS_DENIED_ERROR`), API RBAC & IDOR, expired sessions, AES-256-GCM phone encryption & public profile isolation, password recovery (uniform message, outbox token, expiry, session revocation, single-use) | **Passed** |
| `tests/reports.test.js` | `GROUP BY` daily/monthly/annual reports across `2025-12-31` / `2026-01-01` boundary, `DENSE_RANK()` tie handling (`1, 1, 2`), multi-author & multi-category anti-double-counting, empty period, live reconciliation (`period_sum === raw_total === COUNT(*) FROM loans`) | **Passed** |
| `tests/features-p1-and-digital.test.js` | 100 books / 10 ebooks / 5 audiobooks verification, HTTP `200` `.m4a` streaming, ebook & audiobook progress persistence and cross-user isolation, P1 renewals (`+7d`, max 1, blocked on overdue or waiting reservation), overdue fine (`2,000 VND/day`), `report_lost` + fine settlement, favorites, reviews, user/author follows, private/public collections, cold-start vs personalized recommendations | **Passed** |

## 2. Additional verification

Ten Node tests passed, zero failed and zero skipped. Suites run sequentially against one disposable database. Requests within each race overlap. The runner verifies both fine and index migrations, and counts 28 base tables. Security tests cover shared atomic counters, 429 recovery throttling, actual MySQL CBC conversion, dry run, rerun, nonce and ciphertext tampering and cross-account substitution. A fresh API process reads the same session and favorite. Tests include synthetic discovery metrics and configuration failures.

## 3. Browser verification

Run `npm run build:vercel`, then `npm run test:browser` with local Chrome and MYSQL_BIN_DIR configured. This creates another disposable MySQL instance and uses the built application and real Express routes. One browser journey passed with zero skips. It registered a reader, searched, favorited, reserved, created and populated a collection, reviewed a title, changed reader font size, restored scroll after reload, played and resumed audio, switched accounts, used a local recovery token, checked out, renewed, returned and settled an overdue fine. The test backdated the loan via the disposable database. It also exercised staff reports, people, policies and audit logs.

The browser checks for uncaught errors and nested links/buttons, tests Tab focus and Escape dismissal, runs axe WCAG 2.0 and 2.1 A/AA tags at 390 and 1366 CSS pixels and checks document overflow at 320, 390, 768 and 1366. Zero violations were reported in the tested states. This is automated Chrome coverage, not certification or a physical-device test. Mail was delivered to the test outbox only.

The Vite production build and cross-platform Vercel build completed. See [execution plans](benchmark-results.md), [upgrade instructions](release.md) and [hosting](hosting.md).
