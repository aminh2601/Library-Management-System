const express = require("express");
const { withTx } = require("../db");
const {
  check,
  optStr,
  posInt,
  dateStr,
  parsePagination,
  writeAudit,
} = require("../middleware/validate");
const { requireAuth, requireStaff } = require("../middleware/auth");

const router = express.Router();

// Reader self-scoped circulation endpoints
router.get("/me/loans", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT l.id, l.copy_id, l.member_id, l.borrowed, l.due, l.returned, l.status,
            (l.returned IS NULL AND l.status = 'open' AND l.due < CURDATE()) AS overdue,
            cp.barcode, cp.shelf_location, b.id AS book_id, b.title AS book_title, b.cover_url,
            (SELECT COUNT(*) FROM renewals r WHERE r.loan_id = l.id) AS renewal_count
     FROM loans l
     JOIN copies cp ON cp.id = l.copy_id
     JOIN books b ON b.id = cp.book_id
     WHERE l.member_id = ?
     ORDER BY (l.returned IS NULL) DESC, l.id DESC`,
    [req.user.id],
  );
  res.json({ items });
});

router.get("/me/reservations", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT r.id, r.book_id, r.member_id, r.created,
            b.title AS book_title, b.cover_url,
            (1 + (SELECT COUNT(*) FROM reservations r2 WHERE r2.book_id = r.book_id AND r2.id < r.id)) AS queue_position,
            (SELECT COUNT(*) FROM reservations r3 WHERE r3.book_id = r.book_id) AS queue_total
     FROM reservations r
     JOIN books b ON b.id = r.book_id
     WHERE r.member_id = ?
     ORDER BY r.id DESC`,
    [req.user.id],
  );
  res.json({ items });
});

router.get("/me/fines", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT f.id, f.loan_id, l.member_id, f.fine_type, f.amount, f.currency, f.status,
            f.created_at, f.settled_at, f.notes,
            b.id AS book_id, b.title AS book_title, l.borrowed, l.due, l.returned
     FROM fines f
     JOIN loans l ON l.id = f.loan_id
     JOIN copies cp ON cp.id = l.copy_id
     JOIN books b ON b.id = cp.book_id
     WHERE l.member_id = ?
     ORDER BY (f.status = 'unpaid') DESC, f.id DESC`,
    [req.user.id],
  );
  res.json({ items });
});

router.get("/me/notifications", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT id, kind, title, message, is_read, created_at
     FROM notifications
     WHERE user_id = ?
     ORDER BY is_read ASC, created_at DESC, id DESC
     LIMIT 50`,
    [req.user.id],
  );
  res.json({ items });
});

router.patch("/me/notifications/:id/read", requireAuth, async (req, res) => {
  const notifId = posInt(req.params.id, "notification id");
  const [upd] = await req.db.execute(
    "UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?",
    [notifId, req.user.id],
  );
  check(upd.affectedRows > 0, "Notification not found", 404);
  res.json({ ok: true });
});

router.post("/reservations", requireAuth, async (req, res) => {
  const bookId = posInt(req.body.book_id ?? req.body.book, "book_id");
  const isStaff = req.user.role === "librarian" || req.user.role === "admin";
  if (!isStaff && req.body.member_id !== undefined && Number(req.body.member_id) !== req.user.id) {
    check(false, "Cannot reserve on behalf of another member", 403);
  }
  const memberId = isStaff && req.body.member_id ? posInt(req.body.member_id, "member_id") : req.user.id;

  const reservation = await withTx(req.db, async (conn) => {
    await conn.execute("CALL place_reservation(?, ?)", [bookId, memberId]);
    const [[row]] = await conn.execute(
      "SELECT * FROM reservations WHERE book_id = ? AND member_id = ?",
      [bookId, memberId],
    );
    await writeAudit(conn, req.user.id, "reservation_created", "reservations", row.id, {
      bookId,
      memberId,
    });
    return row;
  });

  res.status(201).json({ reservation });
});

router.delete("/reservations/:id", requireAuth, async (req, res) => {
  const resId = posInt(req.params.id, "reservation id");
  const isStaff = req.user.role === "librarian" || req.user.role === "admin";

  await withTx(req.db, async (conn) => {
    const [[existing]] = await conn.execute(
      "SELECT id, member_id, book_id FROM reservations WHERE id = ? FOR UPDATE",
      [resId],
    );
    check(existing, "Reservation not found", 404);
    if (!isStaff && existing.member_id !== req.user.id) {
      check(false, "Cannot cancel another member's reservation", 403);
    }

    await conn.execute("DELETE FROM reservations WHERE id = ?", [resId]);
    await writeAudit(conn, req.user.id, "reservation_cancelled", "reservations", resId, {
      bookId: existing.book_id,
      memberId: existing.member_id,
    });
  });

  res.json({ ok: true });
});

router.post("/loans/:id/renew", requireAuth, async (req, res) => {
  const loanId = posInt(req.params.id, "loan id");
  const isStaff = req.user.role === "librarian" || req.user.role === "admin";

  const loan = await withTx(req.db, async (conn) => {
    await conn.execute("CALL renew_loan(?, ?, ?)", [loanId, req.user.id, isStaff]);
    await writeAudit(conn, req.user.id, "loan_renewed", "loans", loanId, { isStaff });
    const [[row]] = await conn.execute("SELECT * FROM loans WHERE id = ?", [loanId]);
    return row;
  });

  res.json({ loan });
});

