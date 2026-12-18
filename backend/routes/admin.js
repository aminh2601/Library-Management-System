const express = require("express");
const { randomBytes } = require("node:crypto");
const { withTx, setAesMode, getFieldEncKey, hash } = require("../db");
const {
  check,
  str,
  optStr,
  emailStr,
  posInt,
  dateStr,
  boolVal,
  parsePagination,
  writeAudit,
} = require("../middleware/validate");
const { requireRole, requireStaff } = require("../middleware/auth");

const router = express.Router();

const SAFE_USER_COLS =
  "id, name, email, role, active, bio, avatar_url, preferred_lang, profile_public, created_at, updated_at";

// Members management (Librarian & Admin)
router.get("/members", requireStaff, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT ${SAFE_USER_COLS}
     FROM users
     WHERE role = 'member'
     ORDER BY name ASC, id ASC`,
  );
  res.json({ items });
});

router.post("/members", requireStaff, async (req, res) => {
  const name = str(req.body.name, 120, "name");
  const email = emailStr(req.body.email);
  const password = str(req.body.password, 128, "password");
  check(password.length >= 12, "Use at least 12 characters for password", 400);
  check(!req.body.role || req.body.role === "member", "Role restricted to member", 403);

  const passwordHash = await hash(password);
  const member = await withTx(req.db, async (conn) => {
    const [ins] = await conn.execute(
      `INSERT INTO users (name, email, password_hash, role, preferred_lang)
       VALUES (?, ?, ?, 'member', ?)`,
      [name, email, passwordHash, req.body.preferred_lang === "en" ? "en" : "vi"],
    );
    await writeAudit(conn, req.user.id, "member_created", "users", ins.insertId, { email });
    const [[row]] = await conn.execute(`SELECT ${SAFE_USER_COLS} FROM users WHERE id = ?`, [
      ins.insertId,
    ]);
    return row;
  });

  res.status(201).json({ member });
});

router.patch("/members/:id", requireStaff, async (req, res) => {
  const uid = posInt(req.params.id, "member id");
  const b = req.body;

  const member = await withTx(req.db, async (conn) => {
    const [[existing]] = await conn.execute(
      `SELECT ${SAFE_USER_COLS} FROM users WHERE id = ? FOR UPDATE`,
      [uid],
    );
    check(existing, "User not found", 404);
    check(existing.role === "member", "Librarians can only edit member accounts", 403);
    if (b.role !== undefined && b.role !== "member") {
      check(false, "Role restricted", 403);
    }

    const name = b.name !== undefined ? str(b.name, 120, "name") : existing.name;
    const email = b.email !== undefined ? emailStr(b.email) : existing.email;
    const active =
      b.active !== undefined ? boolVal(b.active, "active") : Boolean(existing.active);

    await conn.execute("UPDATE users SET name = ?, email = ?, active = ? WHERE id = ?", [
      name,
      email,
      active,
      uid,
    ]);

    if (!active) {
      await conn.execute("DELETE FROM sessions WHERE user_id = ?", [uid]);
      await conn.execute("DELETE FROM reservations WHERE member_id = ?", [uid]);
    }

    await writeAudit(conn, req.user.id, "member_updated", "users", uid, { active });
    const [[row]] = await conn.execute(`SELECT ${SAFE_USER_COLS} FROM users WHERE id = ?`, [uid]);
    return row;
  });

  res.json({ member });
});

// Admin Users governance (Admin only)
router.get("/users", requireRole("admin"), async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT ${SAFE_USER_COLS} FROM users ORDER BY FIELD(role, 'admin', 'librarian', 'member'), name ASC`,
  );
  res.json({ items });
});

