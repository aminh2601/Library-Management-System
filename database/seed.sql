INSERT INTO roles VALUES ('admin'),('librarian'),('member');
INSERT INTO categories(name) VALUES ('Fiction'),('Science');
INSERT INTO authors(name) VALUES ('Jane Austen'),('Carl Sagan');
INSERT INTO books(title,isbn,published,category_id) VALUES
 ('Pride and Prejudice','9780141439518',1813,1),('Cosmos','9780345331359',1980,2);
INSERT INTO book_authors VALUES (1,1),(2,2);
INSERT INTO copies(book_id) VALUES (1),(1),(2);
