-- Called inside a transaction. Serialize queue changes on the book row.
CREATE PROCEDURE checkout(IN p_copy INT, IN p_member INT, IN p_due DATE)
BEGIN
 DECLARE book INT;
 DECLARE first_member INT;
 SELECT b.id INTO book FROM books b JOIN copies c ON c.book_id=b.id WHERE c.id=p_copy FOR UPDATE;
 IF book IS NULL OR p_due<CURDATE() THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Invalid copy or due date';
 END IF;
 SELECT member_id INTO first_member FROM reservations WHERE book_id=book ORDER BY id LIMIT 1 FOR UPDATE;
 IF first_member IS NOT NULL AND first_member<>p_member THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Serve the first reservation first';
 END IF;
 INSERT INTO loans(copy_id,member_id,borrowed,due) VALUES(p_copy,p_member,CURDATE(),p_due);
 DELETE FROM reservations WHERE book_id=book AND member_id=p_member;
END;
CREATE PROCEDURE checkin(IN p_id INT)
BEGIN
 UPDATE loans SET returned=CURDATE() WHERE id=p_id AND returned IS NULL;
 IF ROW_COUNT()=0 THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='No open loan found';
 END IF;
END;
