# Folio — Database Design and Normalization Review

## Core relationships

```mermaid
erDiagram
  users ||--o{ loans : borrows
  books ||--o{ copies : stocks
  copies ||--o{ loans : circulates
  loans ||--o{ fines : incurs
  users ||--o{ reservations : queues
  books ||--o{ reservations : receives
  books ||--o{ digital_editions : offers
  digital_editions ||--o{ chapters : contains
  chapters ||--o{ reading_progress : records
  users ||--o{ reading_progress : saves
```

| Domain | Tables |
|---|---|
| Identity and access | roles, users, sessions, password_reset_tokens, auth_limits |
| Catalog and inventory | publishers, authors, categories, books, book_authors, book_categories, copies |
| Circulation | loans, reservations, library_policies, renewals, fines |
| Digital access | digital_editions, chapters, reading_progress |
| Community | favorites, reviews, user_follows, author_follows, collections, collection_items |
| Operations | audit_logs, notifications |

The two catalog junctions allow many credits and classifications without duplicating titles. Copies can circulate independently. Renewal and fine rows preserve events and amounts across policy changes. The full diagram includes the independent policy store and rate counters.

## 1. Entity-Relationship Diagram (28 Tables)

```mermaid
erDiagram
  library_policies {
    varchar policy_key PK
    varchar policy_value
  }
  auth_limits {
    binary bucket PK
    bigint window_start
    int hits
  }
  roles ||--o{ users : grants
  users ||--o{ sessions : owns
  users ||--o{ password_reset_tokens : requests
  users ||--o{ loans : borrows
  users ||--o{ reservations : queues
  users ||--o{ renewals : triggers
  users |o--o{ fines : settles
  users ||--o{ reading_progress : tracks
  users ||--o{ favorites : saves
  users ||--o{ reviews : writes
  users ||--o{ collections : curates
  users ||--o{ user_follows : follower
  users ||--o{ user_follows : target
  users ||--o{ author_follows : subscribes
  users |o--o{ audit_logs : performs
  users ||--o{ notifications : receives

  publishers |o--o{ books : publishes
  books ||--o{ book_authors : credits
  authors ||--o{ book_authors : writes
  books ||--o{ book_categories : classifies
  categories ||--o{ book_categories : groups
  books ||--o{ copies : stocks
  books ||--o{ reservations : queues
  books ||--o{ digital_editions : digitizes
  books ||--o{ favorites : receives
  books ||--o{ reviews : receives
  books ||--o{ collection_items : appears_in

  copies ||--o{ loans : circulates
  loans ||--o{ renewals : extends
  loans ||--o{ fines : incurs
  digital_editions ||--o{ chapters : contains
  chapters ||--o{ reading_progress : records
  collections ||--o{ collection_items : includes
  authors ||--o{ author_follows : followed_by
```

---

## 2. Data Dictionary (All 28 Tables)

### Identity & Security
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `roles` | `name VARCHAR(16)` | PK(`name`) | Lookup table for `'admin'`, `'librarian'`, `'member'` |
| `users` | `id INT`, `name VARCHAR(120)`, `email VARCHAR(180)`, `password_hash VARCHAR(200)`, `role VARCHAR(16)`, `active BOOLEAN`, `bio VARCHAR(500)`, `avatar_url VARCHAR(255)`, `preferred_lang ENUM('en','vi')`, `phone_enc VARBINARY(255)`, `phone_iv VARBINARY(16)`, `profile_public BOOLEAN`, `created_at`, `updated_at` | PK(`id`), UNIQUE(`email`), FK(`role`→`roles.name` RESTRICT) | `idx_users_role_active(role, active)` accelerates member/staff filtering |
| `sessions` | `token CHAR(64)`, `user_id INT`, `expires DATETIME`, `created_at` | PK(`token`), FK(`user_id`→`users.id` CASCADE) | `idx_sessions_expires(expires)` supports expired-session cleanup; `idx_sessions_user(user_id)` supports bulk revocation |
| `password_reset_tokens` | `token_hash CHAR(64)`, `user_id INT`, `expires_at DATETIME`, `used_at DATETIME`, `created_at` | PK(`token_hash`), FK(`user_id`→`users.id` CASCADE) | `idx_prt_expires`, `idx_prt_user` |
| `auth_limits` | `bucket BINARY(32)`, `window_start BIGINT UNSIGNED`, `hits INT UNSIGNED` | PK(`bucket`), no FK, all required | `idx_limit_window` for cleanup |

