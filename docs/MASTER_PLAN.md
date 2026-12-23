# Folio · COMP3030 Project Plan

**Dec 17–28, 2026 · Hybrid Library Management System · Tasks assigned within the team**

The demo follows one reader from searching for a book to borrowing the print copy, reading the ebook or listening to the audiobook. The librarian processes transactions, and the administrator verifies figures and access rights on the same MySQL data.

## 1. Delivery milestones

Based on sections 3–9 of `COMP3030_Final_Group_Project_Fall2026.docx`. Dates other than the course deadlines are a proposed working schedule.

| Deadline | Work to complete |
|---|---|
| Dec 13 | The team and topic registration milestone has passed. Check the status on Canvas |
| **Dec 18** | Review other teams' proposals. Record the feedback received, whether it was adopted and why |
| **Dec 25** | Submit the design: ERD, DDL and the task-assignment table filled in by the team. Cross-check it against the schema that actually runs |
| **Dec 27** | Submit the report PDF and slides PDF on Canvas. Publish the source code on GitHub, check the link and reinstall from the submitted version |
| **Dec 28** | Present for 10–15 minutes and answer questions |

## 2. Scope and priorities

| Level | Scope | Decision if behind schedule |
|---|---|---|
| P0 | All graded requirements: four roles, registration and login, CRUD, search, reservations, borrowing and returning, reports, VI/EN interface, reading and listening with saved position, 100 real titles including 10 ebooks and 5 audiobooks | Protect time for testing and documentation. State clearly what is missing, if anything |
| P1 | The scope chosen to round out Folio: forgotten password, renewals, late fines, lost books, favorites, reviews, following, public profiles, collections and personal recommendations | Build one complete flow at a time, library operations first. List anything not yet accepted separately |
| P2 | Background color that adapts to the cover, sleep timer, drag-and-drop collections, year in review | Only once P0 and P1 are done |

**Assumption to verify early**: the 10 ebooks and 5 audiobooks belong to the 100-title catalog and may share titles. Prefer at least one title available in all three formats (*Pride and Prejudice*, *The Art of War*, *Alice's Adventures in Wonderland*, *A Study in Scarlet*, *The Time Machine*). Use openly licensed digital content (Project Gutenberg + local AAC narration) for the demo.

## 3. Phased plan

A row may be checked off only when the last column holds evidence. Once the data model is agreed, work on data, interface and documentation in parallel. Record a video and save the test results as soon as each flow is finished.

| Done | Phase | Dates | Outputs and acceptance criteria |
|---|---|---|---|
| [x] | 0 · Static review | Dec 17 | Identify what to keep, what to replace and the gaps below |
| [ ] | 1 · Requirements | Dec 17–18 | Done: permission matrix, lending rules ([requirements.md](docs/requirements.md)), book sources ([catalog-sources.md](docs/catalog-sources.md)), test-opened the 10 ebooks and played the 5 audiobooks. See the [supplied feedback and response](peer-review-response.md). The priorities above describe original delivery commitments. Use the [release priorities](requirements.md) for stabilization |
| [x] | 2 · Design | Dec 18–19 | ERD with relationship cardinalities, data dictionary for 28 tables, keys, indexes, 3NF explanation, and a *Pride and Prejudice* + `SHOW CREATE TABLE` cross-check in [database-design.md](docs/database-design.md) |
| [x] | 3 · Interface | Dec 19–20 | React + Vite (`frontend/src/`) with Midnight Amber, VI/EN, keyboard focus, responsive mobile/desktop, `npm run build` succeeds |
| [x] | 4 · MySQL | Dec 19–20 | Built from scratch: 28 tables, 3 views, 6 procedures (`SQL SECURITY DEFINER`), 3 triggers and 5 least-privilege accounts. Tests and benchmark run on MySQL 8.0.46; `SHOW GRANTS` captured on MySQL 9.7.2 (in [security-and-grants.md](docs/security-and-grants.md)) |
| [x] | 5 · Express | Dec 20–21 | Resource-based REST API (`backend/routes/*.js`), register/log in/log out/password recovery, permission checks, and `tests/library.test.js` passes |
| [x] | 6 · Reader | Dec 21–22 | Guests search/filter books; Readers place/cancel holds and renew; history isolated per owner (verified in tests) |
| [x] | 7 · Digital content | Dec 21–23 | Ebook reading (Lora, TOC, Midnight/Sepia/Paper), `.m4a` listening through the root player, saving and restoring the right chapter/position per account |
| [x] | 8 · Dashboard | Dec 21–23 | Librarian CRUD and loans/returns/fines, Admin management of permissions/policies/audit log, Chart.js charts + `DENSE_RANK()` matching the reconciliation queries (`tests/reports.test.js`) |
| [x] | 9 · Data and P1 | Dec 18–24 | Loaded all 100 titles / 233 copies / 10 ebooks / 5 audiobooks (15 `.m4a` + 100 `.svg`). All P1 flows pass acceptance in `tests/features-p1-and-digital.test.js` |
| [x] | 10 · Verification | Dec 23–26 | All 5 test suites pass (`npm run test:isolated`, 0 failed, 0 skipped) in [test-report.md](docs/test-report.md); benchmark on 100k loans for query A (17.6 ms → 0.058 ms, 303.4x) and 110k for B1/B2 in [benchmark-results.md](docs/benchmark-results.md) |
| [ ] | 11 · Handover | Dec 25–28 | Wrote [presentation-script.md](docs/presentation-script.md) and updated [README.md](README.md). Still to do: push to the team GitHub, export the 2 PDFs for Canvas (Dec 27) and rehearse the defense (Dec 28) |

**Dec 23 checkpoint**: the search → reserve → borrow → return → report update chain runs end to end and is verified automatically by `npm run test:isolated`.

## 4. Architecture and migration

| Location | Current state and plan |
|---|---|
| `backend/db.js`, `backend/setup.js` | Kept mysql2 and scrypt, split into 5 runtime roles (`folio_guest`, `folio_reader`, `folio_librarian`, `folio_admin`, `folio_auth`), backticks around `` `library` `` on MySQL 9.7 |
| `backend/server.js`, `backend/routes/` | Split into a resource-based REST API (`/books`, `/loans`, `/reservations`, `/editions`, `/collections`, `/reports/loans`, `/users`, `/policies`, `/audit-logs`) |
| `database/` | `schema.sql`, `views.sql`, `triggers.sql`, `procedures.sql`, `grants.sql`, `seed.sql`, `seed_catalog.sql`, `migrate_v1_to_v2.sql`, `reports.sql`, `benchmark.sql` |
| `frontend/src/` | React + Vite (`pages/`, `components/`, `context/`, `i18n/`, `styles/`), Midnight Amber + Chart.js, serves the `frontend/dist/` build from the same origin |
| `tests/` | `library.test.js`, `concurrency.test.js`, `security.test.js`, `reports.test.js`, `features-p1-and-digital.test.js`, run with `npm run test:isolated` |
| `docs/` | Completed `requirements.md`, `database-design.md`, `security-and-grants.md`, `benchmark-results.md`, `catalog-sources.md`, `test-report.md`, `presentation-script.md` |
