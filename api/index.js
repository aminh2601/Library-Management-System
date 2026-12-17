if (process.env.DB_HOST && process.env.FOLIO_VERCEL_DEMO !== "1") {
  const { app } = require("../backend/server");
  module.exports = app;
} else {
  module.exports = require("../backend/demo-api");
}
