-- Database Triggers for Folio Library Management System

DELIMITER $$

CREATE TRIGGER validate_member
BEFORE INSERT ON loans
FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.member_id AND role = 'member' AND active = TRUE
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Choose an active member';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM copies WHERE id = NEW.copy_id AND status = 'available'
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Copy is not available for borrowing';
  END IF;
END$$

CREATE TRIGGER validate_reservation_member
BEFORE INSERT ON reservations
FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM users WHERE id = NEW.member_id AND role = 'member' AND active = TRUE
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only active members can place reservations';
  END IF;
END$$

CREATE TRIGGER audit_policy_update
AFTER UPDATE ON library_policies
FOR EACH ROW
BEGIN
  IF OLD.policy_value <> NEW.policy_value THEN
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
    VALUES (
      NULL,
      'policy_updated_db',
      'library_policies',
      NEW.policy_key,
      JSON_OBJECT('old_value', OLD.policy_value, 'new_value', NEW.policy_value)
    );
  END IF;
END$$

DELIMITER ;
