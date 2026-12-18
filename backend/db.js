const mysql = require("mysql2/promise");
const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const derive = promisify(scrypt);
const env = process.env;

function getDbName() {
  const name = env.DB_NAME || "library";
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(name)) {
    throw new Error("Invalid DB_NAME");
  }
  return name;
}

function getBaseConfig() {
  const local = ["localhost", "127.0.0.1", "::1"].includes(env.DB_HOST || "localhost");
  return {
    allowPublicKeyRetrieval: local && !env.VERCEL,
    host: env.DB_HOST || "127.0.0.1",
    ssl: env.VERCEL || env.DB_TLS === "true" || !local
      ? { rejectUnauthorized: true, verifyIdentity: true, ca: env.DB_TLS_CA?.replace(/\\n/g, "\n") }
      : undefined,
    connectTimeout: 5000,
    port: Number(env.DB_PORT || 3306),
    dateStrings: true,
    waitForConnections: true,
    connectionLimit: env.VERCEL ? 2 : 10, queueLimit: 32,
  };
}

function passwordFor(roleKey) {
  return env[`DB_${roleKey.toUpperCase()}_PASSWORD`] || env.DB_PASSWORD || "";
}

function makePool(user, password) {
  return mysql.createPool({
    ...getBaseConfig(),
    user,
    password,
    database: getDbName(),
  });
}

const pools = {
  guest: makePool("folio_guest", passwordFor("guest")),
  reader: makePool("folio_reader", passwordFor("reader")),
  librarian: makePool("folio_librarian", passwordFor("librarian")),
  admin: makePool("folio_admin", passwordFor("admin")),
  auth: makePool("folio_auth", passwordFor("auth")),
};

function poolForUser(user) {
  if (!user) return pools.guest;
  if (user.role === "admin") return pools.admin;
  if (user.role === "librarian") return pools.librarian;
  return pools.reader;
}

async function withTx(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // ignore rollback failure if connection dropped
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function setAesMode(conn) {
  await conn.query("SET SESSION block_encryption_mode = 'aes-256-cbc'");
}

function getFieldEncKey() {
  const key = env.FIELD_ENC_KEY || "";
  if (!key) return null;
  if (!/^[a-fA-F0-9]{64}$/.test(key)) {
    throw new Error("FIELD_ENC_KEY must be a 64-character hex string");
  }
  return key;
}

async function hash(password, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + (await derive(password, salt, 64)).toString("hex");
}

async function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) {
    await hash(password, "0".repeat(32));
    return false;
  }
  const [salt] = storedHash.split(":");
  const candidate = await hash(password, salt);
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function closeAllPools() {
  await Promise.allSettled(Object.values(pools).map((p) => p.end()));
}

module.exports = {
  mysql,
  get config() {
    return getBaseConfig();
  },
  getDbName,
  pools,
  pool: pools.admin,
  poolForUser,
  withTx,
  setAesMode,
  getFieldEncKey,
  hash,
  verifyPassword,
  closeAllPools,
};