### Catalog & Digital Content
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `publishers` | `id INT`, `name VARCHAR(150)`, `country VARCHAR(80)`, `website VARCHAR(255)` | PK(`id`), UNIQUE(`name`) | Deduped publisher master |
| `authors` | `id INT`, `name VARCHAR(120)`, `bio TEXT`, `birth_year SMALLINT`, `nationality VARCHAR(80)`, `avatar_url VARCHAR(255)` | PK(`id`), UNIQUE(`name`) | Shared author entities across editions |
| `categories` | `id INT`, `name VARCHAR(120)`, `slug VARCHAR(120)`, `description VARCHAR(255)` | PK(`id`), UNIQUE(`name`), UNIQUE(`slug`) | Clean URL slugs + unique names |
| `books` | `id INT`, `title VARCHAR(200)`, `subtitle VARCHAR(255)`, `isbn VARCHAR(20) NULL`, `published SMALLINT`, `language VARCHAR(16)`, `pages SMALLINT UNSIGNED`, `publisher_id INT`, `description TEXT`, `cover_url VARCHAR(255)`, `cover_color VARCHAR(16)`, `replacement_cost DECIMAL(12,2)`, `source_attribution VARCHAR(255)`, `archived BOOLEAN`, `created_at` | PK(`id`), UNIQUE(`isbn`) (nullable for pre-ISBN works), FK(`publisher_id`→`publishers.id` SET NULL), CHECK(`replacement_cost >= 0`) | `idx_books_title`, `idx_books_published`, `FULLTEXT(title, description)` |
| `book_authors` | `book_id INT`, `author_id INT` | PK(`book_id, author_id`), FK(`book_id` CASCADE), FK(`author_id` RESTRICT) | `idx_ba_author(author_id)` speeds author page queries |
| `book_categories` | `book_id INT`, `category_id INT`, `is_primary BOOLEAN CHECK (0,1)`, `primary_marker INT VIRTUAL` | UNIQUE(`book_id, primary_marker`), PK(`book_id, category_id`), FK(`book_id` CASCADE), FK(`category_id` RESTRICT) | `idx_bc_category(category_id)` speeds category filtering |
| `digital_editions` | `id INT`, `book_id INT`, `format ENUM('ebook','audiobook')`, `language VARCHAR(16)`, `narrator VARCHAR(120)`, `duration_seconds INT UNSIGNED`, `source_url VARCHAR(255)`, `license_info VARCHAR(255)` | PK(`id`), UNIQUE(`book_id, format, language`), FK(`book_id` CASCADE) | Prevents duplicate format/language editions per title |
| `chapters` | `id INT`, `edition_id INT`, `chapter_number SMALLINT UNSIGNED`, `title VARCHAR(200)`, `content_text MEDIUMTEXT`, `audio_url VARCHAR(255)`, `duration_seconds INT UNSIGNED`, `word_count INT UNSIGNED` | PK(`id`), UNIQUE(`edition_id, chapter_number`), CHECK(`chapter_number > 0`), FK(`edition_id` CASCADE) | Ordered chapter lookup per edition |
| `reading_progress` | `user_id INT`, `chapter_id INT`, `position_value DOUBLE`, `progress_percent DECIMAL(5,2)`, `completed BOOLEAN`, `updated_at` | PK(`user_id, chapter_id`), CHECK(`progress_percent` 0–100, `position_value >= 0`), FK(`user_id` CASCADE), FK(`chapter_id` CASCADE) | `idx_progress_user_updated(user_id, updated_at DESC)` serves Continue Reading/Listening |

