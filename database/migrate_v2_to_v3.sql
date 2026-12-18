-- Run offline after backup. Stop on first error. MySQL DDL commits implicitly.
DELIMITER $$
CREATE PROCEDURE normalize_fines()
BEGIN
  IF EXISTS (SELECT 1 FROM fines f LEFT JOIN loans l ON l.id=f.loan_id
             WHERE l.id IS NULL OR l.member_id <> f.member_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Resolve inconsistent fine ownership before migration';
  END IF;
  ALTER TABLE fines DROP FOREIGN KEY fk_fines_member,
    DROP INDEX idx_fines_member_status, DROP COLUMN member_id;
END$$
DELIMITER ;
CALL normalize_fines();
DROP PROCEDURE normalize_fines;
DROP PROCEDURE IF EXISTS checkout;
DROP PROCEDURE IF EXISTS checkin;
DROP PROCEDURE IF EXISTS renew_loan;
DROP PROCEDURE IF EXISTS report_lost;
DROP PROCEDURE IF EXISTS settle_fine;
DROP PROCEDURE IF EXISTS place_reservation;
SOURCE database/procedures.sql
SOURCE database/auth_limits.sql
SOURCE database/grants.sql
