# Folio Query Performance Benchmark Results (MySQL 9.7)

Generated deterministically on a separate `library_bench` database (**110,000** total synthetic loans across 500 members and 233 copies, Mulberry32 seed `20261217`).

## 1. Benchmark A: Member Loan History by Date Range

**Query:**
```sql
SELECT l.id, l.copy_id, l.borrowed, l.due, l.returned, l.status
FROM loans l
WHERE l.member_id = 43
  AND l.borrowed BETWEEN '2025-01-01' AND '2025-12-31'
ORDER BY l.borrowed DESC;
```

| Metric | Without `idx_loans_member_borrowed` | With `idx_loans_member_borrowed (member_id, borrowed)` | Improvement |
|---|---|---|---|
| Median Execution Time (5 runs after 1 warmup) | **17.6 ms** | **0.039 ms** | **451.3x faster** |
| All 5 Runs (ms) | 17.6, 17.5, 17.6, 17.7, 17.7 | 0.046, 0.043, 0.039, 0.039, 0.039 | — |
| Rows Returned | 37 | 37 | Exact match |
| Bulk Write Overhead (5,000-row `INSERT`) | 134.02 ms | 149.77 ms | +15.75 ms index maintenance |

### `EXPLAIN ANALYZE` Before Optimization (No Composite Index)

```text
-> Sort: l.borrowed DESC  (cost=10073 rows=100010) (actual time=17.7..17.7 rows=37 loops=1)
    -> Filter: ((l.member_id = 43) and (l.borrowed between '2025-01-01' and '2025-12-31'))  (cost=10073 rows=100010) (actual time=0.76..17.7 rows=37 loops=1)
        -> Table scan on l  (cost=10073 rows=100010) (actual time=0.655..15.4 rows=100000 loops=1)

```

### `EXPLAIN ANALYZE` After Optimization (`idx_loans_member_borrowed (member_id, borrowed)`)

```text
-> Index range scan on l using idx_loans_member_borrowed over (member_id = 43 AND '2025-01-01' <= borrowed <= '2025-12-31') (reverse), with index condition: ((l.member_id = 43) and (l.borrowed between '2025-01-01' and '2025-12-31'))  (cost=16.9 rows=37) (actual time=0.0364..0.0388 rows=37 loops=1)

```

## 2. Benchmark B: Cases Where an Index Does NOT Improve Performance

### B1. Low-Selectivity Predicate (`SELECT MAX(due) FROM loans WHERE status = 'returned'`, ~100% of rows)
Adding a secondary index `idx_bench_status (status)` on a low-selectivity column (`status = 'returned'` matching all 110,000 rows) caused MySQL to perform 110,000 random secondary-index lookups (**66 ms**), which is **slower** than a sequential table scan (**17.6 ms** on 100k rows) and adds write overhead.

- **Median Execution Time:** 66 ms

```text
-> Aggregate: max(loans.due)  (cost=18476 rows=1) (actual time=65.7..65.7 rows=1 loops=1)
    -> Index lookup on loans using idx_bench_status (status = 'returned')  (cost=5776 rows=55115) (actual time=2.96..63.1 rows=110000 loops=1)

```

### B2. Leading Wildcard Search (`title LIKE '%History%'`)
A standard B-Tree index (`idx_books_title`) supports prefix lookups (`'History%'`) but cannot narrow down a leading wildcard (`'%History%'`), resulting in a full index/table scan. For keyword search at scale, `FULLTEXT KEY ft_books_title_desc (title, description)` with `MATCH ... AGAINST` is provided in `schema.sql`.

- **Median Execution Time:** 0.03 ms

```text
-> Filter: (books.title like '%History%')  (cost=11 rows=11.1) (actual time=0.00571..0.0306 rows=4 loops=1)
    -> Covering index scan on books using idx_books_title  (cost=11 rows=100) (actual time=0.00467..0.0177 rows=100 loops=1)

```
