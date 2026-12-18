module.exports = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  const scheme = process.env.VERCEL || process.env.COOKIE_SECURE === "true" ? "https" : req.protocol;
  const expected = process.env.PUBLIC_ORIGIN || scheme + "://" + req.get("host");
  if (req.get("sec-fetch-site") === "cross-site" ||
      (origin && origin !== expected)) {
    return res.status(403).json({ error: "Invalid request origin" });
  }
  next();
};
