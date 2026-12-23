# Folio — System Requirements (COMP3030)

## 1. Functional Requirements (P0 + P1)

### Catalog & Discovery (Guest, Reader, Librarian, Admin)
- Browse and search **100 real distinct books** across 12 categories, including **10 multi-chapter ebooks** and **5 multi-chapter audiobooks** (with triple-format titles such as *Pride and Prejudice* offering Print + Ebook + Audiobook).
- Filter by format (`All`, `Print`, `Ebook`, `Audiobook`), category, author, language, and print availability; sort by title, newest, popularity, rating, and available copies.
- View full book details: physical copy availability, shelf locations, digital chapters, reader reviews, author biography, related titles, and open-license attributions.

### Print Circulation & P1 Policies (Reader, Librarian, Admin)
- **Reservations:** Active Readers place and cancel reservations; queue order is strictly FIFO (`reservations.id ASC`).
- **Checkout & Checkin:** Librarians/Admins check out physical copies via transactional `checkout()` (locking the `books` row `FOR UPDATE`, enforcing `max_active_loans` and FIFO queue order) and process returns via `checkin()`.
- **Renewals (P1):** Readers or staff renew open loans once (+7 days) via `renew_loan()` when not overdue and when no other reader is waiting.
- **Overdue & Lost Fines (P1):** `checkin()` automatically calculates overdue fines (`DATEDIFF(CURDATE(), due) * fine_per_day_vnd`, default 2,000 VND/day). `report_lost()` closes the loan as `'lost'`, marks the copy `'lost'`, charges `books.replacement_cost`, and logs the action. Staff settle fines as `'paid'` or `'waived'` via `settle_fine()`.

### Digital Reading & Audiobook Listening (Guest preview, Reader sync)
- Read multi-chapter ebooks in a Lora serif reader with TOC, font-size controls, and Midnight/Sepia/Paper themes.
- Listen to `.m4a` audiobooks through a persistent root `<audio>` player bar with seek, ±15s skip, 0.75x–2x speed, chapter navigation, and sleep timer (P2 polish).
- Persist and restore exact chapter and position (`scrollY` or playback seconds) per signed-in user account via `reading_progress`.

### Community & Personalization (P1)
- Favorites (`favorites`), 1–5 star book reviews (`reviews`), user & author following (`user_follows`, `author_follows`), private-by-default reading collections (`collections`, `collection_items`), and personalized recommendations (`GET /api/me/recommendations`) with trending fallback for new accounts.
- Public Reader profiles (`public_profiles` view) showing bio, public collections, and reviews while strictly hiding email, phone, loan history, and fines.

### Authentication, Security & Administration
- Self-registration (strictly `member`/Reader role), login/logout with `HttpOnly`, `SameSite=Strict` cookies, 8-hour SHA-256 session tokens, and password recovery (`/api/password/forgot` + `/api/password/reset` with 30-minute hashed tokens, uniform responses, and full session revocation).
- Bilingual **VI / EN** UI with localized dates and VND currency formatting while keeping original book titles untranslated.
- Admin governance: user/role management (`admin`, `librarian`, `member`), configurable `library_policies`, `audit_logs`, and analytical `GET /api/reports/loans` (`daily` / `monthly` / `annual` `GROUP BY`, `DENSE_RANK()`, and reconciliation).

---

## 2. Four-Role Permission Matrix

| Capability | Guest | Reader (`member`) | Librarian | Admin |
|---|---|---|---|---|
| Search/filter catalog, view books/authors/public profiles | Yes | Yes | Yes | Yes |
| Read/listen to open digital editions | Preview | Sync progress | Sync progress | Sync progress |
| Place/cancel own reservation, renew own loan | No | Yes | Any member | Any member |
| View own loans, fines, notifications, favorites, collections | No | Own only | All members | All |
| CRUD books, copies, authors, categories, publishers, digital editions | No | No | Yes | Yes |
| Checkout, checkin, report lost, settle fines | No | No | Yes | Yes |
| Manage member accounts (create/edit/deactivate) | No | No | Members only | All roles |
| Manage librarian/admin accounts, policies, audit logs | No | No | No | Yes |
| MySQL Runtime Account | `folio_guest` | `folio_reader` | `folio_librarian` | `folio_admin` |
| DDL Privileges (`CREATE`/`ALTER`/`DROP`/`GRANT`) | None | None | None | None |

---

## 3. Non-Functional Requirements & Business Rules

- **Database Integrity:** 28-table MySQL InnoDB schema with composite PKs, FK `ON DELETE` rules, `CHECK` constraints, generated unique `open_copy`, and `SQL SECURITY DEFINER` procedures.
- **Security:** Salted `scrypt` password hashing, SHA-256 session/reset token digests, AES-256-GCM encryption (`phone_enc`, `phone_iv`) with external `FIELD_ENC_KEY`, parameterized queries (`mysql2`), Helmet CSP, and rate-limiting.
- **Performance:** Composite and covering indexes (`idx_loans_member_borrowed`, `idx_loans_returned_due`, `idx_progress_user_updated`, `FULLTEXT` on `books`) verified with `EXPLAIN ANALYZE` on 100,000+ synthetic loans.
- **Default Demo Policies (`library_policies`):** `loan_days = 14`, `max_renewals = 1`, `renewal_days = 7`, `fine_per_day_vnd = 2000`, `max_active_loans = 5`.

## Release triage after peer review

* **P0 essential** covers authentication, authorization, catalog CRUD, search, print circulation, reporting and data integrity.
* **P1 differentiation** covers ebook and audiobook samples, saved progress, recommendations, reviews, favorites and collections.
* **P2 optional** covers interface customization such as theme overrides and other nonessential enhancements.

These are stabilization priorities. The original [master plan](MASTER_PLAN.md) includes digital access and bilingual support among delivery commitments. Both remain in acceptance testing.
