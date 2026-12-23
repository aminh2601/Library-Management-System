const test = require("node:test");
const assert = require("node:assert/strict");
const { openRootConn } = require("./helpers");
const recommendations = require("../backend/recommendations");

test("synthetic chronological holdout at 10", { skip: process.env.TEST_LIBRARY !== "yes" }, async t => {
  const db = await openRootConn(t);
  await db.beginTransaction();
  try {
    const users = [];
    for (let i = 0; i < 6; i++) {
      const [row] = await db.execute("INSERT INTO users(name,email,password_hash,role) VALUES ('Fixture',?,'disabled','member')", [`fixture${i}@example.test`]);
      users.push(row.insertId);
      const first = 1 + (i % 3) * 3;
      for (const id of [first, first+1, first+2]) {
        await db.execute("INSERT INTO favorites VALUES (?,?,NOW() - INTERVAL ? DAY)", [row.insertId,id,3-id+first+(i >= 3 ? 3 : 0)]);
      }
    }
    const targets = users.slice(0,3);
    await db.query("DELETE FROM favorites WHERE user_id IN (?) AND book_id IN (3,6,9)", [targets]);
    // All peer evidence predates the three hidden favorites.
    const [[observed]] = await db.query(
      "SELECT COUNT(*) n, MAX(created_at) < NOW() - INTERVAL 1 DAY AS earlier FROM favorites WHERE user_id IN (?)", [users]);
    assert.equal(observed.n, 15);
    assert.equal(observed.earlier, 1);
    const [[{ n }]] = await db.query("SELECT COUNT(*) n FROM books WHERE NOT archived");
    for (const [mode, weights] of Object.entries({ popularity:[0,0,0,1], content:[1,0,0,0], peers:[0,1,0,0], hybrid:[45,30,15,10] })) {
      let hits = 0, gain = 0, variety = 0;
      const seen = new Set();
      const start = performance.now();
      for (const [i,user] of targets.entries()) {
        const [rows] = await db.execute(recommendations(weights), [user]);
        const top = rows.slice(0,10);
        assert.equal(top.length,10);
        const rank = top.findIndex(item => item.id === 3*(i+1));
        if (rank >= 0) { hits++; gain += 1/Math.log2(rank+2); }
        top.forEach(item => seen.add(item.id));
        variety += new Set(top.map(item => item.category)).size;
      }
      if (mode === "hybrid") {
        assert.equal(hits, targets.length);
        assert.equal(gain, targets.length);
      }
      console.log(mode, JSON.stringify({ precision:hits/30, recall:hits/3, ndcg:gain/3, coverage:seen.size/n, categoryFraction:variety/30, meanMs:(performance.now()-start)/3 }));
    }
  } finally {
    await db.rollback();
  }
});
