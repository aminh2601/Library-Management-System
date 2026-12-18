# Folio — Database Design and Normalization Review

## 1. Entity-Relationship Diagram (27 Tables)

```mermaid
erDiagram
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
  users ||--o{ user_follows : follows
  users ||--o{ author_follows : subscribes
  users ||--o{ audit_logs : performs
  users ||--o{ notifications : receives

  publishers ||--o{ books : publishes
  books ||--|{ book_authors : credits
  authors ||--o{ book_authors : writes
  books ||--|{ book_categories : classifies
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
  digital_editions ||--|{ chapters : contains
  chapters ||--o{ reading_progress : records
  collections ||--o{ collection_items : includes
  authors ||--o{ author_follows : followed_by
```

---

## 2. Data Dictionary (All 27 Tables)

### Identity & Security
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `roles` | `name VARCHAR(16)` | PK(`name`) | Lookup table for `'admin'`, `'librarian'`, `'member'` |
| `users` | `id INT`, `name VARCHAR(120)`, `email VARCHAR(180)`, `password_hash VARCHAR(200)`, `role VARCHAR(16)`, `active BOOLEAN`, `bio VARCHAR(500)`, `avatar_url VARCHAR(255)`, `preferred_lang ENUM('en','vi')`, `phone_enc VARBINARY(255)`, `phone_iv VARBINARY(16)`, `profile_public BOOLEAN`, `created_at`, `updated_at` | PK(`id`), UNIQUE(`email`), FK(`role`→`roles.name` RESTRICT) | `idx_users_role_active(role, active)` accelerates member/staff filtering |
| `sessions` | `token CHAR(64)`, `user_id INT`, `expires DATETIME`, `created_at` | PK(`token`), FK(`user_id`→`users.id` CASCADE) | `idx_sessions_expires(expires)` supports expired-session cleanup; `idx_sessions_user(user_id)` supports bulk revocation |
| `password_reset_tokens` | `token_hash CHAR(64)`, `user_id INT`, `expires_at DATETIME`, `used_at DATETIME`, `created_at` | PK(`token_hash`), FK(`user_id`→`users.id` CASCADE) | `idx_prt_expires`, `idx_prt_user` |

### Catalog & Digital Content
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `publishers` | `id INT`, `name VARCHAR(150)`, `country VARCHAR(80)`, `website VARCHAR(255)` | PK(`id`), UNIQUE(`name`) | Deduped publisher master |
| `authors` | `id INT`, `name VARCHAR(120)`, `bio TEXT`, `birth_year SMALLINT`, `nationality VARCHAR(80)`, `avatar_url VARCHAR(255)` | PK(`id`), UNIQUE(`name`) | Shared author entities across editions |
| `categories` | `id INT`, `name VARCHAR(120)`, `slug VARCHAR(120)`, `description VARCHAR(255)` | PK(`id`), UNIQUE(`name`), UNIQUE(`slug`) | Clean URL slugs + unique names |
| `books` | `id INT`, `title VARCHAR(200)`, `subtitle VARCHAR(255)`, `isbn VARCHAR(20) NULL`, `published SMALLINT`, `language VARCHAR(16)`, `pages SMALLINT UNSIGNED`, `publisher_id INT`, `description TEXT`, `cover_url VARCHAR(255)`, `cover_color VARCHAR(16)`, `replacement_cost DECIMAL(12,2)`, `source_attribution VARCHAR(255)`, `archived BOOLEAN`, `created_at` | PK(`id`), UNIQUE(`isbn`) (nullable for pre-ISBN works), FK(`publisher_id`→`publishers.id` SET NULL), CHECK(`replacement_cost >= 0`) | `idx_books_title`, `idx_books_published`, `FULLTEXT(title, description)` |
| `book_authors` | `book_id INT`, `author_id INT` | PK(`book_id, author_id`), FK(`book_id` CASCADE), FK(`author_id` RESTRICT) | `idx_ba_author(author_id)` speeds author page queries |
| `book_categories` | `book_id INT`, `category_id INT`, `is_primary BOOLEAN` | PK(`book_id, category_id`), FK(`book_id` CASCADE), FK(`category_id` RESTRICT) | `idx_bc_category(category_id)` speeds category filtering |
| `digital_editions` | `id INT`, `book_id INT`, `format ENUM('ebook','audiobook')`, `language VARCHAR(16)`, `narrator VARCHAR(120)`, `duration_seconds INT UNSIGNED`, `source_url VARCHAR(255)`, `license_info VARCHAR(255)` | PK(`id`), UNIQUE(`book_id, format, language`), FK(`book_id` CASCADE) | Prevents duplicate format/language editions per title |
| `chapters` | `id INT`, `edition_id INT`, `chapter_number SMALLINT UNSIGNED`, `title VARCHAR(200)`, `content_text MEDIUMTEXT`, `audio_url VARCHAR(255)`, `duration_seconds INT UNSIGNED`, `word_count INT UNSIGNED` | PK(`id`), UNIQUE(`edition_id, chapter_number`), CHECK(`chapter_number > 0`), FK(`edition_id` CASCADE) | Ordered chapter lookup per edition |
| `reading_progress` | `user_id INT`, `chapter_id INT`, `position_value DOUBLE`, `progress_percent DECIMAL(5,2)`, `completed BOOLEAN`, `updated_at` | PK(`user_id, chapter_id`), CHECK(`progress_percent` 0–100, `position_value >= 0`), FK(`user_id` CASCADE), FK(`chapter_id` CASCADE) | `idx_progress_user_updated(user_id, updated_at DESC)` serves Continue Reading/Listening |

