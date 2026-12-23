const test = require("node:test");
const assert = require("node:assert/strict");
const { pools } = require("../backend/db");
const { startTestServer, makeClient, uniqueStamp, openRootConn } = require("./helpers");

test(
  "reports: GROUP BY periods, DENSE_RANK ties, multi-author anti-double-counting, and reconciliation",
  { skip: process.env.TEST_LIBRARY !== "yes" },
  async (t) => {
    const { baseUrl } = await startTestServer(t);
    const admin = makeClient(baseUrl);
    const stamp = uniqueStamp();

    await admin("POST", "/login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });

    const memberId = (
      await admin(
        "POST",
        "/users",
        {
          name: "Report Member",
          email: `rep-${stamp}@example.test`,
          password: `Password123-${stamp}`,
          role: "member",
        },
        201,
      )
    ).data.user.id;

    // Book 1 has 3 authors and 2 categories to verify NO join fan-out double counting
    const multiBook = (
      await admin(
        "POST",
        "/books",
        {
          title: `MultiAuthorBook ${stamp}`,
          published: 2022,
          isbn: `R1-${stamp}`.slice(0, 19),
          authors: `RepA1 ${stamp}, RepA2 ${stamp}, RepA3 ${stamp}`,
          categories: ["Computer Science", "Philosophy"],
          initial_copies: 3,
        },
        201,
      )
    ).data.book;

    const tieBook = (
      await admin(
        "POST",
        "/books",
        {
          title: `TieBook ${stamp}`,
          published: 2022,
          isbn: `R2-${stamp}`.slice(0, 19),
          authors: `RepB1 ${stamp}`,
          category: "Science",
          initial_copies: 2,
        },
        201,
      )
    ).data.book;

    const thirdBook = (
      await admin(
        "POST",
        "/books",
        {
          title: `ThirdBook ${stamp}`,
          published: 2022,
          isbn: `R3-${stamp}`.slice(0, 19),
          authors: `RepC1 ${stamp}`,
          category: "History",
          initial_copies: 2,
        },
        201,
      )
    ).data.book;

    const multiCopies = (await admin("GET", `/books/${multiBook.id}`)).data.copies;
    const tieCopies = (await admin("GET", `/books/${tieBook.id}`)).data.copies;
    const thirdCopies = (await admin("GET", `/books/${thirdBook.id}`)).data.copies;

    // Seed historical loans across year boundary 2025-12-31 and 2026-01-01
    // MultiBook: 2 loans on 2025-12-31, 1 loan on 2026-01-01
    // TieBook:   2 loans on 2025-12-31
    // ThirdBook: 1 loan on 2025-12-31
    const rootConn = await openRootConn(t);
    const insertLoan = async (copyId, borrowed, returned) => {
      await rootConn.execute(
        "INSERT INTO loans (copy_id, member_id, borrowed, due, returned, status) VALUES (?, ?, ?, DATE_ADD(?, INTERVAL 14 DAY), ?, 'returned')",
        [copyId, memberId, borrowed, borrowed, returned],
      );
    };

    await insertLoan(multiCopies[0].id, "2025-12-31", "2026-01-02");
    await insertLoan(multiCopies[1].id, "2025-12-31", "2026-01-02");
    await insertLoan(multiCopies[2].id, "2026-01-01", "2026-01-03");
    await insertLoan(tieCopies[0].id, "2025-12-31", "2026-01-02");
    await insertLoan(tieCopies[1].id, "2025-12-31", "2026-01-02");
    await insertLoan(thirdCopies[0].id, "2025-12-31", "2026-01-02");

    // Commit on another connection between KPIs and grouping.
    const acquire = pools.admin.getConnection.bind(pools.admin);
    let inserted = false;
    const hook = t.mock.method(pools.admin, "getConnection", async () => {
      const conn = await acquire();
      const execute = conn.execute.bind(conn);
      conn.execute = async (sql, params) => {
        const result = await execute(sql, params);
        if (!inserted && sql.includes("AS total_loans")) {
          await insertLoan(multiCopies[0].id, "2080-01-01", "2080-01-02");
          inserted = true;
        }
        return result;
      };
      return conn;
    });
    const snapshot = await admin("GET", "/reports/loans?period=annual&from=2080-01-01");
    hook.mock.restore();
    assert.ok(inserted);
    assert.deepEqual(snapshot.data.byPeriod, []);
    assert.equal(snapshot.data.reconciliation.matches, true);

    // Daily check across year boundary
    const daily = await admin("GET", "/reports/loans?period=daily&from=2025-12-30&to=2026-01-02");
    assert.deepEqual(daily.data.byPeriod, [
      { period: "2025-12-31", loan_count: 5 },
      { period: "2026-01-01", loan_count: 1 },
    ]);
    assert.equal(daily.data.reconciliation.matches, true);
    assert.equal(daily.data.reconciliation.raw_total, 6);

    // DENSE_RANK tie handling on 2025-12-31: MultiBook (2 -> rank 1), TieBook (2 -> rank 1), ThirdBook (1 -> rank 2)
    const dec31 = daily.data.topBooksByPeriod.filter((r) => r.period === "2025-12-31");
    const multiRow = dec31.find((r) => r.book_id === multiBook.id);
    const tieRow = dec31.find((r) => r.book_id === tieBook.id);
    const thirdRow = dec31.find((r) => r.book_id === thirdBook.id);
    assert.equal(multiRow.loan_count, 2);
    assert.equal(tieRow.loan_count, 2);
    assert.equal(thirdRow.loan_count, 1);
    assert.equal(multiRow.period_rank, 1);
    assert.equal(tieRow.period_rank, 1);
    assert.equal(thirdRow.period_rank, 2);

    // Annual check across year boundary
    const annual = await admin("GET", "/reports/loans?period=annual&from=2025-12-30&to=2026-01-02");
    assert.deepEqual(annual.data.byPeriod, [
      { period: "2025", loan_count: 5 },
      { period: "2026", loan_count: 1 },
    ]);
    assert.equal(annual.data.reconciliation.matches, true);

    // Empty period handling
    const empty = await admin("GET", "/reports/loans?period=monthly&from=2090-01-01&to=2090-12-31");
    assert.deepEqual(empty.data.byPeriod, []);
    assert.equal(empty.data.kpis.total_loans, 0);
    assert.equal(empty.data.reconciliation.matches, true);

    // Live transaction updates overall report and matches raw COUNT(*) FROM loans
    const beforeAll = await admin("GET", "/reports/loans?period=monthly");
    assert.equal(beforeAll.data.reconciliation.matches, true);

    await admin(
      "POST",
      "/loans",
      { copy_id: thirdCopies[1].id, member_id: memberId, due: "2099-01-01" },
      201,
    );

    const afterAll = await admin("GET", "/reports/loans?period=monthly");
    assert.equal(afterAll.data.reconciliation.matches, true);
    const [[rawCount]] = await pools.admin.query("SELECT COUNT(*) AS cnt FROM loans");
    assert.equal(afterAll.data.reconciliation.raw_total, Number(rawCount.cnt));
    assert.ok(afterAll.data.kpis.total_loans >= beforeAll.data.kpis.total_loans + 1);
  },
);