### Print Circulation & Policies
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `copies` | `id INT`, `book_id INT`, `barcode VARCHAR(32)`, `shelf_location VARCHAR(32)`, `status ENUM('available','lost','damaged','retired')`, `created_at` | PK(`id`), UNIQUE(`barcode`), FK(`book_id` CASCADE) | `idx_copies_book_status(book_id, status)` accelerates availability counts |
| `loans` | `id INT`, `copy_id INT`, `member_id INT`, `borrowed DATE`, `due DATE`, `returned DATE`, `status ENUM('open','returned','lost')`, `open_copy INT GENERATED STORED` | PK(`id`), UNIQUE(`open_copy`), FK(`copy_id` RESTRICT), FK(`member_id` RESTRICT), CHECK(`due >= borrowed`), CHECK(`returned IS NULL OR returned >= borrowed`), CHECK(status/returned consistency) | `idx_loans_member_borrowed(member_id, borrowed)`, `idx_loans_returned_due`, `idx_loans_borrowed`, `idx_loans_copy(copy_id,member_id,borrowed)` |
| `reservations` | `id INT`, `book_id INT`, `member_id INT`, `created TIMESTAMP` | PK(`id`), UNIQUE(`book_id, member_id`), FK(`book_id` CASCADE), FK(`member_id` CASCADE) | `idx_res_book_id(book_id, id)` enforces FIFO queue lookup |
| `library_policies` | `policy_key VARCHAR(64)`, `policy_value VARCHAR(120)`, `description VARCHAR(255)`, `updated_at` | PK(`policy_key`) | Key-value business rules without hardcoding |
| `renewals` | `id INT`, `loan_id INT`, `renewed_by INT`, `old_due DATE`, `new_due DATE`, `renewed_at` | PK(`id`), FK(`loan_id` RESTRICT), FK(`renewed_by` RESTRICT), CHECK(`new_due > old_due`) | `idx_renewals_loan(loan_id)` checks renewal quota |
| `fines` | `id INT`, `loan_id INT`, `fine_type ENUM('overdue','lost')`, `amount DECIMAL(12,2)`, `currency CHAR(3)`, `status ENUM('unpaid','paid','waived')`, `created_at`, `settled_at`, `settled_by`, `notes` | PK(`id`), UNIQUE(`loan_id, fine_type`), CHECK(`amount > 0`), FK(`loan_id` RESTRICT), FK(`settled_by` SET NULL) | Unique index starts with loan_id |

### Community & Governance
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `favorites` | `user_id INT`, `book_id INT`, `created_at` | PK(`user_id, book_id`), FKs CASCADE | Direct PK lookup |
| `reviews` | `id INT`, `user_id INT`, `book_id INT`, `rating TINYINT`, `body TEXT`, `created_at`, `updated_at` | PK(`id`), UNIQUE(`user_id, book_id`), CHECK(`rating` 1–5), FKs CASCADE | `idx_reviews_book(book_id)` |
| `user_follows` | `follower_id INT`, `following_id INT`, `created_at` | PK(`follower_id, following_id`), CHECK(`follower_id <> following_id`), FKs CASCADE | Direct PK + reverse follower lookup |
| `author_follows` | `user_id INT`, `author_id INT`, `created_at` | PK(`user_id, author_id`), FKs CASCADE | Direct PK lookup |
| `collections` | `id INT`, `user_id INT`, `title VARCHAR(120)`, `description VARCHAR(500)`, `is_public BOOLEAN`, `created_at`, `updated_at` | PK(`id`), FK(`user_id` CASCADE) | `idx_collections_user(user_id)` |
| `collection_items` | `collection_id INT`, `book_id INT`, `sort_order INT`, `added_at` | PK(`collection_id, book_id`), FKs CASCADE | Composite PK |
| `audit_logs` | `id BIGINT`, `actor_id INT`, `action VARCHAR(64)`, `entity_type VARCHAR(64)`, `entity_id VARCHAR(64)`, `details JSON`, `created_at` | PK(`id`), FK(`actor_id` SET NULL) | `idx_audit_created(created_at DESC)`, `idx_audit_actor` |
| `notifications` | `id INT`, `user_id INT`, `kind VARCHAR(40)`, `title VARCHAR(160)`, `message VARCHAR(500)`, `is_read BOOLEAN`, `created_at` | PK(`id`), FK(`user_id` CASCADE) | `idx_notif_user_read(user_id, is_read, created_at DESC)` |

