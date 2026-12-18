-- Least-Privilege MySQL Roles & Accounts for Folio
-- Executed by backend/setup.js with password substitution.
-- Notice: NONE of the web runtime accounts have DDL privileges (CREATE, ALTER, DROP, GRANT).

CREATE ROLE IF NOT EXISTS
  'folio_guest_role',
  'folio_reader_role',
  'folio_librarian_role',
  'folio_admin_role',
  'folio_auth_role';

-- 1. Guest Role: read-only on public catalog, editions, chapters, public profiles/collections, policies
GRANT SELECT ON `library`.books TO 'folio_guest_role';
GRANT SELECT ON `library`.authors TO 'folio_guest_role';
GRANT SELECT ON `library`.book_authors TO 'folio_guest_role';
GRANT SELECT ON `library`.categories TO 'folio_guest_role';
GRANT SELECT ON `library`.book_categories TO 'folio_guest_role';
GRANT SELECT ON `library`.publishers TO 'folio_guest_role';
GRANT SELECT ON `library`.copies TO 'folio_guest_role';
GRANT SELECT ON `library`.digital_editions TO 'folio_guest_role';
GRANT SELECT ON `library`.chapters TO 'folio_guest_role';
GRANT SELECT ON `library`.reviews TO 'folio_guest_role';
GRANT SELECT ON `library`.collections TO 'folio_guest_role';
GRANT SELECT ON `library`.collection_items TO 'folio_guest_role';
GRANT SELECT ON `library`.library_policies TO 'folio_guest_role';
GRANT SELECT ON `library`.user_follows TO 'folio_guest_role';
GRANT SELECT ON `library`.author_follows TO 'folio_guest_role';
GRANT SELECT ON `library`.catalog TO 'folio_guest_role';
GRANT SELECT ON `library`.public_profiles TO 'folio_guest_role';
GRANT SELECT ON `library`.copy_availability TO 'folio_guest_role';

-- 2. Reader Role: public catalog + self-scoped activity & community writes; renew_loan procedure only
GRANT 'folio_guest_role' TO 'folio_reader_role';
GRANT SELECT (id, name, email, role, active, bio, avatar_url, preferred_lang, phone_enc, phone_iv, profile_public, created_at, updated_at)
  ON `library`.users TO 'folio_reader_role';
GRANT UPDATE (name, bio, avatar_url, preferred_lang, profile_public, phone_enc, phone_iv)
  ON `library`.users TO 'folio_reader_role';
GRANT SELECT ON `library`.loans TO 'folio_reader_role';
GRANT SELECT ON `library`.renewals TO 'folio_reader_role';
GRANT SELECT ON `library`.fines TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.reservations TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.reading_progress TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.favorites TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.reviews TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.user_follows TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.author_follows TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.collections TO 'folio_reader_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.collection_items TO 'folio_reader_role';
GRANT SELECT ON `library`.notifications TO 'folio_reader_role';
GRANT UPDATE (is_read) ON `library`.notifications TO 'folio_reader_role';
GRANT INSERT ON `library`.audit_logs TO 'folio_reader_role';
GRANT EXECUTE ON PROCEDURE `library`.renew_loan TO 'folio_reader_role';
GRANT EXECUTE ON PROCEDURE `library`.place_reservation TO 'folio_reader_role';

-- 3. Librarian Role: catalog CRUD, member management, circulation & fine procedures; NO policy edit, NO audit log read
GRANT 'folio_guest_role' TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.books TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.authors TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.book_authors TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.categories TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.book_categories TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.publishers TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.copies TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.digital_editions TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.chapters TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.reservations TO 'folio_librarian_role';
GRANT SELECT (id, name, email, role, active, bio, avatar_url, preferred_lang, phone_enc, phone_iv, profile_public, created_at, updated_at)
  ON `library`.users TO 'folio_librarian_role';
GRANT INSERT ON `library`.users TO 'folio_librarian_role';
GRANT UPDATE (name, email, active, bio, avatar_url, preferred_lang, profile_public, phone_enc, phone_iv)
  ON `library`.users TO 'folio_librarian_role';
GRANT SELECT (user_id) ON `library`.sessions TO 'folio_librarian_role';
GRANT DELETE ON `library`.sessions TO 'folio_librarian_role';
GRANT SELECT ON `library`.roles TO 'folio_librarian_role';
GRANT SELECT ON `library`.loans TO 'folio_librarian_role';
GRANT SELECT ON `library`.renewals TO 'folio_librarian_role';
GRANT SELECT ON `library`.fines TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.reading_progress TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.favorites TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.reviews TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.user_follows TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.author_follows TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.collections TO 'folio_librarian_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.collection_items TO 'folio_librarian_role';
GRANT INSERT ON `library`.audit_logs TO 'folio_librarian_role';
GRANT SELECT, INSERT ON `library`.notifications TO 'folio_librarian_role';
GRANT UPDATE (is_read) ON `library`.notifications TO 'folio_librarian_role';
GRANT EXECUTE ON PROCEDURE `library`.checkout TO 'folio_librarian_role';
GRANT EXECUTE ON PROCEDURE `library`.checkin TO 'folio_librarian_role';
GRANT EXECUTE ON PROCEDURE `library`.renew_loan TO 'folio_librarian_role';
GRANT EXECUTE ON PROCEDURE `library`.report_lost TO 'folio_librarian_role';
GRANT EXECUTE ON PROCEDURE `library`.settle_fine TO 'folio_librarian_role';
GRANT EXECUTE ON PROCEDURE `library`.place_reservation TO 'folio_librarian_role';

-- 4. Admin Role: librarian privileges + user role governance, policies, and audit log reads (still NO DDL)
GRANT 'folio_librarian_role' TO 'folio_admin_role';
GRANT INSERT, UPDATE ON `library`.users TO 'folio_admin_role';
GRANT SELECT, INSERT, UPDATE ON `library`.library_policies TO 'folio_admin_role';
GRANT SELECT, INSERT ON `library`.audit_logs TO 'folio_admin_role';
GRANT SELECT, DELETE ON `library`.sessions TO 'folio_admin_role';

-- 5. Auth Pool Role: strictly authentication, sessions, and password recovery tokens
GRANT SELECT, INSERT, UPDATE ON `library`.users TO 'folio_auth_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.sessions TO 'folio_auth_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.password_reset_tokens TO 'folio_auth_role';
GRANT SELECT ON `library`.roles TO 'folio_auth_role';
GRANT INSERT ON `library`.audit_logs TO 'folio_auth_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.auth_limits TO 'folio_auth_role';