router.get("/users/:id", requireRole("admin"), async (req, res) => {
  const uid = posInt(req.params.id, "user id");
  const encKey = getFieldEncKey();
  const conn = await req.db.getConnection();
  try {
    const [[row]] = await conn.execute(
      `SELECT ${SAFE_USER_COLS}, phone_enc, phone_iv FROM users WHERE id = ?`,
      [uid],
    );
    check(row, "User not found", 404);

    let phone = null;
    if (row.phone_enc && row.phone_iv && encKey) {
      await setAesMode(conn);
      const [[dec]] = await conn.execute(
        "SELECT CAST(AES_DECRYPT(?, UNHEX(?), ?) AS CHAR) AS phone",
        [row.phone_enc, encKey, row.phone_iv],
      );
      phone = dec?.phone || null;
    }

    delete row.phone_enc;
    delete row.phone_iv;
    res.json({ user: { ...row, active: Boolean(row.active), phone } });
  } finally {
    conn.release();
  }
});

router.post("/users", requireRole("admin"), async (req, res) => {
  const b = req.body;
  const name = str(b.name, 120, "name");
  const email = emailStr(b.email);
  const password = str(b.password, 128, "password");
  check(password.length >= 12, "Use at least 12 characters for password", 400);
  const role = b.role;
  check(["member", "librarian", "admin"].includes(role), "Invalid role", 400);
  const cleanPhone = optStr(b.phone, 32);
  const encKey = getFieldEncKey();
  if (cleanPhone) check(Boolean(encKey), "Phone encryption key not configured", 400);

  const passwordHash = await hash(password);
  const user = await withTx(req.db, async (conn) => {
    let phoneEnc = null;
    let phoneIv = null;
    if (cleanPhone && encKey) {
      await setAesMode(conn);
      phoneIv = randomBytes(16);
      const [[encRow]] = await conn.execute(
        "SELECT AES_ENCRYPT(?, UNHEX(?), ?) AS enc",
        [cleanPhone, encKey, phoneIv],
      );
      phoneEnc = encRow.enc;
    }

    const [ins] = await conn.execute(
      `INSERT INTO users (name, email, password_hash, role, preferred_lang, phone_enc, phone_iv)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, email, passwordHash, role, b.preferred_lang === "en" ? "en" : "vi", phoneEnc, phoneIv],
    );
    await writeAudit(conn, req.user.id, "user_created", "users", ins.insertId, { role, email });
    const [[row]] = await conn.execute(`SELECT ${SAFE_USER_COLS} FROM users WHERE id = ?`, [
      ins.insertId,
    ]);
    return row;
  });

  res.status(201).json({ user });
});

router.patch("/users/:id", requireRole("admin"), async (req, res) => {
  const uid = posInt(req.params.id, "user id");
  const b = req.body;

  const user = await withTx(req.db, async (conn) => {
    const [[existing]] = await conn.execute(
      `SELECT ${SAFE_USER_COLS} FROM users WHERE id = ? FOR UPDATE`,
      [uid],
    );
    check(existing, "User not found", 404);

    const name = b.name !== undefined ? str(b.name, 120, "name") : existing.name;
    const email = b.email !== undefined ? emailStr(b.email) : existing.email;
    const role = b.role !== undefined ? b.role : existing.role;
    check(["member", "librarian", "admin"].includes(role), "Invalid role", 400);
    const active =
      b.active !== undefined ? boolVal(b.active, "active") : Boolean(existing.active);

    if (uid === req.user.id && (!active || role !== "admin")) {
      check(false, "Cannot deactivate or demote your own admin session", 400);
    }

    await conn.execute(
      "UPDATE users SET name = ?, email = ?, role = ?, active = ? WHERE id = ?",
      [name, email, role, active, uid],
    );

    if (!active || role !== existing.role) {
      await conn.execute("DELETE FROM sessions WHERE user_id = ?", [uid]);
      await conn.execute("DELETE FROM reservations WHERE member_id = ?", [uid]);
    }

    await writeAudit(conn, req.user.id, "user_updated", "users", uid, {
      role,
      active,
    });
    const [[row]] = await conn.execute(`SELECT ${SAFE_USER_COLS} FROM users WHERE id = ?`, [uid]);
    return row;
  });

  res.json({ user });
});

// Library policies
router.get("/policies", async (req, res) => {
  const [items] = await req.db.execute(
    "SELECT policy_key, policy_value, description, updated_at FROM library_policies ORDER BY policy_key ASC",
  );
  res.json({ items });
});

router.patch("/policies", requireRole("admin"), async (req, res) => {
  const rules = {
    loan_days: { min: 1, max: 90 },
    max_renewals: { min: 0, max: 10 },
    renewal_days: { min: 1, max: 60 },
    fine_per_day_vnd: { min: 0, max: 500000 },
    max_active_loans: { min: 1, max: 50 },
  };

  const entries = Object.entries(req.body || {});
  check(entries.length > 0, "Provide at least one policy key to update", 400);

  const items = await withTx(req.db, async (conn) => {
    for (const [key, rawVal] of entries) {
      const bound = rules[key];
      check(bound, `Unknown policy key: ${key}`, 400);
      const val = Number(rawVal);
      check(
        Number.isSafeInteger(val) && val >= bound.min && val <= bound.max,
        `Invalid value for ${key}`,
        400,
      );
      await conn.execute(
        "UPDATE library_policies SET policy_value = ? WHERE policy_key = ?",
        [String(val), key],
      );
      await writeAudit(conn, req.user.id, "policy_updated", "library_policies", key, {
        newValue: val,
      });
    }
    const [rows] = await conn.execute(
      "SELECT policy_key, policy_value, description, updated_at FROM library_policies ORDER BY policy_key ASC",
    );
    return rows;
  });

  res.json({ items });
});

// Audit logs (Admin only)
router.get("/audit-logs", requireRole("admin"), async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query, 50, 200);
  const where = [];
  const params = [];

  if (typeof req.query.action === "string" && req.query.action.trim()) {
    where.push("al.action = ?");
    params.push(req.query.action.trim());
  }
  if (typeof req.query.entityType === "string" && req.query.entityType.trim()) {
    where.push("al.entity_type = ?");
    params.push(req.query.entityType.trim());
  }

  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  const [[countRow]] = await req.db.execute(
    `SELECT COUNT(*) AS total FROM audit_logs al ${whereSql}`,
    params,
  );
  const [items] = await req.db.execute(
    `SELECT al.id, al.actor_id, u.name AS actor_name, u.role AS actor_role,
            al.action, al.entity_type, al.entity_id, al.details, al.created_at
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.actor_id
     ${whereSql}
     ORDER BY al.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );

  res.json({
    items,
    pagination: {
      page,
      limit,
      total: Number(countRow.total),
      totalPages: Math.max(1, Math.ceil(Number(countRow.total) / limit)),
    },
  });
});

// Analytical & Reconciliation Reports (Librarian & Admin)
router.get("/reports/loans", requireStaff, async (req, res) => {
  const period = req.query.period || "monthly";
  check(["daily", "monthly", "annual"].includes(period), "Invalid report period", 400);

  const fmt = period === "daily" ? "%Y-%m-%d" : period === "annual" ? "%Y" : "%Y-%m";
  const where = [];
  const params = [];

  if (req.query.from) {
    where.push("l.borrowed >= ?");
    params.push(dateStr(req.query.from, "from"));
  }
  if (req.query.to) {
    where.push("l.borrowed <= ?");
    params.push(dateStr(req.query.to, "to"));
  }

  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";

  const [[kpis]] = await req.db.execute(
    `SELECT
       COUNT(*) AS total_loans,
       SUM(l.returned IS NULL AND l.status = 'open') AS open_loans,
       SUM(l.returned IS NULL AND l.status = 'open' AND l.due < CURDATE()) AS overdue_loans,
       SUM(l.status = 'lost') AS lost_loans
     FROM loans l ${whereSql}`,
    params,
  );

  const [[inv]] = await req.db.execute(
    `SELECT
       (SELECT COUNT(*) FROM books WHERE archived = FALSE) AS total_books,
       (SELECT COUNT(*) FROM copies WHERE status <> 'retired') AS total_copies,
       (SELECT COUNT(*) FROM copies cp LEFT JOIN loans l ON l.open_copy = cp.id WHERE cp.status = 'available' AND l.id IS NULL) AS available_copies,
       (SELECT COALESCE(SUM(amount), 0) FROM fines WHERE status = 'unpaid') AS unpaid_fines_vnd,
       (SELECT COALESCE(SUM(amount), 0) FROM fines WHERE status = 'paid') AS paid_fines_vnd`,
  );

  const [byPeriod] = await req.db.execute(
    `SELECT DATE_FORMAT(l.borrowed, '${fmt}') AS period, COUNT(*) AS loan_count
     FROM loans l
     ${whereSql}
     GROUP BY DATE_FORMAT(l.borrowed, '${fmt}')
     ORDER BY period ASC`,
    params,
  );

  // Aggregate per book_id & period first so multi-author / multi-category books are NEVER double-counted
  const [topBooksByPeriod] = await req.db.execute(
    `WITH book_period_loans AS (
       SELECT DATE_FORMAT(l.borrowed, '${fmt}') AS period,
              cp.book_id,
              COUNT(*) AS loan_count
       FROM loans l
       JOIN copies cp ON cp.id = l.copy_id
       ${whereSql}
       GROUP BY DATE_FORMAT(l.borrowed, '${fmt}'), cp.book_id
     ),
     ranked AS (
       SELECT bpl.period,
              bpl.book_id,
              b.title,
              bpl.loan_count,
              DENSE_RANK() OVER (PARTITION BY bpl.period ORDER BY bpl.loan_count DESC) AS period_rank
       FROM book_period_loans bpl
       JOIN books b ON b.id = bpl.book_id
     )
     SELECT period, period_rank, book_id, title, loan_count
     FROM ranked
     WHERE period_rank <= 5
     ORDER BY period DESC, period_rank ASC, title ASC`,
    params,
  );

  const [topBooksOverall] = await req.db.execute(
    `WITH book_loans AS (
       SELECT cp.book_id, COUNT(*) AS loan_count
       FROM loans l
       JOIN copies cp ON cp.id = l.copy_id
       ${whereSql}
       GROUP BY cp.book_id
     )
     SELECT bl.book_id, b.title, bl.loan_count,
            DENSE_RANK() OVER (ORDER BY bl.loan_count DESC) AS overall_rank
     FROM book_loans bl
     JOIN books b ON b.id = bl.book_id
     ORDER BY overall_rank ASC, b.title ASC
     LIMIT 10`,
    params,
  );

  const [categoryBreakdown] = await req.db.execute(
    `SELECT cat.name AS category, COUNT(*) AS loan_count
     FROM loans l
     JOIN copies cp ON cp.id = l.copy_id
     JOIN book_categories bc ON bc.book_id = cp.book_id AND bc.is_primary = TRUE
     JOIN categories cat ON cat.id = bc.category_id
     ${whereSql}
     GROUP BY cat.id, cat.name
     ORDER BY loan_count DESC, cat.name ASC`,
    params,
  );

  const periodSum = byPeriod.reduce((acc, row) => acc + Number(row.loan_count), 0);

  res.json({
    period,
    kpis: {
      total_loans: Number(kpis.total_loans || 0),
      open_loans: Number(kpis.open_loans || 0),
      overdue_loans: Number(kpis.overdue_loans || 0),
      lost_loans: Number(kpis.lost_loans || 0),
      total_books: Number(inv.total_books || 0),
      total_copies: Number(inv.total_copies || 0),
      available_copies: Number(inv.available_copies || 0),
      unpaid_fines_vnd: Number(inv.unpaid_fines_vnd || 0),
      paid_fines_vnd: Number(inv.paid_fines_vnd || 0),
    },
    byPeriod: byPeriod.map((r) => ({ period: r.period, loan_count: Number(r.loan_count) })),
    topBooksByPeriod: topBooksByPeriod.map((r) => ({
      ...r,
      loan_count: Number(r.loan_count),
      period_rank: Number(r.period_rank),
    })),
    topBooksOverall: topBooksOverall.map((r) => ({
      ...r,
      loan_count: Number(r.loan_count),
      overall_rank: Number(r.overall_rank),
    })),
    categoryBreakdown: categoryBreakdown.map((r) => ({
      category: r.category,
      loan_count: Number(r.loan_count),
    })),
    reconciliation: {
      raw_total: Number(kpis.total_loans || 0),
      period_sum: periodSum,
      matches: periodSum === Number(kpis.total_loans || 0),
    },
  });
});

module.exports = router;