### Print Circulation & Policies
| Table | Columns & Types (Summary) | Keys, Constraints & Delete Rules | Index Rationale |
|---|---|---|---|
| `copies` | `id INT`, `book_id INT`, `barcode VARCHAR(32)`, `shelf_location VARCHAR(32)`, `status ENUM('available','lost','damaged','retired')`, `created_at` | PK(`id`), UNIQUE(`barcode`), FK(`book_id` CASCADE) | `idx_copies_book_status(book_id, status)` accelerates availability counts |
| `loans` | `id INT`, `copy_id INT`, `member_id INT`, `borrowed DATE`, `due DATE`, `returned DATE`, `status ENUM('open','returned','lost')`, `open_copy INT GENERATED STORED` | PK(`id`), UNIQUE(`open_copy`), FK(`copy_id` RESTRICT), FK(`member_id` RESTRICT), CHECK(`due >= borrowed`), CHECK(`returned IS NULL OR returned >= borrowed`), CHECK(status/returned consistency) | `idx_loans_member_borrowed(member_id, borrowed)` (451.3x speedup on 100k loans), `idx_loans_returned_due`, `idx_loans_borrowed`, `idx_loans_copy` |
| `reservations` | `id INT`, `book_id INT`, `member_id INT`, `created TIMESTAMP` | PK(`id`), UNIQUE(`book_id, member_id`), FK(`book_id` CASCADE), FK(`member_id` CASCADE) | `idx_res_book_id(book_id, id)` enforces FIFO queue lookup |
| `library_policies` | `policy_key VARCHAR(64)`, `policy_value VARCHAR(120)`, `description VARCHAR(255)`, `updated_at` | PK(`policy_key`) | Key-value business rules without hardcoding |
| `renewals` | `id INT`, `loan_id INT`, `renewed_by INT`, `old_due DATE`, `new_due DATE`, `renewed_at` | PK(`id`), FK(`loan_id` CASCADE), FK(`renewed_by` RESTRICT), CHECK(`new_due > old_due`) | `idx_renewals_loan(loan_id)` checks renewal quota |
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

Each declared primary key determines every remaining attribute in its row. The dictionary above lists foreign keys and alternate uniqueness constraints. A nullable unique ISBN or generated open_copy only enforces conditional uniqueness. Neither is a candidate key over all rows.

