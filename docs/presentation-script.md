# Folio — 12-Minute Defense Script & Q&A Prep

## 1. Minute-by-Minute Demo Script (12 Minutes)

| Time | Segment | Live Actions & Evidence |
|---|---|---|
| **0:00 – 2:00** | Problem, Architecture & 3NF Design | Present Hybrid Library goal (Print + Ebook + Audiobook). Walk through Mermaid ERD (`books` vs `copies`, `digital_editions` → `chapters`, `reading_progress`) and 3NF justification in [database-design.md](file:///Users/cuki2910/Downloads/Library-Management-System-main/docs/database-design.md). |
| **2:00 – 4:00** | Catalog CRUD & Real 100/10/5 Data | Librarian signs in on Staff Desk, creates a sample book, edits it, searches/filters by All/Print/Ebook/Audio, and deletes the unused sample book. Reader searches *Pride and Prejudice* (triple-format) and places a reservation. |
| **4:00 – 6:00** | Transactions, Concurrency & Queue | Demonstrate FIFO reservation queue enforcement (checkout to non-queued member rejected `409`), checkout to queued Reader succeeds, return book (`checkin()`), and show `open_copy` generated unique key preventing double-loans. |
| **6:00 – 8:00** | Ebook Reader & Persistent Audiobook Player | Open *Pride and Prejudice* Ebook Reader (Lora serif, Midnight/Sepia theme), scroll and reload to prove exact progress resume. Start Audiobook chapter playback, navigate across routes while audio keeps playing, reload and resume exact second. |
| **8:00 – 10:00** | Admin Reports & Least-Privilege Security | Admin opens Reports tab (Daily/Monthly/Annual Chart.js + `DENSE_RANK` top books + reconciliation banner matching `COUNT(*) FROM loans`). Show `SHOW GRANTS` for `folio_guest`/`folio_reader`/`folio_librarian`/`folio_admin` and live 403/DB-denial proof. |
| **10:00 – 12:00** | Benchmark Results, Limits & Q&A | Present `EXPLAIN ANALYZE` before/after (`17.6 ms → 0.039 ms`, 451.3x speedup on 100k loans) plus the negative low-selectivity case (`66 ms`), state limitations, and transition to Q&A. |

## 2. Prepared Q&A Talking Points

1. **Why keep `books` separate from `copies` and `digital_editions`?**
   One intellectual title (`books`) can have multiple physical items (`copies` with individual barcodes/statuses) and multiple digital manifestations (`ebook`, `audiobook`). Separating them avoids duplicating title/author metadata (3NF) and lets `loans` track specific physical copies.
2. **How do you prevent double-borrowing a copy under concurrency?**
   `checkout()` locks the `books` and `copies` rows with `SELECT ... FOR UPDATE`, and `loans.open_copy` is a `STORED UNIQUE` generated column (`IF(returned IS NULL AND status = 'open', copy_id, NULL)`), guaranteeing at the storage-engine level that at most one open loan can exist per copy while preserving unlimited historical returns (`NULL`s are distinct in SQL `UNIQUE`).
3. **Why did multi-author books not inflate borrowing counts in reports?**
   In both `catalog` view and `GET /api/reports/loans`, loans are aggregated per `book_id` inside a CTE (`book_period_loans`) or correlated subquery **before** joining `book_authors` or `book_categories`.
4. **Why does Folio use 5 MySQL accounts instead of 1?**
   Defense in depth: even if a bug occurred in a guest or reader endpoint, `folio_guest` has zero access to `users`/`loans`/`sessions`, `folio_reader` cannot read `password_hash` or execute `checkout`/`checkin`, and **none** of the 5 web accounts possess DDL privileges (`CREATE`/`ALTER`/`DROP`).
5. **When does an index hurt rather than help?**
   As measured in our 110k-row benchmark, indexing low-selectivity `status = 'returned'` caused 110,000 random secondary-index lookups (`66 ms`), slower than a sequential table scan (`17.6 ms`), and increased bulk `INSERT` time (`134.02 ms → 149.77 ms`).

## 3. Peer Review Log Template (Due Dec 18, 2026)

| Date | Reviewer Group | Feedback Received | Decision & Rationale | Status |
|---|---|---|---|---|
| 2026-12-18 | *TBD on Canvas* | *Record peer comments here* | *Adopted / Deferred + reason* | Pending review |