---

## 3. Candidate Keys, Functional Dependencies & Normalization Review

A determinant in the second column implies every other column in that row, including alternative identifiers. Semicolons separate candidate keys. Parentheses denote a single composite key. The dictionary lists the dependent attributes explicitly. This is a minimal-key description of the dependencies under the stated business rules, excluding physical generated expressions.

| Relation | Determinants | Dependency or boundary |
|---|---|---|
| roles | name | Only the key, no non-key facts |
| users | id; email | Account and preference facts, including its encrypted phone |
| sessions | token | Owner and expiry, many sessions per owner |
| password_reset_tokens | token_hash | Owner, validity and consumption time |
| auth_limits | bucket | One current time window and counter per hashed scope |
| publishers | id; name | Country and website for a publisher |
| authors | id; name | Biography and attribution. The name constraint prevents namesakes |
| categories | id; name; slug | Category description and identifiers |
| books | id | Bibliography, publisher reference and replacement policy. Nullable ISBN is only conditionally unique |
| book_authors | (book_id,author_id) | Membership only |
| book_categories | (book_id,category_id) | Primary designation belongs to the association |
| copies | id; barcode | One title, shelf and physical condition per copy |
| loans | id | Borrower, copy, dates and resolution for one event |
| reservations | id; (book_id,member_id) | One live entry per pair. Position is computed by earlier IDs |
| library_policies | policy_key | Current value, description and modification time |
| renewals | id | One change and its actor. A loan admits multiple changes |
| fines | id; (loan_id,fine_type) | Amount, settlement and notes for one charge. Borrower follows from loans |
| digital_editions | id; (book_id,format,language) | Edition metadata. Multiple narrations in one language require revisiting uniqueness |
| chapters | id; (edition_id,chapter_number) | Content and media metadata within one edition |
| reading_progress | (user_id,chapter_id) | Reader-specific position, percent, completion and time |
| favorites | (user_id,book_id) | Time of saving this title |
| reviews | id; (user_id,book_id) | Rating, body and dates of a reader's single review |
| user_follows | (follower_id,following_id) | Creation time of the directed edge |
| author_follows | (user_id,author_id) | Subscription time |
| collections | id | Owner, description, title and visibility. Titles can repeat |
| collection_items | (collection_id,book_id) | Item order and time of inclusion |
| audit_logs | id | Actor, event, subject, payload and time. A subject admits many events |
| notifications | id | Recipient, message and read flag of a single delivery |

**1NF.** Each row has one value per domain. Repeated author credits, classifications, chapters and collection memberships have their own rows. JSON is a single opaque audit snapshot. Queryable relationships belong in relational columns.

**2NF.** Single-column keys have no proper nonempty subset. For composite keys, neither participant determines the association properties. A book can have different positions on different shelves and two readers can have different progress for one chapter. Edition metadata depends on the complete title, format and language combination. Chapter numbering restarts per edition. The loan alone determines its borrower, so the old fine table violated 2NF with respect to its alternate key. The current design obtains that fact by joining loans.

**3NF.** For each nontrivial logical dependency listed above the determinant is a superkey. Publisher descriptions, role definitions, users and book facts are stored separately from referencing events. Historical charges and renewal due dates are event snapshots, independent of later policy changes. Foreign keys by themselves do not imply uniqueness. This argument relies on the listed dependencies, including the enforced author and publisher name assumptions.

