-- Derived catalog & public profile views.
-- Per-book correlated subqueries ensure multi-author and multi-category books never inflate copy or loan counts.

CREATE VIEW catalog AS
SELECT
  b.id,
  b.title,
  b.subtitle,
  b.isbn,
  b.published,
  b.language,
  b.pages,
  b.publisher_id,
  p.name AS publisher,
  b.description,
  b.cover_url,
  b.cover_color,
  b.replacement_cost,
  b.source_attribution,
  b.archived,
  b.created_at,
  COALESCE(
    (SELECT c.name
     FROM categories c
     JOIN book_categories bc ON bc.category_id = c.id
     WHERE bc.book_id = b.id
     ORDER BY bc.is_primary DESC, c.name ASC
     LIMIT 1),
    'Uncategorized'
  ) AS category,
  COALESCE(
    (SELECT GROUP_CONCAT(c.name ORDER BY bc.is_primary DESC, c.name SEPARATOR ', ')
     FROM categories c
     JOIN book_categories bc ON bc.category_id = c.id
     WHERE bc.book_id = b.id),
    ''
  ) AS categories,
  COALESCE(
    (SELECT GROUP_CONCAT(a.name ORDER BY a.name SEPARATOR ', ')
     FROM authors a
     JOIN book_authors ba ON ba.author_id = a.id
     WHERE ba.book_id = b.id),
    ''
  ) AS authors,
  (SELECT COUNT(*) FROM copies cp WHERE cp.book_id = b.id AND cp.status <> 'retired') AS total,
  (SELECT COUNT(*)
   FROM copies cp
   LEFT JOIN loans l ON l.open_copy = cp.id
   WHERE cp.book_id = b.id AND cp.status = 'available' AND l.id IS NULL) AS available,
  (SELECT COUNT(*)
   FROM loans l
   JOIN copies cp ON l.copy_id = cp.id
   WHERE cp.book_id = b.id) AS popularity,
  EXISTS(SELECT 1 FROM copies cp WHERE cp.book_id = b.id AND cp.status <> 'retired') AS has_print,
  EXISTS(SELECT 1 FROM digital_editions de WHERE de.book_id = b.id AND de.format = 'ebook') AS has_ebook,
  EXISTS(SELECT 1 FROM digital_editions de WHERE de.book_id = b.id AND de.format = 'audiobook') AS has_audiobook,
  (SELECT de.id FROM digital_editions de WHERE de.book_id = b.id AND de.format = 'ebook' ORDER BY de.id LIMIT 1) AS ebook_edition_id,
  (SELECT de.id FROM digital_editions de WHERE de.book_id = b.id AND de.format = 'audiobook' ORDER BY de.id LIMIT 1) AS audiobook_edition_id,
  COALESCE((SELECT ROUND(AVG(r.rating), 2) FROM reviews r WHERE r.book_id = b.id), 0) AS avg_rating,
  (SELECT COUNT(*) FROM reviews r WHERE r.book_id = b.id) AS review_count
FROM books b
LEFT JOIN publishers p ON p.id = b.publisher_id;

CREATE VIEW public_profiles AS
SELECT
  id,
  name,
  role,
  bio,
  avatar_url,
  created_at
FROM users
WHERE active = TRUE AND profile_public = TRUE;

CREATE VIEW copy_availability AS
SELECT
  cp.id,
  cp.book_id,
  cp.barcode,
  cp.shelf_location,
  cp.status,
  (cp.status = 'available' AND l.id IS NULL) AS is_available
FROM copies cp
LEFT JOIN loans l ON l.open_copy = cp.id;
