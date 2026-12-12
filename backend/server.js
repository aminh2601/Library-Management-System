const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { randomBytes, createHash, timingSafeEqual } = require("node:crypto");
const { pool, hash } = require("./db");
const app = express();
app.use(
  require("helmet")({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      directives: { "upgrade-insecure-requests": null },
    },
  }),
);
app.use(express.static("frontend"));
app.get("/chart.js", (req, res) =>
  res.sendFile("node_modules/chart.js/dist/chart.umd.min.js", {
    root: process.cwd(),
  }),
);
app.use(express.json({ limit: "16kb" }));
function check(ok, message = "Invalid input", status = 400) {
  if (!ok) throw Object.assign(Error(message), { status });
}
function str(value, max = 120) {
  check(typeof value === "string" && value.trim() && value.length <= max);
  return value.trim();
}
function id(n) {
  check(
    Number.isSafeInteger(Number(n)) && Number(n) > 0 && Number(n) <= 2147483647,
  );
  return Number(n);
}
const digest = (t) => createHash("sha256").update(t).digest("hex");
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method === "POST")
    check(
      req.is("application/json") && req.body && typeof req.body === "object",
    );
  next();
});
app.post(
  "/api/login",
  rateLimit({ windowMs: 60000, limit: 15 }),
  async (req, res) => {
    const { email, password } = req.body;
    const [[u]] = await pool.execute(
      "SELECT * FROM users WHERE active AND email=?",
      [str(email, 180)],
    );
    str(password, 128);
    const actual = await hash(password, u?.password_hash.split(":")[0]);
    check(
      u && timingSafeEqual(Buffer.from(actual), Buffer.from(u.password_hash)),
      "Invalid credentials",
      401,
    );
    const token = randomBytes(32).toString("hex");
    await pool.query("DELETE FROM sessions WHERE expires<=NOW()");
    await pool.execute(
      "INSERT INTO sessions VALUES(?,?,NOW()+INTERVAL 8 HOUR)",
      [digest(token), u.id],
    );
    res
      .cookie("sid", token, {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.COOKIE_SECURE === "true",
      })
      .json({});
  },
);
app.use("/api", async (req, res, next) => {
  const token = req.headers.cookie?.match(/(?:^|; *)sid=([a-f0-9]{64})/)?.[1];
  check(token, "Sign in", 401);
  req.token = digest(token);
  const [[user]] = await pool.execute(
    "SELECT id,name,role FROM sessions JOIN users ON user_id=id WHERE token=? AND expires>NOW() AND active",
    [req.token],
  );
  check(user, "Sign in", 401);
  req.user = user;
  next();
});
app.get("/api/state", async (req, res) => {
  const me = req.user,
    member = me.role === "member";
  const rows = async (sql, args = []) => (await pool.execute(sql, args))[0];
  const history = (sql) =>
    rows(
      sql + (member ? " WHERE member_id=?" : "") + " ORDER BY id DESC",
      member ? [me.id] : [],
    );
  res.json({
    me,
    books: await rows("SELECT * FROM catalog ORDER BY title"),
    users: member
      ? []
      : await rows(
          "SELECT id,name,email,active,role FROM users " +
            (me.role === "admin" ? "" : "WHERE role='member'") +
            " ORDER BY name",
        ),
    copies: await rows(
      "SELECT c.id,book_id,l.id IS NULL AS available FROM copies c LEFT JOIN loans l ON l.open_copy=c.id",
    ),
    loans: await history(
      "SELECT id,copy_id,member_id,borrowed,due,returned,returned IS NULL AND due<CURDATE() AS overdue FROM loans",
    ),
    reservations: await history("SELECT * FROM reservations"),
  });
});
async function change(req, sql) {
  const b = req.body,
    me = req.user,
    staff = me.role !== "member";
  const member = () => (staff ? id(b.member) : me.id);
  switch (req.params.action) {
    case "logout":
      return sql("DELETE FROM sessions WHERE token=?", [req.token]);
    case "cancel":
      return sql(
        "DELETE FROM reservations WHERE id=?" +
          (staff ? "" : " AND member_id=?"),
        staff ? [id(b.id)] : [id(b.id), me.id],
      );
    case "reserve":
      check(
        (await sql("SELECT id FROM books WHERE id=? FOR UPDATE", [id(b.book)]))
          .length,
      );
      check(
        (
          await sql(
            "SELECT id FROM users WHERE active AND role='member' AND id=? FOR UPDATE",
            [member()],
          )
        ).length,
      );
      return sql("INSERT INTO reservations(book_id,member_id) VALUES(?,?)", [
        id(b.book),
        member(),
      ]);
  }
  check(staff, "Staff only", 403);
  switch (req.params.action) {
    case "borrow":
      check(/^\d{4}-\d\d-\d\d$/.test(b.due));
      return sql("CALL checkout(?,?,?)", [id(b.copy), member(), b.due]);
    case "return":
      return sql("CALL checkin(?)", [id(b.id)]);
    case "copy":
      return sql("INSERT INTO copies(book_id) VALUES(?)", [id(b.book)]);
    case "removeCopy":
      return sql("DELETE FROM copies WHERE id=?", [id(b.id)]);
    case "delete":
      return sql("DELETE FROM books WHERE id=?", [id(b.id)]);
    case "book": {
      const year = id(b.year);
      check(year <= 9999);
      const names = [
        ...new Set(
          str(b.authors, 900)
            .split(",")
            .map((n) => str(n)),
        ),
      ];
      const lookup = async (table, name) => {
        const result = await sql(
          "INSERT INTO " +
            table +
            "(name) VALUES(?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)",
          [name],
        );
        return result.insertId;
      };
      const fields = [
        str(b.title, 200),
        str(b.isbn, 20),
        year,
        await lookup("categories", str(b.category)),
      ];
      let book;
      if (b.id) {
        book = id(b.id);
        await sql(
          "UPDATE books SET title=?,isbn=?,published=?,category_id=? WHERE id=?",
          [...fields, book],
        );
        await sql("DELETE FROM book_authors WHERE book_id=?", [book]);
      } else {
        book = (
          await sql(
            "INSERT INTO books(title,isbn,published,category_id) VALUES(?,?,?,?)",
            fields,
          )
        ).insertId;
        await sql("INSERT INTO copies(book_id) VALUES(?)", [book]);
      }
      for (const name of names)
        await sql("INSERT INTO book_authors VALUES(?,?)", [
          book,
          await lookup("authors", name),
        ]);
      return;
    }
    case "user": {
      const admin = me.role === "admin";
      check(
        b.role === "member" || (admin && b.role === "librarian"),
        "Role restricted",
        403,
      );
      check(/^[^@\s]+@[^@\s]+$/.test(str(b.email, 180)));
      const fields = [str(b.name), b.email.trim()];
      if (!b.id) {
        check(str(b.password, 128).length >= 12, "Use at least 12 characters");
        return sql(
          "INSERT INTO users(name,email,role,password_hash) VALUES(?,?,?,?)",
          [...fields, b.role, await hash(b.password)],
        );
      }
      const uid = id(b.id);
      const [user] = await sql("SELECT role FROM users WHERE id=? FOR UPDATE", [
        uid,
      ]);
      check(
        user && user.role === b.role && typeof b.active === "boolean",
        "Role restricted",
        403,
      );
      await sql("UPDATE users SET name=?,email=?,active=? WHERE id=?", [
        ...fields,
        b.active,
        uid,
      ]);
      if (!b.active) {
        await sql("DELETE FROM sessions WHERE user_id=?", [uid]);
        await sql("DELETE FROM reservations WHERE member_id=?", [uid]);
      }
      return;
    }
    default:
      check(false, "Unknown action", 404);
  }
}
app.post("/api/:action", async (req, res) => {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    await change(req, async (q, args) => (await db.execute(q, args))[0]);
    await db.commit();
    if (req.params.action === "logout") res.clearCookie("sid");
    res.json({});
  } catch (e) {
    await db.rollback();
    throw e;
  } finally {
    db.release();
  }
});
app.use((e, req, res, next) => {
  if (e.sqlState === "45000")
    return res.status(409).json({ error: e.sqlMessage });
  if (e.errno)
    return res
      .status(409)
      .json({
        error:
          "Check for duplicates, invalid dates, existing history or unavailable copies.",
      });
  res
    .status(e.status || 500)
    .json({ error: e.status && !e.type ? e.message : "Request failed" });
});
if (require.main === module)
  app.listen(3000, "127.0.0.1", () => console.log("http://127.0.0.1:3000"));
module.exports = app;
