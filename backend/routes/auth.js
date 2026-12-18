const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { randomBytes } = require("node:crypto");
const {
  pools,
  withTx,
  setAesMode,
  getFieldEncKey,
  hash,
  verifyPassword,
} = require("../db");
const {
  check,
  str,
  optStr,
  emailStr,
  digest,
  writeAudit,
} = require("../middleware/validate");
const { requireAuth } = require("../middleware/auth");
const { sendMail } = require("../services/mailer");

const router = express.Router();

const isTest = () => process.env.TEST_LIBRARY === "yes";

const authLimiter = rateLimit({
  windowMs: 60_000,
  limit: () => (isTest() ? 500 : 20),
  standardHeaders: true,
  legacyHeaders: false,
});

function setSessionCookie(res, token) {
  res.cookie("sid", token, {
    httpOnly: true,
    sameSite: "strict",
    secure: !!process.env.VERCEL || process.env.COOKIE_SECURE === "true",
    maxAge: 8 * 60 * 60 * 1000,
  });
}

router.post("/register", authLimiter, async (req, res) => {
  const { name, email, password, preferred_lang, phone, role } = req.body;
  if (role !== undefined && role !== "member") {
    check(false, "Cannot self-register with an elevated role", 403);
  }

  const cleanName = str(name, 120, "name");
  const cleanEmail = emailStr(email);
  const cleanPassword = str(password, 128, "password");
  check(cleanPassword.length >= 12, "Use at least 12 characters for password", 400);

  const lang = preferred_lang === "en" ? "en" : "vi";
  const cleanPhone = optStr(phone, 32);
  const encKey = getFieldEncKey();
  if (cleanPhone) {
    check(Boolean(encKey), "Phone encryption key is not configured", 400);
  }

  const passwordHash = await hash(cleanPassword);
  const token = randomBytes(32).toString("hex");
  const tokenHash = digest(token);

  const user = await withTx(pools.auth, async (conn) => {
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
       VALUES (?, ?, ?, 'member', ?, ?, ?)`,
      [cleanName, cleanEmail, passwordHash, lang, phoneEnc, phoneIv],
    );

    const userId = ins.insertId;
    await conn.execute(
      "INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, NOW() + INTERVAL 8 HOUR)",
      [tokenHash, userId],
    );
    await writeAudit(conn, userId, "user_registered", "users", userId, {
      role: "member",
      preferred_lang: lang,
    });

    const [[created]] = await conn.execute(
      "SELECT id, name, email, role, preferred_lang, bio, avatar_url, profile_public FROM users WHERE id = ?",
      [userId],
    );
    return created;
  });

  setSessionCookie(res, token);
  res.status(201).json({ user });
});

router.post("/login", authLimiter, async (req, res) => {
  const cleanEmail = emailStr(req.body.email);
  const rawPassword = req.body.password;
  check(typeof rawPassword === "string" && rawPassword.length > 0 && rawPassword.length <= 128, "Invalid password", 400);

  const [[user]] = await pools.auth.execute(
    "SELECT id, name, email, role, password_hash, active, preferred_lang, bio, avatar_url, profile_public FROM users WHERE email = ?",
    [cleanEmail],
  );

  const ok = (await verifyPassword(rawPassword, user?.password_hash)) && user?.active;
  check(ok, "Invalid credentials", 401);

  const token = randomBytes(32).toString("hex");
  await pools.auth.query("DELETE FROM sessions WHERE expires <= NOW()");
  const [insert] = await pools.auth.execute(
    `INSERT INTO sessions (token, user_id, expires)
     SELECT ?, id, NOW() + INTERVAL 8 HOUR FROM users
     WHERE id = ? AND active AND password_hash = ? AND role = ? FOR SHARE`,
    [digest(token), user.id, user.password_hash, user.role],
  );
  check(insert.affectedRows, "Invalid credentials", 401);

  setSessionCookie(res, token);
  res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      preferred_lang: user.preferred_lang,
      bio: user.bio,
      avatar_url: user.avatar_url,
      profile_public: Boolean(user.profile_public),
    },
  });
});

router.post("/logout", async (req, res) => {
  if (req.tokenHash) {
    await pools.auth.execute("DELETE FROM sessions WHERE token = ?", [req.tokenHash]);
  }
  res.clearCookie("sid");
  res.json({ ok: true });
});

router.post("/password/forgot", authLimiter, async (req, res) => {
  const cleanEmail = emailStr(req.body.email);
  if (process.env.VERCEL && (!process.env.MAIL_WEBHOOK?.startsWith("https://") ||
      !process.env.MAIL_TOKEN)) return res.status(503).json({ error: "Recovery unavailable" });

  const [[user]] = await pools.auth.execute(
    "SELECT id, name, email, active FROM users WHERE email = ?",
    [cleanEmail],
  );

  if (user && user.active) {
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = digest(rawToken);
    await pools.auth.execute("DELETE FROM password_reset_tokens WHERE expires_at <= NOW()");
    await pools.auth.execute(
      `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
       VALUES (?, ?, NOW() + INTERVAL 30 MINUTE)`,
      [tokenHash, user.id],
    );

    const resetUrl = `/reset-password?token=${rawToken}`;
    await sendMail({
      to: user.email,
      subject: "Folio · Reset your password",
      text: `Hello ${user.name}, use this token to reset your password within 30 minutes: ${rawToken}`,
      resetToken: rawToken,
      resetUrl,
    });
  }

  // Always return identical response to prevent account enumeration
  res.json({
    message: "If an active account with that email exists, a password reset link has been sent.",
  });
});

router.post("/password/reset", authLimiter, async (req, res) => {
  const rawToken = str(req.body.token, 128, "token");
  const newPassword = str(req.body.password, 128, "password");
  check(newPassword.length >= 12, "Use at least 12 characters for password", 400);

  const tokenHash = digest(rawToken);
  const newHash = await hash(newPassword);

  await withTx(pools.auth, async (conn) => {
    const [[row]] = await conn.execute(
      `SELECT token_hash, user_id
       FROM password_reset_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [tokenHash],
    );
    check(row, "Password reset token is invalid or expired", 400);

    await conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", [
      newHash,
      row.user_id,
    ]);
    await conn.execute(
      "UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL",
      [row.user_id],
    );
    // Revoke all active sessions after password reset
    await conn.execute("DELETE FROM sessions WHERE user_id = ?", [row.user_id]);
    await writeAudit(conn, row.user_id, "password_reset", "users", row.user_id, {
      sessions_revoked: true,
    });
  });

  res.clearCookie("sid");
  res.json({ message: "Password updated. Please sign in with your new password." });
});

