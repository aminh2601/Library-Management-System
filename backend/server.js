const express = require("express");
const helmet = require("helmet");
const path = require("node:path");
const { existsSync } = require("node:fs");
const { attachSession } = require("./middleware/auth");
const { check } = require("./middleware/validate");

const authRoutes = require("./routes/auth");
const catalogRoutes = require("./routes/catalog");
const digitalRoutes = require("./routes/digital");
const circulationRoutes = require("./routes/circulation");
const communityRoutes = require("./routes/community");
const adminRoutes = require("./routes/admin");

const app = express();
if (process.env.PUBLIC_ORIGIN && !process.env.VERCEL) app.set("trust proxy", "loopback");
const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT, "frontend", "dist");
const PUBLIC_DIR = path.join(ROOT, "frontend", "public");
const MEDIA_DIR = path.join(__dirname, "media");

app.use(
  helmet({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:"],
        mediaSrc: ["'self'"],
        connectSrc: ["'self'"],
        "upgrade-insecure-requests": null,
      },
    },
  }),
);

// Serve media (audiobook .m4a files with automatic HTTP Range support) and static covers
app.use("/media", express.static(MEDIA_DIR));
if (existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR));
}
if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
}

app.use("/api", require("./middleware/origin"));
app.use(express.json({ limit: "256kb" }));

app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (["POST", "PUT", "PATCH"].includes(req.method) && req.headers["content-length"] !== "0") {
    if (req.body !== undefined) {
      check(
        req.is("application/json") && req.body && typeof req.body === "object",
        "JSON body required",
        400,
      );
    }
  }
  next();
});

app.use("/api", attachSession);

app.get("/api/health", async (req, res) => {
  try {
    await Promise.all(Object.values(require("./db").pools).map(pool => pool.query("SELECT 1")));
  } catch {
    return res.status(503).json({ ok: false, error: "Database unavailable" });
  }
  res.json({ ok: true, service: "folio-api" });
});

app.use("/api", authRoutes);
app.use("/api", catalogRoutes);
app.use("/api", digitalRoutes);
app.use("/api", circulationRoutes);
app.use("/api", communityRoutes);
app.use("/api", adminRoutes);

app.use("/api", (req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});

// Express 5 SPA fallback (never use "*" string pattern)
app.get(/^(?!\/api(?:\/|$)|\/media(?:\/|$)).*/, (req, res) => {
  const indexDist = path.join(DIST_DIR, "index.html");
  if (existsSync(indexDist)) {
    return res.sendFile(indexDist);
  }
  res.status(200).send(
    "<!doctype html><html><body><h1>Folio API running</h1><p>Build frontend via <code>npm run build</code>.</p></body></html>",
  );
});

app.use((err, req, res, next) => {
  if (err.fatal || /^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|PROTOCOL_|ER_ACCESS_DENIED|ER_CON_COUNT|HANDSHAKE_|ER_BAD_DB)/.test(err.code)) {
    return res.status(503).json({ error: "Database unavailable" });
  }
  if (err.sqlState === "45000") {
    return res.status(409).json({ error: err.sqlMessage });
  }
  if (err.code === "ER_TABLEACCESS_DENIED_ERROR" || err.code === "ER_COLUMNACCESS_DENIED_ERROR" || err.code === "ER_PROCACCESS_DENIED_ERROR") {
    return res.status(403).json({ error: "Database permission denied" });
  }
  if (err.errno) {
    return res.status(409).json({
      error: "Check for duplicates, invalid dates, existing history, or unavailable copies.",
    });
  }
  res.status(err.status || 500).json({
    error: err.status && !err.type ? err.message : "Request failed",
  });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, "127.0.0.1", () => {
    console.log(`Folio listening on http://127.0.0.1:${port}`);
  });
}

module.exports = app;
