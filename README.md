# Folio · Hybrid Library Management System (COMP3030)

Folio is a full-stack **Hybrid Library Management System** supporting print circulation, multi-chapter ebook reading, and persistent audiobook streaming on top of a normalized **MySQL 8.0.46 (tested)** relational database, a modular **Express 5** REST API with least-privilege database roles, and a bilingual (**VI / EN**) **React + Vite** "Midnight Amber" web client.

---

See [hosted MySQL and Vercel setup](docs/hosting.md) and [release checks and deployment](docs/release.md) before upgrading or deploying.

## Windows demonstration on disposable MySQL

Use Node 24+, Chrome and MySQL Server with its command-line client. Adjust the bin path for your installation. Run from a clean checkout in PowerShell.

```powershell
$env:MYSQL_BIN_DIR = "C:\Program Files\MySQL\MySQL Server 8.0\bin"
npm.cmd ci
npm.cmd --prefix frontend ci
npm.cmd run build:vercel
npm.cmd run test:isolated
npm.cmd run start:local -- --seed-demo
```

The optional flag seeds only the new temporary server. Use the printed password for reader@folio.local, mai@example.test and linh@example.test. Expect 18 returned loans, three active including one overdue, reservations and personal activity. Dates are relative to the server day. Credentials and salts vary. Stop with Ctrl+C. The ten ebook and five audiobook editions contain sample excerpts only. See the [peer response](docs/peer-review-response.md) and [release checks](docs/release.md).

## Quick Start (Fresh Local MySQL 8.0.16+ / 9.7)

Use Node.js 24+ and a local MySQL server. Run from the repository root:

1. Install dependencies and build the frontend:
   ```bash
   npm install
   npm --prefix frontend install
   npm run build
   ```
2. Copy `.env.example` to `.env` and fill in:
   - `DB_PASSWORD` (16–100 letters, digits, `_`, or `-`)
   - `MYSQL_ROOT_PASSWORD`
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12–128 characters)
   - `FIELD_ENC_KEY` (64 hex chars for AES-256-GCM phone encryption, optional)
3. Initialize the database, views, triggers, stored procedures, 100/10/5 catalog, and 5 least-privilege MySQL runtime users (**once on a fresh instance**):
   ```bash
   npm run setup -- --demo-users
   ```
4. Remove `MYSQL_ROOT_PASSWORD` and `ADMIN_PASSWORD` from `.env`, then start the server:
   ```bash
   npm start
   ```
   Open `http://127.0.0.1:3000`.
   - Demo accounts (when `--demo-users` is passed): `librarian@folio.local` (Librarian), `reader@folio.local` (Reader), plus your configured `ADMIN_EMAIL`.

---

For an existing v2/v3 installation, back up first and follow the SQL and phone migration steps in [release.md](docs/release.md). The upgraded API requires authenticated GCM phone records.

## Isolated Verification & 100k Benchmark (Safe for Existing MySQL)

Both scripts automatically launch a temporary, isolated `mysqld` instance on a random loopback port in the OS temporary directory, run completely cleanly without touching any existing local MySQL server, and clean up afterward:

- **Run full automated integration test suite (0 skipped):**
  ```bash
  npm run test:isolated
  ```
- **Browser journeys and accessibility** with Chrome installed and MYSQL_BIN_DIR set, run `npm run build:vercel` then `npm run test:browser`.
- **Run 100,000+ synthetic loan performance benchmark & regenerate `docs/benchmark-results.md`:**
  ```bash
  npm run benchmark
  ```
- **Regenerate the 100-book / 10-ebook / 5-audiobook catalog, SVG covers, and `.m4a` audio:**
  ```bash
  npm run seed:generate
  ```

---

## Architecture Overview

