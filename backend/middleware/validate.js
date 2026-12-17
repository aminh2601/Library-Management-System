const { createHash } = require("node:crypto");

function check(ok, message = "Invalid input", status = 400) {
  if (!ok) {
    throw Object.assign(new Error(message), { status });
  }
}

function str(value, max = 120, field = "input") {
  check(
    typeof value === "string" && value.trim().length > 0 && value.trim().length <= max,
    `Invalid ${field}`,
    400,
  );
  return value.trim();
}

function optStr(value, max = 500) {
  if (value === undefined || value === null) return "";
  check(typeof value === "string" && value.length <= max, "Invalid text length", 400);
  return value.trim();
}

function nullableStr(value, max = 255) {
  if (value === undefined || value === null) return null;
  check(typeof value === "string", "Invalid string", 400);
  const trimmed = value.trim();
  if (!trimmed) return null;
  check(trimmed.length <= max, "Text exceeds maximum length", 400);
  return trimmed;
}

function posInt(value, field = "id") {
  const num = Number(value);
  check(
    Number.isSafeInteger(num) && num > 0 && num <= 2147483647,
    `Invalid ${field}`,
    400,
  );
  return num;
}

function optPosInt(value, fallback = null) {
  if (value === undefined || value === null || value === "") return fallback;
  return posInt(value);
}

function numRange(value, min, max, field = "number") {
  const num = Number(value);
  check(Number.isFinite(num) && num >= min && num <= max, `Invalid ${field}`, 400);
  return num;
}

function emailStr(value) {
  const email = str(value, 180, "email").toLowerCase();
  check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), "Invalid email address", 400);
  return email;
}

function dateStr(value, field = "date") {
  check(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value), `Invalid ${field}`, 400);
  const parsed = new Date(`${value}T00:00:00Z`);
  check(!Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value), `Invalid ${field}`, 400);
  return value;
}

function boolVal(value, field = "flag") {
  check(typeof value === "boolean", `Invalid ${field}`, 400);
  return value;
}

function parsePagination(query, defaultLimit = 24, maxLimit = 100) {
  let page = 1;
  let limit = defaultLimit;
  if (query.page !== undefined) {
    page = posInt(query.page, "page");
  }
  if (query.limit !== undefined) {
    limit = posInt(query.limit, "limit");
    if (limit > maxLimit) limit = maxLimit;
  }
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

function pickSort(rawSort, allowedMap, defaultKey) {
  if (!rawSort) return allowedMap[defaultKey];
  check(Object.prototype.hasOwnProperty.call(allowedMap, rawSort), "Unsupported sort column", 400);
  return allowedMap[rawSort];
}

const digest = (token) => createHash("sha256").update(token).digest("hex");

const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "newPassword",
  "currentPassword",
  "token",
  "token_hash",
  "sid",
  "phone",
  "phone_enc",
  "phone_iv",
  "secret",
  "FIELD_ENC_KEY",
]);

function sanitizeAuditDetails(obj) {
  if (!obj || typeof obj !== "object") return null;
  if (Array.isArray(obj)) return obj.map(sanitizeAuditDetails);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k)) continue;
    out[k] = typeof v === "object" && v !== null ? sanitizeAuditDetails(v) : v;
  }
  return out;
}

async function writeAudit(conn, actorId, action, entityType, entityId, details = null) {
  const safe = sanitizeAuditDetails(details);
  await conn.execute(
    "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)",
    [
      actorId ?? null,
      String(action).slice(0, 64),
      String(entityType).slice(0, 64),
      entityId !== null && entityId !== undefined ? String(entityId).slice(0, 64) : null,
      safe ? JSON.stringify(safe) : null,
    ],
  );
}

module.exports = {
  check,
  str,
  optStr,
  nullableStr,
  posInt,
  optPosInt,
  numRange,
  emailStr,
  dateStr,
  boolVal,
  parsePagination,
  pickSort,
  digest,
  sanitizeAuditDetails,
  writeAudit,
};