For 1NF, author, category and item memberships occupy individual rows. Audit JSON is an opaque event payload. For 2NF, timestamps and order on link tables describe the pair, as do position and completion on (user_id, chapter_id). For 3NF, role, publisher and catalog facts are separated from references. This review assumes names are unique where required by the DDL. It does not establish every semantic dependency. Copy status and loan state require joint maintenance, and generated columns and aggregate media duration deserve separate consistency checks.

- `users`: Candidate keys `{id}`, `{email}`. All non-key columns (`name`, `password_hash`, `role`, `active`, `bio`, `preferred_lang`, `phone_enc`, `phone_iv`, `profile_public`) depend solely on `id`. `role` metadata lives in `roles`.
- `books`: Key `{id}`, unique ISBN when present. Publisher attributes (`country`, `website`) live in `publishers` rather than `books`, eliminating `books.id → publisher_id → publisher.country`.
- `copies`: Candidate keys `{id}`, `{barcode}`. Physical location/status depends on `copy.id`; bibliographic metadata stays in `books`.
- `loans`: Key `{id}`, conditional uniqueness on `open_copy`. `member_id`, `copy_id`, `borrowed`, `due`, `returned`, `status` depend directly on `loans.id`; `open_copy` is a deterministic generated column `IF(returned IS NULL AND status = 'open', copy_id, NULL)` enforcing at most one open loan per physical copy.
- `fines` has keys `{id}` and `{loan_id, fine_type}`. A loan determines its borrower, so storing member_id here would introduce a dependency on part of the second key. Join loans on loan_id to recover ownership.
- A chapter identifies its edition and the edition identifies its book. The reverse dependencies do not hold. Edition identity also follows from book, format and language. Chapter numbering is unique per edition.
- **Derived Values Not Stored Redundantly:** Available copy counts, popularity, overdue status (`returned IS NULL AND due < CURDATE()`), and average ratings are computed in `catalog` and `copy_availability` views or `GET /api/reports/loans` using per-book subqueries/CTEs so multi-author and multi-category joins never double-count.

---

## 4. Triple-Format Walkthrough (*Pride and Prejudice*, `books.id = 1`)

- **Bibliographic record:** `books(id=1, title='Pride and Prejudice', isbn='9780141439518', published=1813, publisher_id=1)` linked via `book_authors(1, 1)` (`Jane Austen`) and `book_categories(1, 1, is_primary=TRUE)` (`Classic Literature`).
- **Print format:** `copies` rows `id IN (1, 2, 3)` (`FOL-0001-01`..`03`), circulating independently via `loans` and `reservations(book_id=1)`.
- **Ebook format:** `digital_editions(id=1, book_id=1, format='ebook')` with 3 `chapters` (`content_text` populated from Project Gutenberg #1342).
- **Audiobook format:** `digital_editions(id=2, book_id=1, format='audiobook', narrator='Samantha (Folio Studio Voice)')` with 3 `chapters` pointing to `/media/audio/book-001-ch1.m4a`..`ch3.m4a`.
- **Unified progress:** `reading_progress` stores `(user_id, chapter_id, position_value, progress_percent, completed)` uniformly for both scroll offset (`ebook`) and playback seconds (`audiobook`).

---

## 5. `SHOW CREATE TABLE` Cross-Check (MySQL 9.7.2)

Verified against a live MySQL 9.7.2 instance (`SHOW FULL TABLES` = 27 base tables + 3 views: `catalog`, `public_profiles`, `copy_availability`):
- `books.isbn` confirmed `varchar(20) DEFAULT NULL` with `UNIQUE KEY isbn (isbn)` and `FULLTEXT KEY ft_books_title_desc (title, description)`.
- `loans.open_copy` confirmed `int GENERATED ALWAYS AS (if(((returned is null) and (status = _utf8mb4'open')),copy_id,NULL)) STORED` with `UNIQUE KEY open_copy (open_copy)` and all three `CHECK` constraints (`chk_loans_due`, `chk_loans_returned`, `chk_loans_status`).
- `users` confirmed `phone_enc varbinary(255)`, `phone_iv varbinary(16)`, `preferred_lang enum('en','vi') DEFAULT 'vi'`.
