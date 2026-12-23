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

## Local release audit, 23 December 2026

Windows, Node 24.20.0, disposable MySQL 8.0.46, base 49930ee plus local stabilization. Both npm ci runs and build:vercel succeeded. test:isolated passed 10/10 with zero skipped. The migration harness reconstructed earlier fine and index layouts, replayed v2 through v5 changes and verified the two-part unique index. This is a fixture exercise, without production data. Tests include concurrent checkout, primary category conflicts, filtered sort and deletion, and a separate commit during report reads.

The opt-in demo produced 21 loans over seven calendar months, three active including one overdue, and six progress records. The seed checked personalized results and rejected repeat insertion.

See [peer evaluation](peer-review-response.md) and [benchmark rerun](release.md#benchmark-rerun).

Chrome passed one journey per theme, with zero failures and skips. Run `$env:FOLIO_TEST_THEME = "dark"` followed by `npm.cmd run test:browser`, then repeat with `"light"`. The suite checks overflow at 320, 390, 768 and 1366 pixels and axe WCAG 2.0/2.1 A/AA rules at 390 and 1366. No uncaught page exceptions were reported. Console logs included anonymous /api/me 401 responses and Google Fonts CSS connections blocked by connect-src during audits. CSP was retained. Automated checks do not establish full accessibility.

Windows MySQL originally left child servers behind. The isolated runner now disables the Windows monitor and checks data-directory removal. Both browser reruns and the isolated suite completed with cleanup. Schema cross-check found 28 tables, 34 foreign keys and 34 full ERD edges, three views, three triggers and six procedures.
