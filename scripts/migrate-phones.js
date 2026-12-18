const { createDecipheriv } = require("node:crypto");
const { pools, getFieldEncKey, withTx, closeAllPools } = require("../backend/db");
const { decryptPhone, savePhone } = require("../backend/phone");

async function migrate(conn, apply) {
  const [rows] = await conn.query(
    "SELECT id, phone_enc, phone_iv FROM users WHERE phone_enc IS NOT NULL OR phone_iv IS NOT NULL FOR UPDATE",
  );
  let count = 0;
  for (const row of rows) {
    if (row.phone_iv?.length !== 16) {
      decryptPhone(row);
      continue;
    }
    const cipher = createDecipheriv("aes-256-cbc", Buffer.from(getFieldEncKey(), "hex"), row.phone_iv);
    const value = new TextDecoder("utf-8", { fatal:true }).decode(
      Buffer.concat([cipher.update(row.phone_enc), cipher.final()]),
    );
    if (!value.trim() || value.length > 32 || /[\x00-\x1f]/.test(value)) throw Error("Invalid phone");
    count++;
    if (apply) {
      await savePhone(conn, row.id, value);
      const [[updated]] = await conn.execute("SELECT id, phone_enc, phone_iv FROM users WHERE id=?", [row.id]);
      if (decryptPhone(updated) !== value) throw Error("Verification failed");
    }
  }
  return count;
}

if (require.main === module) {
  const apply = process.argv.includes("--apply");
  withTx(pools.auth, conn => migrate(conn, apply))
    .then(count => console.log(apply ? "Migrated" : "Would migrate", count))
    .catch(() => {
      console.error("Migration failed. Check database access, original key and phone records.");
      process.exitCode = 1;
    }).finally(closeAllPools);
}
module.exports = migrate;
