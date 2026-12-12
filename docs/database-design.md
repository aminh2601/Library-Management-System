# MySQL design

```mermaid
erDiagram
  roles ||--o{ users : grants
  users ||--o{ sessions : owns
  users ||--o{ loans : borrows
  users ||--o{ reservations : requests
  books ||--o{ reservations : queues
  books ||--o{ copies : contains
  copies ||--o{ loans : circulates
  categories ||--o{ books : groups
  authors ||--o{ book_authors : writes
  books ||--|{ book_authors : credits
```

Users hold member and staff identities. Email and ISBN are unique. Author and category names are shared across titles. Editing a book changes its associations. Copy IDs identify physical items.

The catalog view derives availability from loans. A unique generated open_copy key permits one outstanding loan per copy and multiple historical returns. Foreign keys protect loan history. Returned copies with history cannot be deleted. Reservation IDs determine queue order within each book.

The server wraps each mutation in a transaction. Checkout locks the book, enforces queue order and consumes a matching reservation. A trigger rejects inactive or non-member borrowers. Checkin updates only an open loan. Date indexes support overdue and borrowing reports.

The runtime role reads loans and uses definer procedures for changes. The application checks staff privileges and limits member queries to the signed-in account. Passwords use salted scrypt hashes. Sessions store SHA-256 digests of random tokens and expire after eight hours.