| Layer | Highlights |
|---|---|
| `database/` | 28-table InnoDB schema (`schema.sql`), non-inflating views (`catalog`, `public_profiles`, `copy_availability`), `DELIMITER`-safe triggers & `SQL SECURITY DEFINER` procedures (`checkout`, `checkin`, `renew_loan`, `report_lost`, `settle_fine`, `place_reservation`), least-privilege grants (`grants.sql`), 100/10/5 seed (`seed_catalog.sql`). |
| `backend/` | Express 5 modular REST API (`routes/auth.js`, `catalog.js`, `digital.js`, `circulation.js`, `community.js`, `admin.js`), 5 role-scoped `mysql2` pools (`folio_guest`, `folio_reader`, `folio_librarian`, `folio_admin`, `folio_auth`), salted `scrypt`, SHA-256 sessions/resets, AES-256-GCM phone encryption, Helmet CSP, and rate limiting. |
| `frontend/` | React 19 + Vite 6 "Midnight Amber" UI (`#0D0D0D` / `#181715` / `#FFAA33`), Manrope + Lora typography, VI/EN i18n, persistent root `<audio>` player with sleep timer & speed controls, Ebook Reader, Library Hub, Public Profiles, and Staff/Admin Dashboard with Chart.js & `DENSE_RANK` analytics. |
| `tests/` | `library.test.js`, `concurrency.test.js`, `security.test.js`, `reports.test.js`, `features-p1-and-digital.test.js` using `node:test`. |

---

## Coursework Documentation

- [MASTER_PLAN.md](docs/MASTER_PLAN.md) — Project roadmap and milestone status
- [requirements.md](docs/requirements.md) — Functional/non-functional scope, 4-role matrix, and lending rules
- [database-design.md](docs/database-design.md) — Mermaid ERD, 28-table data dictionary, normalization review, and `SHOW CREATE TABLE` cross-check
- [security-and-grants.md](docs/security-and-grants.md) — Captured `SHOW GRANTS` and cryptographic design
- [benchmark-results.md](docs/benchmark-results.md) — 110,000-row `EXPLAIN ANALYZE` before/after & negative index analysis
- [catalog-sources.md](docs/catalog-sources.md) — Source & public-domain attribution for 100 books, 10 ebooks, 5 audiobooks
- [test-report.md](docs/test-report.md) — Automated verification summary
- [presentation-script.md](docs/presentation-script.md) — 12-minute defense script, Q&A prep, and peer-review log

---

## Team & Course Information

- **Course:** COMP3030 - Databases and Database Systems
- **Institution:** VinUniversity · Fall 2026
- **Team Members:**
  - Bui Anh Minh (`V202502451`)
  - Dang Tuan Kiet (`V202502041`)
  - Khuc Nhat Minh (`V202502361`)
  - Nguyen Hoang Minh Tri (`V202502318`)

### Team Roles

| Role | Member | Owns in the repository | Documentation | Presentation |
|---|---|---|---|---|
| 1 · Database design & catalog data | Dang Tuan Kiet | `database/schema.sql`, `views.sql`, `seed*.sql`, `catalog-data.js`, `scripts/generate-catalog.js` | [database-design.md](docs/database-design.md), [catalog-sources.md](docs/catalog-sources.md), ERD + DDL submission | 0:00–3:00 · Problem, architecture, 3NF design, catalog data |
| 2 · Circulation & transactions | Bui Anh Minh | `database/procedures.sql`, `triggers.sql`, `backend/routes/circulation.js`, `catalog.js`, `community.js`, `tests/library.test.js`, `tests/concurrency.test.js` | [requirements.md](docs/requirements.md) | 3:00–6:00 · Reservation queue, checkout/check-in, double-loan prevention |
| 3 · Frontend & digital content | Nguyen Hoang Minh Tri | `frontend/`, `backend/routes/digital.js`, `backend/media/`, browser tests | UI and accessibility section of the report, slide design | 6:00–9:00 · Ebook reader, persistent audiobook player, VI/EN interface |
| 4 · Security, reports & performance | Khuc Nhat Minh | `database/grants.sql`, `reports.sql`, `benchmark.sql`, `backend/routes/auth.js`, `admin.js`, `tests/security.test.js`, `tests/reports.test.js` | [security-and-grants.md](docs/security-and-grants.md), [benchmark-results.md](docs/benchmark-results.md), [test-report.md](docs/test-report.md) | 9:00–12:00 · Admin reports, least-privilege grants, `EXPLAIN ANALYZE` results, limitations |

All members share the peer-review log, the final report (each member writes the section for their role) and the presentation rehearsal.

> **Note on commit history:** Bui Anh Minh and Dang Tuan Kiet made most of the commits on behalf of the team, so commit authorship does not reflect each member's individual contribution. The roles above do.
