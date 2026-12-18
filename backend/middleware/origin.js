module.exports = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  const scheme = process.env.VERCEL || process.env.COOKIE_SECURE === "true" ? "https" : req.protocol;
  if (req.get("sec-fetch-site") === "cross-site" ||
      (origin && origin !== scheme + "://" + req.get("host"))) {
    return res.status(403).json({ error: "Invalid request origin" });
  }
  next();
};
