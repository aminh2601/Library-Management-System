const mysql = require("mysql2/promise");
const assert = require("node:assert/strict");
const { hash } = require("../backend/db");
const recommendations = require("../backend/recommendations");

// Called only by dev-local on its newly initialized, disposable server.
module.exports = async function seedDemo(inst, password) {
  assert.ok(inst.dataDir && inst.host === "127.0.0.1" && process.env.NODE_ENV !== "production");
  const db = await mysql.createConnection({
    host: inst.host, port: inst.port, user: "root", password: inst.rootPassword, database: "library",
  });
  try {
    await db.beginTransaction();
    const [[state]] = await db.query("SELECT COUNT(*) n FROM loans");
    assert.equal(state.n, 0, "Demo requires a fresh catalog");
    const [[reader]] = await db.query("SELECT id FROM users WHERE email='reader@folio.local'");
    const ids = [reader.id];
    for (const [name, email] of [["Mai Tran", "mai@example.test"], ["Linh Le", "linh@example.test"]]) {
      const [user] = await db.execute("INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,'member')",
        [name, email, await hash(password)]);
      ids.push(user.insertId);
    }
    for (const [i, id] of ids.entries()) {
      for (let month = 1; month <= 6; month++) {
        await db.execute(`INSERT INTO loans(copy_id,member_id,borrowed,due,returned,status)
          SELECT MIN(id), ?, DATE_SUB(CURDATE(), INTERVAL ? MONTH),
            DATE_ADD(DATE_SUB(CURDATE(), INTERVAL ? MONTH), INTERVAL 14 DAY),
            DATE_ADD(DATE_SUB(CURDATE(), INTERVAL ? MONTH), INTERVAL 9 DAY), 'returned'
          FROM copies WHERE book_id=?`, [id, month, month, month, month + i]);
      }
      await db.execute(`INSERT INTO loans(copy_id,member_id,borrowed,due)
        SELECT MIN(id), ?, CURDATE()-INTERVAL ? DAY, CURDATE()-INTERVAL ? DAY+INTERVAL 14 DAY
        FROM copies WHERE book_id=?`, [id, i ? 4 : 20, i ? 4 : 20, 12+i]);
      await db.execute("INSERT INTO reservations(book_id,member_id) VALUES (?,?)", [12+(i+1)%3,id]);
      await db.execute("INSERT INTO favorites(user_id,book_id) VALUES (?,1),(?,?)", [id,id,20+i]);
      await db.execute("INSERT INTO reviews(user_id,book_id,rating,body) VALUES (?,?,?,?)",
        [id,i+1,i===1 ? 4 : 5,["The dialogue rewards a second read.", "A slow start, but worth finishing.", "A good pick for our book club."][i]]);
      const [list] = await db.execute("INSERT INTO collections(user_id,title,is_public) VALUES (?,?,?)",
        [id,["Weekend reading","Book club","Summer picks"][i],i!==0]);
      await db.execute("INSERT INTO collection_items(collection_id,book_id) VALUES (?,?)", [list.insertId,30+i]);
      const [progress] = await db.execute(`INSERT INTO reading_progress(user_id,chapter_id,position_value,progress_percent)
        SELECT ?,MIN(c.id),IF(d.format='ebook',0.25,MIN(c.duration_seconds)/4),25
        FROM chapters c JOIN digital_editions d ON d.id=c.edition_id
        WHERE d.book_id=1 AND c.chapter_number=1 GROUP BY d.format`, [id]);
      assert.equal(progress.affectedRows, 2);
    }
    const [items] = await db.execute(recommendations(), [reader.id]);
    assert.ok(items.length && items[0].personal);
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.end();
  }
};
