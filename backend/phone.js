const { createCipheriv, createDecipheriv, randomBytes, hkdfSync } = require("node:crypto");
const { getFieldEncKey } = require("./db");

function key() {
  return hkdfSync("sha256", Buffer.from(getFieldEncKey(), "hex"), "", "folio.phone.v1", 32);
}

function encryptPhone(id, phone) {
  if (!phone) return [null, null];
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(String(id)));
  return [Buffer.concat([cipher.update(phone, "utf8"), cipher.final(), cipher.getAuthTag()]), iv];
}

function decryptPhone({ id, phone_enc: data, phone_iv: iv }) {
  if (data == null && iv == null) return null;
  if (iv?.length !== 12 || !data || data.length <= 16) throw Error("Invalid phone record");
  const cipher = createDecipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(String(id)));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(0,-16)), cipher.final()]).toString("utf8");
}

async function savePhone(conn, id, phone) {
  await conn.execute("UPDATE users SET phone_enc=?, phone_iv=? WHERE id=?", [...encryptPhone(id, phone), id]);
}

module.exports = { encryptPhone, decryptPhone, savePhone };
