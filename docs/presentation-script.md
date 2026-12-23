# Folio — 12-Minute Defense Script & Q&A Prep

## 1. Minute-by-Minute Demo Script (12 Minutes)

| Time | Segment | Live Actions & Evidence |
|---|---|---|
| **0:00 – 2:00** | Problem, Architecture & 3NF Design | Present Hybrid Library goal (Print + Ebook + Audiobook). Walk through Mermaid ERD (`books` vs `copies`, `digital_editions` → `chapters`, `reading_progress`) and 3NF justification in [database-design.md](database-design.md). |
| **2:00 – 4:00** | Catalog CRUD & Real 100/10/5 Data | Librarian signs in on Staff Desk, creates a sample book, edits it, searches/filters by All/Print/Ebook/Audio, and deletes the unused sample book. Reader searches *Pride and Prejudice* (triple-format) and places a reservation. |
| **4:00 – 6:00** | Transactions, Concurrency & Queue | Demonstrate FIFO reservation queue enforcement (checkout to non-queued member rejected `409`), checkout to queued Reader succeeds, return book (`checkin()`), and show `open_copy` generated unique key preventing double-loans. |
| **6:00 – 8:00** | Ebook Reader & Persistent Audiobook Player | Open *Pride and Prejudice* Ebook Reader (Lora serif, Midnight/Sepia theme), scroll and reload to prove exact progress resume. Start Audiobook chapter playback, navigate across routes while audio keeps playing, reload and resume exact second. |
| **8:00 – 10:00** | Admin Reports & Least-Privilege Security | Admin opens Reports tab (Daily/Monthly/Annual Chart.js + `DENSE_RANK` top books + reconciliation banner matching `COUNT(*) FROM loans`). Show `SHOW GRANTS` for `folio_guest`/`folio_reader`/`folio_librarian`/`folio_admin` and live 403/DB-denial proof. |
| **10:00 – 12:00** | Benchmark Results, Limits & Q&A | Present `EXPLAIN ANALYZE` before/after (`17.6 ms → 0.058 ms`, 303.4x speedup on 100,000 loans, MySQL 8.0.46) plus the negative low-selectivity case on 110,000 loans (`56.9 ms` with `idx_bench_status`; an `IGNORE INDEX` rerun shows the full table scan is ~2.8x faster than using the index), state limitations, and transition to Q&A. |

## 2. Prepared Q&A Talking Points

1. **Why keep `books` separate from `copies` and `digital_editions`?**
   One intellectual title (`books`) can have multiple physical items (`copies` with individual barcodes/statuses) and multiple digital manifestations (`ebook`, `audiobook`). Separating them avoids duplicating title/author metadata (3NF) and lets `loans` track specific physical copies.
2. **How do you prevent double-borrowing a copy under concurrency?**
   `checkout()` takes `SELECT ... FOR UPDATE` locks in a fixed order: the member's `users` row, then the `books`/`copies` row, then the member's open `loans`, then the head of the `reservations` queue (`place_reservation` locks in the same `users` → `books` order, so the two procedures cannot deadlock on each other). On top of that, `loans.open_copy` is a `STORED UNIQUE` generated column (`IF(returned IS NULL AND status = 'open', copy_id, NULL)`), guaranteeing at the storage-engine level that at most one open loan can exist per copy while preserving unlimited historical returns (`NULL`s are distinct in SQL `UNIQUE`).
3. **Why did multi-author books not inflate borrowing counts in reports?**
   In both `catalog` view and `GET /api/reports/loans`, loans are aggregated per `book_id` inside a CTE (`book_period_loans`) or correlated subquery **before** joining `book_authors` or `book_categories`.
4. **Why does Folio use 5 MySQL accounts instead of 1?**
   Defense in depth: even if a bug occurred in a guest or reader endpoint, `folio_guest` has zero access to `users`/`loans`/`sessions`, `folio_reader` cannot read `password_hash` or execute `checkout`/`checkin`, and **none** of the 5 web accounts possess DDL privileges (`CREATE`/`ALTER`/`DROP`).
5. **When does an index hurt rather than help?**
   When the predicate matches almost every row. `SELECT MAX(due) FROM loans WHERE status = 'returned'` matches all 110,000 synthetic loans. In a control rerun, the same query with `idx_bench_status` took 247 ms, while `IGNORE INDEX (idx_bench_status)` (full table scan) took 88.8 ms, so the index made it about 2.8x slower: one index lookup plus one row fetch per entry costs more than a single sequential scan. (That rerun was on a different machine and MySQL 26.7.0, so compare the ratio, not the absolute times, with the 56.9 ms in the main report.) Indexes also add write cost: in the main run a 5,000-row insert took 148.22 ms with `idx_loans_member_borrowed` vs 125.73 ms without. That is a single measurement that also re-adds the `fk_loans_member` foreign key, so treat it as indicative only.

## 3. Peer response

Show one title across print, ebook and audiobook sample excerpts. Demonstrate saved progress, then explain how it informs discovery. Use the [peer response](peer-review-response.md) for the measured comparison and its limitations. Both collaborative and hybrid ranking recovered all three deliberately paired examples at rank one.
