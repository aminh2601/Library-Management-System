-- Migration guide script: v1 single category_id -> v2 many-to-many book_categories
-- Run only when upgrading an existing v1 database before dropping books.category_id.

CREATE TABLE IF NOT EXISTS book_categories (
  book_id INT NOT NULL,
  category_id INT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (book_id, category_id),
  CONSTRAINT fk_bc_book_mig FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  CONSTRAINT fk_bc_category_mig FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO book_categories (book_id, category_id, is_primary)
SELECT id, category_id, TRUE
FROM books
WHERE category_id IS NOT NULL;

-- After verifying counts match, drop legacy FK & column:
-- ALTER TABLE books DROP FOREIGN KEY books_ibfk_1, DROP COLUMN category_id;
