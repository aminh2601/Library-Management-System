# Folio — Test & Verification Report

All automated integration tests run via `npm run test:isolated` against a fresh disposable **MySQL 9.7.2** instance initialized from `database/schema.sql`, `views.sql`, `triggers.sql`, `procedures.sql`, `seed.sql`, `seed_catalog.sql`, and `grants.sql` (`TEST_LIBRARY=yes`, **0 skipped**, **0 failed**).

## 1. Test Suites Summary

| Suite File | Coverage | Outcome |
|---|---|---|
| `tests/library.test.js` | Guest catalog read, auth 401/403, book CRUD, copy availability, reservation FIFO, checkout/checkin, history delete guard (`409`), user deactivation session revocation | **Passed** |
| `tests/concurrency.test.js` | Simultaneous `POST /api/loans` race on single copy (strictly 1×`201`, 1×`409`), queue jumping `409`, double return `409`, invalid FK `409`, rollback consistency, `CHECK (returned >= borrowed)` | **Passed** |
| `tests/security.test.js` | `SHOW GRANTS` zero-DDL assertion across all runtime accounts, direct DB denial tests (`ER_TABLEACCESS_DENIED_ERROR` / `ER_PROCACCESS_DENIED_ERROR`), API RBAC & IDOR, expired sessions, AES-256-CBC phone encryption & public profile isolation, password recovery (uniform message, outbox token, expiry, session revocation, single-use) | **Passed** |
| `tests/reports.test.js` | `GROUP BY` daily/monthly/annual reports across `2025-12-31` / `2026-01-01` boundary, `DENSE_RANK()` tie handling (`1, 1, 2`), multi-author & multi-category anti-double-counting, empty period, live reconciliation (`period_sum === raw_total === COUNT(*) FROM loans`) | **Passed** |
| `tests/features-p1-and-digital.test.js` | 100 books / 10 ebooks / 5 audiobooks verification, HTTP `200` `.m4a` streaming, ebook & audiobook progress persistence and cross-user isolation, P1 renewals (`+7d`, max 1, blocked on overdue or waiting reservation), overdue fine (`2,000 VND/day`), `report_lost` + fine settlement, favorites, reviews, user/author follows, private/public collections, cold-start vs personalized recommendations | **Passed** |

## 2. Frontend & Asset Verification

- `node scripts/generate-catalog.js`: Generated **100 books**, **233 physical copies**, **10 multi-chapter ebooks**, **5 multi-chapter audiobooks** (15 `.m4a` files in `backend/media/audio/`), and **100 SVG covers** in `frontend/public/covers/`.
- `npm run build`: Vite 6 production bundle compiled cleanly into `frontend/dist/` with 0 errors.
- `npm run benchmark`: Verified 110,000-row MySQL 9.7 query benchmark (**17.6 ms → 0.039 ms**, **451.3x speedup**) saved in [benchmark-results.md](file:///Users/cuki2910/Downloads/Library-Management-System-main/docs/benchmark-results.md).
