-- Run once on v4. Resolve any listed conflicts manually before retrying.
SELECT book_id FROM book_categories GROUP BY book_id
HAVING SUM(is_primary <> 0)>1 OR SUM(is_primary NOT IN (0,1))>0;
ALTER TABLE book_categories
  ADD CONSTRAINT chk_primary_flag CHECK (is_primary IN (0,1)),
  ADD primary_marker INT GENERATED ALWAYS AS (IF(is_primary,1,NULL)) VIRTUAL,
  ADD UNIQUE KEY uq_primary_category (book_id, primary_marker);
