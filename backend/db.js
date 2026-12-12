const mysql = require("mysql2/promise");
const { randomBytes, scrypt } = require("node:crypto");
const derive = require("node:util").promisify(scrypt);
const env = process.env;
const config = {
  host: "127.0.0.1",
  allowPublicKeyRetrieval: true,
  port: Number(env.DB_PORT || 3306),
  dateStrings: true,
};
const pool = mysql.createPool({
  ...config,
  user: "library_app",
  password: env.DB_PASSWORD,
  database: "library",
});
async function hash(password, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + (await derive(password, salt, 64)).toString("hex");
}
module.exports = { mysql, config, pool, hash };
