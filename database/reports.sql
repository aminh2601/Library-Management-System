-- Reference Reporting Queries for Folio (COMP3030)
-- Demonstrates GROUP BY (daily/monthly/annual), DENSE_RANK() per period, and anti-double-counting CTEs.

-- 1. Daily borrowing counts
SELECT
  DATE_FORMAT(borrowed, '%Y-%m-%d') AS period,
  COUNT(*) AS loan_count
FROM loans
GROUP BY DATE_FORMAT(borrowed, '%Y-%m-%d')
ORDER BY period ASC;

-- 2. Monthly borrowing counts & top books per month using DENSE_RANK()
-- Notice: loans are aggregated per book_id BEFORE formatting/joining authors or categories.
WITH book_period_loans AS (
  SELECT
    DATE_FORMAT(l.borrowed, '%Y-%m') AS period,
    c.book_id,
    COUNT(*) AS loan_count
  FROM loans l
  JOIN copies c ON c.id = l.copy_id
  GROUP BY DATE_FORMAT(l.borrowed, '%Y-%m'), c.book_id
),
ranked_books AS (
  SELECT
    bpl.period,
    bpl.book_id,
    b.title,
    bpl.loan_count,
    DENSE_RANK() OVER (PARTITION BY bpl.period ORDER BY bpl.loan_count DESC) AS period_rank
  FROM book_period_loans bpl
  JOIN books b ON b.id = bpl.book_id
)
SELECT period, period_rank, book_id, title, loan_count
FROM ranked_books
WHERE period_rank <= 5
ORDER BY period DESC, period_rank ASC, title ASC;

-- 3. Annual borrowing counts & reconciliation against raw loans table
SELECT
  DATE_FORMAT(borrowed, '%Y') AS period,
  COUNT(*) AS loan_count
FROM loans
GROUP BY DATE_FORMAT(borrowed, '%Y')
ORDER BY period ASC;

SELECT COUNT(*) AS raw_loan_total FROM loans;
