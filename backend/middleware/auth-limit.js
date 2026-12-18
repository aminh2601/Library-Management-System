const { ipKeyGenerator } = require("express-rate-limit");
const { pools } = require("../db");

// LAST_INSERT_ID(expr) returns this statement's counter even across concurrent workers.
async function increment(key) {
  const [result] = await pools.auth.execute(
    `INSERT INTO auth_limits(bucket,window_start,hits)
     VALUES (UNHEX(SHA2(?,256)), UNIX_TIMESTAMP() DIV 60, LAST_INSERT_ID(1))
     ON DUPLICATE KEY UPDATE
       hits=LAST_INSERT_ID(IF(window_start=UNIX_TIMESTAMP() DIV 60,hits+1,1)),
       window_start=UNIX_TIMESTAMP() DIV 60`, [key]);
  return result.insertId;
}

async function authLimiter(req,res,next) {
  const address = process.env.VERCEL ? req.get("x-forwarded-for")?.split(",")[0].trim() : req.ip;
  const count = await increment("ip:" + ipKeyGenerator(address || req.ip));
  const testing = process.env.TEST_LIBRARY === "yes" && !process.env.VERCEL;
  if (count === 1) await pools.auth.query("DELETE FROM auth_limits WHERE window_start < UNIX_TIMESTAMP() DIV 60 - 2 LIMIT 100");
  const blocked = count > (testing ? 500 : 20) ||
    (req.path === "/password/forgot" && typeof req.body?.email === "string" &&
      await increment("forgot:" + req.body.email.trim().toLowerCase()) > 3);
  if (blocked) return res.set("Retry-After","60").status(429).json({ error:"Too many attempts" });
  next();
}

module.exports = { authLimiter, increment };
