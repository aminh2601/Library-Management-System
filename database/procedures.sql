-- Stored Procedures for Folio Circulation & Fine Operations (SQL SECURITY DEFINER)
-- Must be called inside an explicit transaction.

DELIMITER $$

CREATE PROCEDURE checkout(IN p_copy INT, IN p_member INT, IN p_due DATE)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_book INT DEFAULT NULL;
  DECLARE v_copy_status VARCHAR(16) DEFAULT NULL;
  DECLARE v_archived BOOLEAN DEFAULT FALSE;
  DECLARE v_first_member INT DEFAULT NULL;
  DECLARE v_max_loans INT DEFAULT 5;
  DECLARE v_active_loans INT DEFAULT 0;

  DECLARE v_member INT DEFAULT NULL;

  SELECT id INTO v_member FROM users
  WHERE id = p_member AND active = TRUE AND role = 'member' FOR UPDATE;
  IF v_member IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid member';
  END IF;

  SELECT b.id, c.status, b.archived
    INTO v_book, v_copy_status, v_archived
  FROM books b
  JOIN copies c ON c.book_id = b.id
  WHERE c.id = p_copy
  FOR UPDATE;

  IF v_book IS NULL OR v_archived = TRUE OR v_copy_status <> 'available' OR p_due IS NULL OR p_due < CURDATE() THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid copy, unavailable copy, or invalid due date';
  END IF;

  SELECT CAST(COALESCE((SELECT policy_value FROM library_policies WHERE policy_key = 'max_active_loans'), '5') AS UNSIGNED)
    INTO v_max_loans;

  SELECT COUNT(*) INTO v_active_loans
  FROM loans
  WHERE member_id = p_member AND returned IS NULL AND status = 'open' FOR UPDATE;

  IF v_active_loans >= v_max_loans THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has reached the maximum active loans limit';
  END IF;

  SELECT member_id INTO v_first_member
  FROM reservations
  WHERE book_id = v_book
  ORDER BY id ASC
  LIMIT 1
  FOR UPDATE;

  IF v_first_member IS NOT NULL AND v_first_member <> p_member THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Serve the first reservation first';
  END IF;

  INSERT INTO loans (copy_id, member_id, borrowed, due, status)
  VALUES (p_copy, p_member, CURDATE(), p_due, 'open');

  DELETE FROM reservations
  WHERE book_id = v_book AND member_id = p_member;
END$$

CREATE PROCEDURE checkin(IN p_id INT)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_member INT DEFAULT NULL;
  DECLARE v_due DATE DEFAULT NULL;
  DECLARE v_days_late INT DEFAULT 0;
  DECLARE v_rate DECIMAL(12, 2) DEFAULT 2000.00;
  DECLARE v_fine_amount DECIMAL(12, 2) DEFAULT 0.00;

  SELECT member_id, due
    INTO v_member, v_due
  FROM loans
  WHERE id = p_id AND returned IS NULL AND status = 'open'
  FOR UPDATE;

  IF v_member IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No open loan found';
  END IF;

  UPDATE loans
  SET returned = CURDATE(), status = 'returned'
  WHERE id = p_id AND returned IS NULL;

  IF CURDATE() > v_due THEN
    SET v_days_late = DATEDIFF(CURDATE(), v_due);
    SELECT CAST(COALESCE((SELECT policy_value FROM library_policies WHERE policy_key = 'fine_per_day_vnd'), '2000') AS DECIMAL(12, 2))
      INTO v_rate;
    SET v_fine_amount = v_days_late * v_rate;

    IF v_fine_amount > 0 THEN
      INSERT INTO fines (loan_id, fine_type, amount, currency, status, notes)
      VALUES (p_id, 'overdue', v_fine_amount, 'VND', 'unpaid', CONCAT('Late by ', v_days_late, ' day(s)'));

      INSERT INTO notifications (user_id, kind, title, message)
      VALUES (
        v_member,
        'overdue_fine',
        'Overdue return fine',
        CONCAT('Loan #', p_id, ' was returned ', v_days_late, ' day(s) late. Fine: ', FORMAT(v_fine_amount, 0), ' VND.')
      );
    END IF;
  END IF;
END$$

