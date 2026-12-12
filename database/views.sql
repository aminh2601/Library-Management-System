CREATE VIEW catalog AS
SELECT b.id,title,isbn,published,c.name category,
 (SELECT GROUP_CONCAT(a.name ORDER BY a.name SEPARATOR ', ') FROM authors a
 JOIN book_authors ba ON a.id=ba.author_id WHERE ba.book_id=b.id) authors,
 (SELECT COUNT(*) FROM copies WHERE book_id=b.id) total,
 (SELECT COUNT(*) FROM copies p LEFT JOIN loans l ON l.open_copy=p.id
 WHERE p.book_id=b.id AND l.id IS NULL) available,
 (SELECT COUNT(*) FROM loans l JOIN copies p ON l.copy_id=p.id WHERE p.book_id=b.id) popularity
FROM books b JOIN categories c ON b.category_id=c.id;