**Physical exceptions.** The generated loan column open_copy is determined by copy_id, status and returned, a non-key determinant. Its nullable unique index enforces exclusivity only on open loans. Treat this as a derived enforcement column outside the logical proof. Stored chapter word counts and edition durations may be derived under a particular import convention. If exact derivation is required, regenerate and reconcile them whenever content changes. Progress percentages are client snapshots because viewport geometry and listening duration vary. The virtual marker is 1 for a primary category and NULL otherwise. Its per-book unique index permits many secondary categories and zero or one primary. Duplicate collection sort positions remain possible. The audit subject is polymorphic and cannot be checked by a single foreign key.

## 4. Triple-Format Walkthrough (*Pride and Prejudice*, `books.id = 1`)

- **Bibliographic record:** `books(id=1, title='Pride and Prejudice', isbn='9780141439518', published=1813, publisher_id=1)` linked via `book_authors(1, 1)` (`Jane Austen`) and `book_categories(1, 1, is_primary=TRUE)` (`Classic Literature`).
- **Print format:** `copies` rows `id IN (1, 2, 3)` (`FOL-0001-01`..`03`), circulating independently via `loans` and `reservations(book_id=1)`.
- **Ebook format:** `digital_editions(id=1, book_id=1, format='ebook')` with 3 `chapters` (`content_text` populated from Project Gutenberg #1342).
- **Audiobook format:** `digital_editions(id=2, book_id=1, format='audiobook', narrator='Samantha (Folio Studio Voice)')` with 3 `chapters` pointing to `/media/audio/book-001-ch1.m4a`..`ch3.m4a`.
- **Unified progress:** `reading_progress` stores `(user_id, chapter_id, position_value, progress_percent, completed)` uniformly for both scroll offset (`ebook`) and playback seconds (`audiobook`).

---

## 5. Reproducing the schema check

The isolated runner checks the number of base tables and index columns after migration. Use these commands for manual inspection in the selected database.

~~~sql
SHOW FULL TABLES;
SHOW CREATE TABLE loans;
SHOW CREATE TABLE fines;
SHOW CREATE TABLE users;
SELECT table_name,index_name,GROUP_CONCAT(column_name ORDER BY seq_in_index) AS key_columns
FROM information_schema.statistics
WHERE table_schema=DATABASE() AND non_unique=0
GROUP BY table_name,index_name;
~~~

## Transaction contracts

[Circulation routes](../backend/routes/circulation.js) own the transaction through withTx. Each [procedure](../database/procedures.sql) changes rows on that connection. The route reads the resulting state and commits or rolls back on error. Row locks last through commit. A deadlock can abort a competing request.

| Procedure and input | Effect and rejection conditions |
|---|---|
| checkout(copy, member, due) | Lock active member, book/copy, active loans and queue head. Enforce available inventory, valid due date, quota and reservation order. Insert loan and consume matching reservation. |
| place_reservation(book, member) | Lock active member and unarchived book. Insert queue entry. Duplicate book/member pairs fail. |
| renew_loan(loan, actor, staff flag) | Lock loan and book, verify ownership or staff and enforce open, current, no competing reservation and renewal cap. Record extension and advance due date. |
| checkin(loan) | Lock and close an open loan once. A positive late charge creates an overdue fine and notification. |
| report_lost(loan, actor) | Lock loan, copy and book. Reject closed loans. Close as lost, flag inventory and charge replacement cost with a 150,000 VND fallback for zero. |
| settle_fine(fine, actor, status, notes) | Lock fine, reject missing or settled rows and invalid decisions. Record paid or waived state, settlement metadata and audit event. |

The generated unique open_copy is the copy ID only for an open, unreturned loan. Multiple NULLs retain closed history. In [the race test](../tests/concurrency.test.js) two checkouts produce 201 and 409 and one open row. The loan report uses a single repeatable-read transaction. [The report test](../tests/reports.test.js) commits a loan between the first read and grouping and checks reconciliation.

[Triggers](../database/triggers.sql) run within the writer's statement. validate_member rejects a new loan for an inactive or non-member user or unavailable copy. validate_reservation_member rejects a new reservation without an active member. audit_policy_update compares old and new policy values, adding a database audit row with no actor on change. Audit insert failure aborts the update.
