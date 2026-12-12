
# Library Management System

## Quick start

Use Node.js 24 and a local MySQL 8.0.16+ server. Run from the repository root.

1. Run `npm ci` and copy `.env.example` to `.env`.
2. Supply the local MySQL root password, a unique database password and your initial administrator credentials. Keep this file private.
3. Run `npm run setup` **once on a fresh instance**. It creates the library database, library_runtime role, library_app account, two titles and an administrator. Existing names cause setup to stop. MySQL DDL commits immediately, so inspect partial installations before retrying.
4. Remove MYSQL_ROOT_PASSWORD and ADMIN_PASSWORD from .env after setup. Run `npm start` and open http://127.0.0.1:3000.
5. Sign in and use People to create a librarian and members. Add titles with comma-separated authors, manage numbered copies and use Loans to check out or return a copy. Reservations are served in order.

For integration testing use a separate disposable MySQL instance initialized as above. Keep ADMIN_EMAIL and ADMIN_PASSWORD for this test, set TEST_LIBRARY=yes in its .env and run `npm test`. The test creates accounts, books and loan history. Without the flag the database test is skipped.

The app is intended for local coursework. MySQL public-key retrieval is enabled only for loopback. For HTTPS behind a local reverse proxy set COOKIE_SECURE=true. The dashboard loads all visible records and plots periods with activity. Large collections would need pagination and server-side aggregation.

## 1. Project Description

The Library Management System is a web-based information system designed to simplify and automate library operations. It enables librarians to manage books, members, borrowing, returns, and reservations while providing accurate records of book availability and borrowing history.

The system uses MySQL as its relational database and provides a user-friendly web interface for daily operations, analytics, and reporting.

## 2. Functional Requirements

### Book Management
- Add, update, delete, and search book records.
- Manage authors, categories, and individual book copies.
- Filter and sort books by relevant criteria.
- Track book availability.

### Member Management
- Register, update, and manage library members.
- Track individual borrowing history.

### Borrowing and Returns
- Process book borrowing and returns.
- Track borrowing dates and due dates.
- Identify overdue loans.
- Manage book reservations.
- Automatically update book availability.

### Analytics and Reporting
- Generate daily, monthly, and annual borrowing statistics.
- Identify the most frequently borrowed books.
- Monitor overdue loans and book availability.
- Display statistics through an interactive dashboard.

### User Authentication and Authorization
- Provide secure user authentication.
- Implement role-based access control for administrators, librarians, and members.
- Restrict operations according to user privileges.

## 3. Non-functional Requirements

- **Security:** Prevent SQL injection through prepared statements, protect sensitive data, and enforce least-privilege access.
- **Performance:** Optimize frequently executed queries using appropriate indexing.
- **Data Integrity:** Enforce primary keys, foreign keys, and appropriate constraints.
- **Reliability:** Ensure consistent and accurate database transactions.
- **Usability:** Provide a clear and intuitive web interface.
- **Maintainability:** Maintain modular, documented, and reproducible code.

## 4. Core Entities

| Entity | Description |
|---|---|
| Book | Stores book titles, ISBNs, and publication information. |
| BookCopy | Represents individual physical copies of books. |
| Author | Stores author information. |
| BookAuthor | Resolves the many-to-many relationship between books and authors. |
| Category | Organizes books into categories. |
| Member | Stores library member information. |
| Loan | Records borrowing, due dates, and returns. |
| Reservation | Manages book reservations. |
| User | Stores system accounts and authentication information. |
| Role | Defines user roles and access privileges. |

Member accounts share the users table. See [database design](docs/database-design.md).

## 5. Database Implementation

- MySQL relational database schema.
- Primary keys, foreign keys, and integrity constraints.
- At least one view for reporting.
- At least two stored procedures for library operations.
- At least one trigger for data validation or audit logging.
- Indexing and query performance optimization.
- Database-level roles and privilege management.
- Sample data and end-to-end testing.

## 6. Tech Stack

| Component | Technology |
|---|---|
| Database | MySQL |
| Database Design | MySQL Workbench |
| Backend | Node.js, Express.js |
| Frontend | HTML, CSS, JavaScript |
| Data Visualization | Chart.js |
| Version Control | Git, GitHub |

## 7. Team Members and Roles

| Team Member | Student ID | Role |
|---|---|---|
| Bui Anh Minh | V202502451 | Database Design & Implementation |
| Dang Tuat Kiet | V202502041 | Backend Development & Integration |
| Khuc Nhat Minh | V202502361 | Frontend Development & Data Visualization |
| Nguyen Hoang Minh Tri | V202502318 | Security, Performance Optimization & Testing |

All team members will contribute to system design, implementation, testing, and documentation.

## 8. Project Timeline

| Deadline | Milestone |
|---|---|
| December 13, 2026 | Team registration, topic selection, and project proposal |
| December 18, 2026 | Peer review and requirements refinement |
| December 25, 2026 | ERD, database schema, DDL scripts, and task division |
| December 26, 2026 | Database implementation, web integration, security, and testing |
| December 27, 2026 | Final submission, report, and presentation slides |
| December 28, 2026 | Final presentation and system demonstration |

## 9. Course Information

- **Course:** COMP3030 - Databases and Database Systems
- **Institution:** VinUniversity
- **Semester:** Fall 2026
- **Project Type:** Final Group Project