CREATE PROCEDURE renew_loan(IN p_loan_id INT, IN p_actor_id INT, IN p_is_staff BOOLEAN)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_member INT DEFAULT NULL;
  DECLARE v_book INT DEFAULT NULL;
  DECLARE v_due DATE DEFAULT NULL;
  DECLARE v_returned DATE DEFAULT NULL;
  DECLARE v_status VARCHAR(16) DEFAULT NULL;
  DECLARE v_max_renewals INT DEFAULT 1;
  DECLARE v_renewal_days INT DEFAULT 7;
  DECLARE v_renewal_count INT DEFAULT 0;
  DECLARE v_waiting_count INT DEFAULT 0;
  DECLARE v_new_due DATE DEFAULT NULL;

  SELECT l.member_id, c.book_id, l.due, l.returned, l.status
    INTO v_member, v_book, v_due, v_returned, v_status
  FROM loans l
  JOIN copies c ON c.id = l.copy_id
  WHERE l.id = p_loan_id
  FOR UPDATE;

  IF v_member IS NULL OR v_returned IS NOT NULL OR v_status <> 'open' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No open loan found';
  END IF;

  IF NOT p_is_staff AND v_member <> p_actor_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Not authorized to renew this loan';
  END IF;

  SELECT id INTO v_book FROM books WHERE id = v_book FOR UPDATE;

  IF v_due < CURDATE() THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cannot renew an overdue loan';
  END IF;

  SELECT COUNT(*) INTO v_waiting_count
  FROM reservations
  WHERE book_id = v_book;

  IF v_waiting_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cannot renew while another reader has reserved this book';
  END IF;

  SELECT CAST(COALESCE((SELECT policy_value FROM library_policies WHERE policy_key = 'max_renewals'), '1') AS UNSIGNED)
    INTO v_max_renewals;
  SELECT CAST(COALESCE((SELECT policy_value FROM library_policies WHERE policy_key = 'renewal_days'), '7') AS UNSIGNED)
    INTO v_renewal_days;

  SELECT COUNT(*) INTO v_renewal_count
  FROM renewals
  WHERE loan_id = p_loan_id;

  IF v_renewal_count >= v_max_renewals THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Maximum renewal limit reached for this loan';
  END IF;

  SET v_new_due = DATE_ADD(v_due, INTERVAL v_renewal_days DAY);

  INSERT INTO renewals (loan_id, renewed_by, old_due, new_due)
  VALUES (p_loan_id, p_actor_id, v_due, v_new_due);

  UPDATE loans
  SET due = v_new_due
  WHERE id = p_loan_id;
END$$

CREATE PROCEDURE report_lost(IN p_loan_id INT, IN p_actor_id INT)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_copy INT DEFAULT NULL;
  DECLARE v_member INT DEFAULT NULL;
  DECLARE v_book INT DEFAULT NULL;
  DECLARE v_status VARCHAR(16) DEFAULT NULL;
  DECLARE v_returned DATE DEFAULT NULL;
  DECLARE v_cost DECIMAL(12, 2) DEFAULT 150000.00;

  SELECT l.copy_id, l.member_id, c.book_id, l.status, l.returned, COALESCE(NULLIF(b.replacement_cost, 0), 150000.00)
    INTO v_copy, v_member, v_book, v_status, v_returned, v_cost
  FROM loans l
  JOIN copies c ON c.id = l.copy_id
  JOIN books b ON b.id = c.book_id
  WHERE l.id = p_loan_id
  FOR UPDATE;

  IF v_copy IS NULL OR v_returned IS NOT NULL OR v_status <> 'open' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No open loan found';
  END IF;

  UPDATE loans
  SET returned = CURDATE(), status = 'lost'
  WHERE id = p_loan_id;

  UPDATE copies
  SET status = 'lost'
  WHERE id = v_copy;

  INSERT INTO fines (loan_id, fine_type, amount, currency, status, notes)
  VALUES (p_loan_id, 'lost', v_cost, 'VND', 'unpaid', CONCAT('Replacement fee for lost copy #', v_copy));

  INSERT INTO notifications (user_id, kind, title, message)
  VALUES (
    v_member,
    'lost_book_fine',
    'Lost copy replacement fee',
    CONCAT('Loan #', p_loan_id, ' (copy #', v_copy, ') was marked lost. Replacement fee: ', FORMAT(v_cost, 0), ' VND.')
  );

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    p_actor_id,
    'loan_reported_lost',
    'loans',
    CAST(p_loan_id AS CHAR),
    JSON_OBJECT('copy_id', v_copy, 'book_id', v_book, 'member_id', v_member, 'replacement_cost', v_cost)
  );
END$$

CREATE PROCEDURE settle_fine(IN p_fine_id INT, IN p_actor_id INT, IN p_status VARCHAR(16), IN p_notes VARCHAR(255))
SQL SECURITY DEFINER
BEGIN
  DECLARE v_current_status VARCHAR(16) DEFAULT NULL;
  DECLARE v_member INT DEFAULT NULL;

  IF p_status NOT IN ('paid', 'waived') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid settlement status';
  END IF;

  SELECT f.status, l.member_id
    INTO v_current_status, v_member
  FROM fines f JOIN loans l ON l.id = f.loan_id
  WHERE f.id = p_fine_id
  FOR UPDATE;

  IF v_current_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fine not found';
  END IF;

  IF v_current_status <> 'unpaid' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fine is already settled';
  END IF;

  UPDATE fines
  SET status = p_status, settled_at = NOW(), settled_by = p_actor_id, notes = COALESCE(NULLIF(p_notes, ''), notes)
  WHERE id = p_fine_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    p_actor_id,
    'fine_settled',
    'fines',
    CAST(p_fine_id AS CHAR),
    JSON_OBJECT('member_id', v_member, 'new_status', p_status)
  );
END$$

CREATE PROCEDURE place_reservation(IN p_book INT, IN p_member INT)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_archived BOOLEAN DEFAULT NULL;
  DECLARE v_member_ok BOOLEAN DEFAULT FALSE;

  -- Match checkout lock order before acquiring the book lock.
  SELECT TRUE INTO v_member_ok FROM users
  WHERE id = p_member AND role = 'member' AND active = TRUE FOR UPDATE;
  IF NOT v_member_ok THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Active member account required to reserve';
  END IF;

  SELECT archived INTO v_archived
  FROM books
  WHERE id = p_book
  FOR UPDATE;

  IF v_archived IS NULL OR v_archived = TRUE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Book not found or archived';
  END IF;

  INSERT INTO reservations (book_id, member_id)
  VALUES (p_book, p_member);
END$$

DELIMITER ;