// Staff circulation endpoints
router.get("/loans", requireStaff, async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query, 50, 200);
  const where = [];
  const params = [];

  if (req.query.status === "open") {
    where.push("l.returned IS NULL AND l.status = 'open'");
  } else if (req.query.status === "overdue") {
    where.push("l.returned IS NULL AND l.status = 'open' AND l.due < CURDATE()");
  } else if (req.query.status === "returned") {
    where.push("l.status = 'returned'");
  } else if (req.query.status === "lost") {
    where.push("l.status = 'lost'");
  }

  if (req.query.memberId) {
    where.push("l.member_id = ?");
    params.push(posInt(req.query.memberId, "memberId"));
  }

  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  const [[countRow]] = await req.db.execute(
    `SELECT COUNT(*) AS total FROM loans l ${whereSql}`,
    params,
  );
  const [items] = await req.db.execute(
    `SELECT l.id, l.copy_id, l.member_id, l.borrowed, l.due, l.returned, l.status,
            (l.returned IS NULL AND l.status = 'open' AND l.due < CURDATE()) AS overdue,
            cp.barcode, b.id AS book_id, b.title AS book_title,
            u.name AS member_name, u.email AS member_email,
            (SELECT COUNT(*) FROM renewals r WHERE r.loan_id = l.id) AS renewal_count
     FROM loans l
     JOIN copies cp ON cp.id = l.copy_id
     JOIN books b ON b.id = cp.book_id
     JOIN users u ON u.id = l.member_id
     ${whereSql}
     ORDER BY (l.returned IS NULL) DESC, l.id DESC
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

router.get("/reservations", requireStaff, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT r.id, r.book_id, r.member_id, r.created,
            b.title AS book_title, u.name AS member_name, u.email AS member_email,
            (1 + (SELECT COUNT(*) FROM reservations r2 WHERE r2.book_id = r.book_id AND r2.id < r.id)) AS queue_position
     FROM reservations r
     JOIN books b ON b.id = r.book_id
     JOIN users u ON u.id = r.member_id
     ORDER BY r.book_id ASC, r.id ASC`,
  );
  res.json({ items });
});

router.post("/loans", requireStaff, async (req, res) => {
  const copyId = posInt(req.body.copy_id ?? req.body.copy, "copy_id");
  const memberId = posInt(req.body.member_id ?? req.body.member, "member_id");
  const due = req.body.due ? dateStr(req.body.due, "due") : null;

  const loan = await withTx(req.db, async (conn) => {
    let targetDue = due;
    if (!targetDue) {
      const [[pol]] = await conn.execute(
        "SELECT policy_value FROM library_policies WHERE policy_key = 'loan_days'",
      );
      const loanDays = Number(pol?.policy_value || 14);
      const [[dateRow]] = await conn.execute(
        "SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') AS d",
        [loanDays],
      );
      targetDue = dateRow.d;
    }

    await conn.execute("CALL checkout(?, ?, ?)", [copyId, memberId, targetDue]);

    const [[created]] = await conn.execute(
      `SELECT l.*, cp.book_id, b.title AS book_title
       FROM loans l
       JOIN copies cp ON cp.id = l.copy_id
       JOIN books b ON b.id = cp.book_id
       WHERE l.open_copy = ?`,
      [copyId],
    );
    await writeAudit(conn, req.user.id, "loan_checked_out", "loans", created.id, {
      copyId,
      memberId,
      due: targetDue,
    });
    return created;
  });

  res.status(201).json({ loan });
});

router.post("/loans/:id/return", requireStaff, async (req, res) => {
  const loanId = posInt(req.params.id, "loan id");
  const loan = await withTx(req.db, async (conn) => {
    await conn.execute("CALL checkin(?)", [loanId]);
    await writeAudit(conn, req.user.id, "loan_returned", "loans", loanId, {});
    const [[row]] = await conn.execute("SELECT * FROM loans WHERE id = ?", [loanId]);
    return row;
  });
  res.json({ loan });
});

router.post("/loans/:id/lost", requireStaff, async (req, res) => {
  const loanId = posInt(req.params.id, "loan id");
  const loan = await withTx(req.db, async (conn) => {
    await conn.execute("CALL report_lost(?, ?)", [loanId, req.user.id]);
    const [[row]] = await conn.execute("SELECT * FROM loans WHERE id = ?", [loanId]);
    return row;
  });
  res.json({ loan });
});

router.get("/fines", requireStaff, async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) {
    check(["unpaid", "paid", "waived"].includes(req.query.status), "Invalid status filter", 400);
    where.push("f.status = ?");
    params.push(req.query.status);
  }
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  const [items] = await req.db.execute(
    `SELECT f.*, l.member_id, u.name AS member_name, u.email AS member_email,
            b.title AS book_title, l.borrowed, l.due, l.returned
     FROM fines f
     JOIN loans l ON l.id = f.loan_id
     JOIN users u ON u.id = l.member_id
     JOIN copies cp ON cp.id = l.copy_id
     JOIN books b ON b.id = cp.book_id
     ${whereSql}
     ORDER BY (f.status = 'unpaid') DESC, f.id DESC`,
    params,
  );
  res.json({ items });
});

router.post("/fines/:id/settle", requireStaff, async (req, res) => {
  const fineId = posInt(req.params.id, "fine id");
  const status = req.body.status === "waived" ? "waived" : "paid";
  const notes = optStr(req.body.notes, 255);

  const fine = await withTx(req.db, async (conn) => {
    await conn.execute("CALL settle_fine(?, ?, ?, ?)", [fineId, req.user.id, status, notes]);
    const [[row]] = await conn.execute("SELECT f.*, l.member_id FROM fines f JOIN loans l ON l.id = f.loan_id WHERE f.id = ?", [fineId]);
    return row;
  });

  res.json({ fine });
});

module.exports = router;
