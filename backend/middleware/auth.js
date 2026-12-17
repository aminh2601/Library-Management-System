const { pools, poolForUser } = require("../db");
const { check, digest } = require("./validate");

async function attachSession(req, res, next) {
  const cookieHeader = req.headers.cookie || "";
  const token = cookieHeader.match(/(?:^|;\s*)sid=([a-f0-9]{64})/)?.[1] || null;
  req.user = null;
  req.tokenHash = null;
  req.db = pools.guest;

  if (!token) return next();

  const tokenHash = digest(token);
  const [[user]] = await pools.auth.execute(
    `SELECT u.id, u.name, u.email, u.role, u.preferred_lang, u.bio, u.avatar_url, u.profile_public
     FROM sessions s
     JOIN users u ON s.user_id = u.id
     WHERE s.token = ? AND s.expires > NOW() AND u.active = TRUE`,
    [tokenHash],
  );

  if (user) {
    req.user = user;
    req.tokenHash = tokenHash;
    req.db = poolForUser(user);
  }
  return next();
}

function requireAuth(req, res, next) {
  check(req.user, "Sign in required", 401);
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    check(req.user, "Sign in required", 401);
    check(roles.includes(req.user.role), "Forbidden", 403);
    next();
  };
}

function requireStaff(req, res, next) {
  check(req.user, "Sign in required", 401);
  check(req.user.role === "librarian" || req.user.role === "admin", "Staff only", 403);
  next();
}

module.exports = {
  attachSession,
  requireAuth,
  requireRole,
  requireStaff,
};
