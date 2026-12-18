-- Run offline once after v3 on a backed-up instance.
ALTER TABLE loans ADD INDEX idx_loan_history_cover (copy_id,member_id,borrowed);
ALTER TABLE loans DROP INDEX idx_loans_copy, RENAME INDEX idx_loan_history_cover TO idx_loans_copy;

SOURCE database/auth_limits.sql
DROP PROCEDURE IF EXISTS checkout;
DROP PROCEDURE IF EXISTS checkin;
DROP PROCEDURE IF EXISTS renew_loan;
DROP PROCEDURE IF EXISTS report_lost;
DROP PROCEDURE IF EXISTS settle_fine;
DROP PROCEDURE IF EXISTS place_reservation;
SOURCE database/procedures.sql
SOURCE database/grants.sql
