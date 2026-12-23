# Folio — Security Architecture & Least-Privilege MySQL Grants

## 1. Least-Privilege Database Role Separation

Unlike single-credential web apps, Folio separates installation (`root` in `backend/setup.js`) from five dedicated MySQL runtime accounts on `127.0.0.1` (`backend/db.js`). **None of the web runtime accounts have DDL privileges (`CREATE`, `ALTER`, `DROP`, `GRANT`, `ALL PRIVILEGES`).**

- `folio_auth`: Used solely for authentication (`users`, `sessions`, `password_reset_tokens`, `roles`, and `INSERT` on `audit_logs`).
- `folio_guest`: Read-only `SELECT` on public catalog tables/views (`books`, `authors`, `categories`, `publishers`, `digital_editions`, `chapters`, `catalog`, `copy_availability`, `public_profiles`, `reviews`, `collections`, `library_policies`). Cannot query `users`, `sessions`, `loans`, `fines`, `reservations`, or `audit_logs`.
- `folio_reader`: Inherits guest reads; adds `SELECT` on own circulation tables (`loans`, `renewals`, `fines`), `SELECT/INSERT/UPDATE/DELETE` on reader activity (`reservations`, `reading_progress`, `favorites`, `reviews`, `collections`, `collection_items`, `user_follows`, `author_follows`), column-restricted `SELECT/UPDATE` on `users` (excluding `password_hash`, `role`, `active`), and `EXECUTE` **only** on `place_reservation` and `renew_loan`.
- `folio_librarian`: Catalog CRUD + member management (`role='member'` enforced at API) + `EXECUTE` on `checkout`, `checkin`, `renew_loan`, `report_lost`, `settle_fine`, `place_reservation`. Cannot `UPDATE` `library_policies` or `SELECT` `audit_logs`.
- `folio_admin`: Inherits librarian privileges + `SELECT/INSERT/UPDATE` on `library_policies`, `SELECT/INSERT` on `audit_logs`, `SELECT/DELETE` on `sessions`, and full `INSERT/UPDATE` on `users`. Still **no DDL privileges**.

---

## 2. Captured `SHOW GRANTS` Output (MySQL 9.7.2)

### `folio_guest@127.0.0.1`
```sql
GRANT USAGE ON *.* TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`author_follows` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`authors` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`book_authors` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`book_categories` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`books` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`catalog` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`categories` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`chapters` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`collection_items` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`collections` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`copies` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`copy_availability` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`digital_editions` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`library_policies` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`public_profiles` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`publishers` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`reviews` TO `folio_guest`@`127.0.0.1`
GRANT SELECT ON `library`.`user_follows` TO `folio_guest`@`127.0.0.1`
GRANT `folio_guest_role`@`%` TO `folio_guest`@`127.0.0.1`
```

### `folio_reader@127.0.0.1`
```sql
GRANT USAGE ON *.* TO `folio_reader`@`127.0.0.1`
GRANT INSERT ON `library`.`audit_logs` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`author_follows` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`authors` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`book_authors` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`book_categories` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`books` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`catalog` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`categories` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`chapters` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`collection_items` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`collections` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`copies` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`copy_availability` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`digital_editions` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`favorites` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`fines` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`library_policies` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`loans` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, UPDATE (`is_read`) ON `library`.`notifications` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`public_profiles` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`publishers` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`reading_progress` TO `folio_reader`@`127.0.0.1`
GRANT SELECT ON `library`.`renewals` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`reservations` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`reviews` TO `folio_reader`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`user_follows` TO `folio_reader`@`127.0.0.1`
GRANT SELECT (`active`, `avatar_url`, `bio`, `created_at`, `email`, `id`, `name`, `phone_enc`, `phone_iv`, `preferred_lang`, `profile_public`, `role`, `updated_at`), UPDATE (`avatar_url`, `bio`, `name`, `phone_enc`, `phone_iv`, `preferred_lang`, `profile_public`) ON `library`.`users` TO `folio_reader`@`127.0.0.1`
GRANT EXECUTE ON PROCEDURE `library`.`place_reservation` TO `folio_reader`@`127.0.0.1`
GRANT EXECUTE ON PROCEDURE `library`.`renew_loan` TO `folio_reader`@`127.0.0.1`
GRANT `folio_reader_role`@`%` TO `folio_reader`@`127.0.0.1`
```