router.get("/me", requireAuth, async (req, res) => {
  const encKey = getFieldEncKey();
  const conn = await req.db.getConnection();
  try {
    let phone = null;
    const [[row]] = await conn.execute(
      `SELECT id, name, email, role, active, bio, avatar_url, preferred_lang,
              profile_public, phone_enc, phone_iv, created_at
       FROM users WHERE id = ?`,
      [req.user.id],
    );
    check(row, "User not found", 404);

    if (row.phone_enc && row.phone_iv && encKey) {
      await setAesMode(conn);
      const [[dec]] = await conn.execute(
        "SELECT CAST(AES_DECRYPT(?, UNHEX(?), ?) AS CHAR) AS phone",
        [row.phone_enc, encKey, row.phone_iv],
      );
      phone = dec?.phone || null;
    }

    const [[counts]] = await conn.execute(
      `SELECT
        (SELECT COUNT(*) FROM loans WHERE member_id = ? AND returned IS NULL AND status = 'open') AS active_loans,
        (SELECT COUNT(*) FROM reservations WHERE member_id = ?) AS active_reservations,
        (SELECT COALESCE(SUM(f.amount), 0) FROM fines f JOIN loans l ON l.id = f.loan_id WHERE l.member_id = ? AND f.status = 'unpaid') AS unpaid_fines_vnd,
        (SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = FALSE) AS unread_notifications`,
      [req.user.id, req.user.id, req.user.id, req.user.id],
    );

    res.json({
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        active: Boolean(row.active),
        bio: row.bio,
        avatar_url: row.avatar_url,
        preferred_lang: row.preferred_lang,
        profile_public: Boolean(row.profile_public),
        phone,
        created_at: row.created_at,
      },
      counts: {
        active_loans: Number(counts.active_loans),
        active_reservations: Number(counts.active_reservations),
        unpaid_fines_vnd: Number(counts.unpaid_fines_vnd),
        unread_notifications: Number(counts.unread_notifications),
      },
    });
  } finally {
    conn.release();
  }
});

module.exports = router;
