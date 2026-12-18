if (process.env.FOLIO_VERCEL_DEMO === "1" && process.env.VERCEL_ENV !== "production") {
  module.exports = require("../backend/demo-api");
} else if (!process.env.DB_HOST || !process.env.DB_PASSWORD &&
  !["GUEST", "READER", "LIBRARIAN", "ADMIN", "AUTH"].every(role => process.env[`DB_${role}_PASSWORD`])) {
  module.exports = (_, res) => res.status(503).json({ ok: false, error: "Database unavailable" });
} else {
  module.exports = require("../backend/server");
}
