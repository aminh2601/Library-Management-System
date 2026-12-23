const test = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer, makeClient, uniqueStamp } = require("./helpers");

test(
  "circulation, permissions, queue and history",
  { skip: process.env.TEST_LIBRARY !== "yes" },
  async (t) => {
    const { baseUrl } = await startTestServer(t);
    const admin = makeClient(baseUrl);
    const reader = makeClient(baseUrl);
    const stamp = uniqueStamp();

    // Unauthenticated /me returns 401; Guest /books returns catalog
    await admin("GET", "/me", undefined, 401);
    const guestBooks = await admin("GET", "/books?limit=100");
    assert.ok(guestBooks.data.items.length >= 100);

    // Admin login
    await admin("POST", "/login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });

    // Create reader account
    const user = {
      name: "Reader Legacy",
      email: `reader-${stamp}@example.test`,
      password: `temporary-test-${stamp}`,
      role: "member",
    };
    const createdUser = await admin("POST", "/users", user, 201);
    const memberId = createdUser.data.user.id;

    // Reader login and RBAC check
    await reader("POST", "/login", { email: user.email, password: user.password });
    const meRes = await reader("GET", "/me");
    assert.equal(meRes.data.user.id, memberId);
    await reader("DELETE", "/books/1", undefined, 403);

    // Admin creates book and updates title
    const bookPayload = {
      title: `Example ${stamp}`,
      published: 2020,
      isbn: stamp.slice(0, 18),
      authors: "One, Two",
      category: "Novel",
      initial_copies: 1,
    };
    const disposable = await admin("POST", "/books", { ...bookPayload, isbn: null }, 201);
    await admin("DELETE", "/books/" + disposable.data.book.id);
    await admin("GET", "/books/" + disposable.data.book.id, undefined, 404);
    const newest = await reader("GET", "/books?sort=newest&format=ebook");
    const books = newest.data.items;
    assert.ok(books.length >= 10 && books.every(b => b.has_ebook));
    assert.ok(books.every((b,i) => !i || books[i-1].published >= b.published));
    await reader("GET", "/books?sort=title%3BDROP", undefined, 400);
    const createdBook = await admin("POST", "/books", bookPayload, 201);
    const item = createdBook.data.book;

    const updatedBook = await admin(
      "PATCH",
      `/books/${item.id}`,
      { title: `Edited ${stamp}` },
      200,
    );
    assert.equal(updatedBook.data.book.title, `Edited ${stamp}`);

    const detail = await admin("GET", `/books/${item.id}`);
    const copyId = detail.data.copies[0].id;

    // Reader reserves book
    await reader("POST", "/reservations", { book_id: item.id }, 201);

    // Create second member; checkout to second member blocked by FIFO queue (409)
    const secondUser = await admin(
      "POST",
      "/users",
      {
        name: "Second Reader",
        email: `second-${stamp}@example.test`,
        password: `temporary-test-${stamp}`,
        role: "member",
      },
      201,
    );
    const otherId = secondUser.data.user.id;

    await admin(
      "POST",
      "/loans",
      { copy_id: copyId, member_id: otherId, due: "2099-01-01" },
      409,
    );

    // Checkout to queued member succeeds; double checkout blocked (409)
    const loanRes = await admin(
      "POST",
      "/loans",
      { copy_id: copyId, member_id: memberId, due: "2099-01-01" },
      201,
    );
    const loanId = loanRes.data.loan.id;

    await admin(
      "POST",
      "/loans",
      { copy_id: copyId, member_id: memberId, due: "2099-01-01" },
      409,
    );

    // Reader sees zero reservations, 0 available copies, and cannot list staff users
    await reader("GET", "/users", undefined, 403);
    const myResv = await reader("GET", "/me/reservations");
    assert.equal(myResv.data.items.length, 0);
    const bookDuringLoan = await reader("GET", `/books/${item.id}`);
    assert.equal(bookDuringLoan.data.book.available, 0);

    // Return book; deleting book with loan history blocked (409); copy available again
    await admin("POST", `/loans/${loanId}/return`, {});
    await admin("DELETE", `/books/${item.id}`, undefined, 409);

    const bookAfterReturn = await reader("GET", `/books/${item.id}`);
    assert.equal(bookAfterReturn.data.book.available, 1);

    // Deactivate member immediately invalidates active session
    await admin("PATCH", `/users/${memberId}`, { active: false });
    await reader("GET", "/me", undefined, 401);
  },
);
