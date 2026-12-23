const test = require("node:test");
const assert = require("node:assert/strict");
const { pools } = require("../backend/db");
const { startTestServer, makeClient, uniqueStamp, openRootConn } = require("./helpers");

test(
  "concurrency, locking, constraints, and rollback integrity",
  { skip: process.env.TEST_LIBRARY !== "yes" },
  async (t) => {
    const { baseUrl } = await startTestServer(t);
    const admin = makeClient(baseUrl);
    const stamp = uniqueStamp();

    await admin("POST", "/login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });

    const m1 = (
      await admin(
        "POST",
        "/users",
        {
          name: "Concurrent M1",
          email: `cm1-${stamp}@example.test`,
          password: `Password123-${stamp}`,
          role: "member",
        },
        201,
      )
    ).data.user.id;

    const m2 = (
      await admin(
        "POST",
        "/users",
        {
          name: "Concurrent M2",
          email: `cm2-${stamp}@example.test`,
          password: `Password123-${stamp}`,
          role: "member",
        },
        201,
      )
    ).data.user.id;

    const book = (
      await admin(
        "POST",
        "/books",
        {
          title: `Concurrency Book ${stamp}`,
          published: 2023,
          isbn: `C-${stamp}`.slice(0, 19),
          authors: "Concurrency Author",
          category: "Computer Science",
          initial_copies: 1,
        },
        201,
      )
    ).data.book;

    const copyId = (await admin("GET", `/books/${book.id}`)).data.copies[0].id;

    // 1. Two concurrent checkouts for the same copy -> strictly 1 succeeds (201) and 1 conflicts (409)
    const [resA, resB] = await Promise.all([
      admin("POST", "/loans", { copy_id: copyId, member_id: m1, due: "2099-01-01" }, null),
      admin("POST", "/loans", { copy_id: copyId, member_id: m2, due: "2099-01-01" }, null),
    ]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const [[openCount]] = await pools.admin.execute(
      "SELECT COUNT(*) AS cnt FROM loans WHERE copy_id = ? AND returned IS NULL",
      [copyId],
    );
    assert.equal(Number(openCount.cnt), 1);

    const winnerLoanId = resA.status === 201 ? resA.data.loan.id : resB.data.loan.id;

    // 2. Return once succeeds; double return blocked (409)
    const returns = await Promise.all([1, 2].map(() =>
      admin("POST", `/loans/${winnerLoanId}/return`, {}, null)));
    assert.deepEqual(returns.map(r => r.status).sort(), [200, 409]);

    // 3. Invalid FK copy rejected cleanly (409)
    await admin(
      "POST",
      "/loans",
      { copy_id: 999999, member_id: m1, due: "2099-01-01" },
      409,
    );

    // 4. Queue jumping + transaction rollback integrity check
    const r1Client = makeClient(baseUrl);
    await r1Client("POST", "/login", {
      email: `cm1-${stamp}@example.test`,
      password: `Password123-${stamp}`,
    });
    await r1Client("POST", "/reservations", { book_id: book.id }, 201);

    // Attempt checkout to m2 while m1 is first in queue -> rejected (409), m1's reservation intact
    await admin(
      "POST",
      "/loans",
      { copy_id: copyId, member_id: m2, due: "2099-01-01" },
      409,
    );
    const [[resRow]] = await pools.admin.execute(
      "SELECT member_id FROM reservations WHERE book_id = ?",
      [book.id],
    );
    assert.equal(resRow.member_id, m1);

    // The queue already contains m1. A second reservation cannot displace it.
    const [queued, blocked] = await Promise.all([
      admin("POST", "/reservations", { book_id: book.id, member_id: m2 }, 201),
      admin("POST", "/loans", { copy_id: copyId, member_id: m2, due: "2099-01-01" }, 409),
    ]);
    assert.ok(queued.data.reservation.id && blocked.data.error);
    await admin("POST", "/reservations", { book_id: book.id, member_id: m2 }, 409);

    const [[policy]] = await pools.admin.query("SELECT policy_value FROM library_policies WHERE policy_key='max_active_loans'");
    const limit = Number(policy.policy_value);
    const [copies] = await pools.admin.query("SELECT MIN(id) AS id FROM copies WHERE status='available' AND book_id <= 90 AND book_id NOT IN (SELECT book_id FROM reservations) GROUP BY book_id ORDER BY book_id DESC LIMIT ?", [limit + 1]);
    const borrow = copy => admin("POST", "/loans", { copy_id: copy.id, member_id: m2, due: "2099-01-01" }, null);
    for (const copy of copies.slice(0, -2)) assert.equal((await borrow(copy)).status, 201);
    const race = await Promise.all(copies.slice(-2).map(borrow));
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);

    // 5. CHECK constraint rejects returned < borrowed directly at DB level
    const rootConn = await openRootConn(t);
    await rootConn.beginTransaction();
    try {
      await rootConn.query("DELETE FROM book_categories WHERE book_id=1");
      await rootConn.query("INSERT INTO book_categories(book_id,category_id,is_primary) VALUES (1,1,1),(1,2,0),(1,3,0)");
      await assert.rejects(rootConn.query("UPDATE book_categories SET is_primary=1 WHERE book_id=1 AND category_id=2"),
        { code: "ER_DUP_ENTRY" });
      await assert.rejects(rootConn.query("UPDATE book_categories SET is_primary=2 WHERE book_id=1 AND category_id=2"),
        { code: "ER_CHECK_CONSTRAINT_VIOLATED" });
    } finally {
      await rootConn.rollback();
    }
    await assert.rejects(
      rootConn.execute(
        "INSERT INTO loans (copy_id, member_id, borrowed, due, returned, status) VALUES (?, ?, '2026-05-10', '2026-05-20', '2026-05-01', 'returned')",
        [copyId, m1],
      ),
    );
  },
);
