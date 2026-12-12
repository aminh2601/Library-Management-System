CREATE TRIGGER validate_member BEFORE INSERT ON loans FOR EACH ROW
BEGIN
 IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.member_id AND role='member' AND active) THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Choose an active member';
 END IF;
END;