### `folio_librarian@127.0.0.1` (Key Procedure & Table Scope)
- Full `SELECT, INSERT, UPDATE, DELETE` on catalog tables (`books`, `authors`, `book_authors`, `categories`, `book_categories`, `publishers`, `copies`, `digital_editions`, `chapters`, `reservations`).
- Column-scoped `SELECT` (no `password_hash`) and `UPDATE` (no `role`) on `users`.
- `EXECUTE` on `checkout`, `checkin`, `renew_loan`, `report_lost`, `settle_fine`, `place_reservation`.
- **Denied:** `SELECT` on `audit_logs`, `UPDATE` on `library_policies`, all DDL.

### `folio_admin@127.0.0.1`
- Inherits `folio_librarian_role`, plus `SELECT, INSERT, UPDATE` on `library_policies`, `SELECT, INSERT` on `audit_logs`, `SELECT, DELETE` on `sessions`, and `INSERT, UPDATE` on `users`. **Zero DDL.**

### `folio_auth@127.0.0.1`
```sql
GRANT USAGE ON *.* TO `folio_auth`@`127.0.0.1`
GRANT INSERT ON `library`.`audit_logs` TO `folio_auth`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`password_reset_tokens` TO `folio_auth`@`127.0.0.1`
GRANT SELECT ON `library`.`roles` TO `folio_auth`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE, DELETE ON `library`.`sessions` TO `folio_auth`@`127.0.0.1`
GRANT SELECT, INSERT, UPDATE ON `library`.`users` TO `folio_auth`@`127.0.0.1`
GRANT `folio_auth_role`@`%` TO `folio_auth`@`127.0.0.1`
```

---

## 3. Cryptography & Secret Management

- **Passwords (`backend/db.js`):** 16-byte random hex salt + 64-byte `scrypt` key derivation (`salt:derivedHex`), compared via `crypto.timingSafeEqual`.
- **Sessions & Password Reset Tokens:** 32-byte random CSPRNG token transmitted in cookie or email; only its SHA-256 hex digest is stored in `sessions.token` (8h TTL) and `password_reset_tokens.token_hash` (30m TTL, single-use `used_at`, invalidates all sessions on reset).
- **Phone encryption** uses Node AES-256-GCM. HKDF-SHA256 derives a separate key from FIELD_ENC_KEY with the label folio.phone.v1. Each write gets a fresh 12-byte nonce in phone_iv. The final 16 bytes of phone_enc are the authentication tag. The immutable decimal user ID is authenticated as associated data. Record swaps and edits fail closed. The runtime rejects legacy 16-byte CBC IVs. See [migration](release.md).
- **Audit Log Sanitization:** `sanitizeAuditDetails()` in `backend/middleware/validate.js` strips `password`, `password_hash`, `token`, `phone`, `sid`, and `secret` keys before persisting JSON details.

## Current grant changes

The captured grants above are historical. The auth role additionally reads and writes auth_limits. Librarians can select the session user_id for targeted revocation, without access to token values. Remote setup creates SSL-required accounts for exact source addresses. Check existing accounts independently because CREATE USER IF NOT EXISTS does not rotate or harden accounts already present.

## COMP3030 compliance boundary

The literal requirement to use MySQL encryption functions remains unmet. Node derives password hashes with scrypt and encrypts phone numbers with authenticated AES-256-GCM before storage. MySQL SHA2 for rate-limit keys is hashing. No AES_ENCRYPT or AES_DECRYPT call protects phone data. Confirm whether the assessor accepts this design. Keep FIELD_ENC_KEY outside MySQL and use distinct runtime passwords for deployment.

[Grants](../database/grants.sql) allow readers to execute place_reservation and renew_loan. Librarians can execute all six procedures and admins inherit that role. Guest and auth accounts have no circulation execution rights. These shared pools grant table, column and routine access. They cannot identify the signed-in record owner. The API must derive member IDs and staff flags from the session and enforce collection visibility and ownership. A leaked pool credential can bypass application checks. See [security tests](../tests/security.test.js) and [cross-user checks](../tests/features-p1-and-digital.test.js).
