-- Folio Benchmark Reference Script (COMP3030)
-- Designed for a separate `library_bench` database containing 100,000 synthetic loans.

-- Query A: Member loan history within a date range (benefits strongly from idx_loans_member_borrowed)
EXPLAIN ANALYZE
SELECT l.id, l.copy_id, l.borrowed, l.due, l.returned, l.status
FROM loans l
WHERE l.member_id = 42
  AND l.borrowed BETWEEN '2025-01-01' AND '2025-12-31'
ORDER BY l.borrowed DESC;

-- Query B1: Low-selectivity filter (~98% returned) where a secondary index does NOT help
EXPLAIN ANALYZE
SELECT COUNT(*)
FROM loans
WHERE status = 'returned';

-- Query B2: Leading wildcard LIKE where B-Tree index idx_books_title cannot be used
EXPLAIN ANALYZE
SELECT id, title
FROM books
WHERE title LIKE '%History%';
