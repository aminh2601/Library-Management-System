const test = require("node:test");
const assert = require("node:assert/strict");
const mysql = require("mysql2/promise");
const { pools, getDbName, config } = require("../backend/db");
const { clearOutbox, getOutbox } = require("../backend/services/mailer");
const { startTestServer, makeClient, uniqueStamp } = require("./helpers");

test(
  "security: least-privilege MySQL grants, RBAC, AES-256 phone encryption, and password recovery",
  { skip: process.env.TEST_LIBRARY !== "yes" },
  async (t) => {
    const { baseUrl } = await startTestServer(t);
    const stamp = uniqueStamp();
    const { increment } = require("../backend/middleware/auth-limit");
    // Repeat only if the eight requests straddled the database minute boundary.
    for (let round=0;round<2;round++) {
      const [[{ minute }]] = await pools.auth.query("SELECT UNIX_TIMESTAMP() DIV 60 AS minute");
      const counts = await Promise.all(Array.from({length: 8}, () => increment("qa:" + stamp + round)));
      const [[end]] = await pools.auth.query("SELECT UNIX_TIMESTAMP() DIV 60 AS minute");
      if (!round && end.minute !== minute) continue;
      assert.deepEqual(counts.sort(), [1,2,3,4,5,6,7,8]);
      break;
    }
    const dbName = getDbName();

    // 1. Inspect SHOW GRANTS for all 5 MySQL accounts if root creds are available, plus verify direct privilege denials
    const connOpts = {
      ...config,
      database: dbName,
    };

    const guestConn = await mysql.createConnection({
      ...connOpts,
      user: "folio_guest",
      password: process.env.DB_GUEST_PASSWORD || process.env.DB_PASSWORD,
    });
    const readerConn = await mysql.createConnection({
      ...connOpts,
      user: "folio_reader",
      password: process.env.DB_READER_PASSWORD || process.env.DB_PASSWORD,
    });
    const libConn = await mysql.createConnection({
      ...connOpts,
      user: "folio_librarian",
      password: process.env.DB_LIBRARIAN_PASSWORD || process.env.DB_PASSWORD,
    });
    const adminDbConn = await mysql.createConnection({
      ...connOpts,
      user: "folio_admin",
      password: process.env.DB_ADMIN_PASSWORD || process.env.DB_PASSWORD,
    });

    t.after(async () => {
      await Promise.allSettled([
        guestConn.end(),
        readerConn.end(),
        libConn.end(),
        adminDbConn.end(),
      ]);
    });

    // Verify SHOW GRANTS on self for each account: zero DDL privileges on any web role
    for (const [label, c] of [
      ["folio_guest", guestConn],
      ["folio_reader", readerConn],
      ["folio_librarian", libConn],
      ["folio_admin", adminDbConn],
    ]) {
      const [rows] = await c.query("SHOW GRANTS FOR CURRENT_USER()");
      const text = rows.map((r) => Object.values(r)[0]).join("\n");
      assert.ok(!/\bALL PRIVILEGES\b/i.test(text), `${label} must not have ALL PRIVILEGES`);
      assert.ok(!/\bCREATE\b/i.test(text), `${label} must not have CREATE DDL`);
      assert.ok(!/\bDROP\b/i.test(text), `${label} must not have DROP DDL`);
      assert.ok(!/\bALTER\b/i.test(text), `${label} must not have ALTER DDL`);
    }

    // Verify direct DB privilege denials
    await assert.rejects(guestConn.query("SELECT * FROM users"), /denied/i);
    await assert.rejects(guestConn.query("SELECT * FROM loans"), /denied/i);
    await assert.rejects(
      guestConn.query("INSERT INTO books (title, published) VALUES ('X', 2020)"),
      /denied/i,
    );

    await assert.rejects(
      readerConn.query("INSERT INTO books (title, published) VALUES ('X', 2020)"),
      /denied/i,
    );
    await assert.rejects(readerConn.query("CALL checkout(1, 1, '2099-01-01')"), /denied/i);
    await assert.rejects(
      readerConn.query("UPDATE library_policies SET policy_value = '99'"),
      /denied/i,
    );
    await assert.rejects(readerConn.query("SELECT password_hash FROM users LIMIT 1"), /denied/i);

    await assert.rejects(libConn.query("SELECT * FROM audit_logs LIMIT 1"), /denied/i);
    await assert.rejects(
      libConn.query("UPDATE library_policies SET policy_value = '99'"),
      /denied/i,
    );

    // 2. API RBAC & self-registration role escalation prevention
    const guest = makeClient(baseUrl);
    const readerA = makeClient(baseUrl);
    const readerB = makeClient(baseUrl);
    const librarian = makeClient(baseUrl);
    const admin = makeClient(baseUrl);

    await guest("POST", "/reservations", { book_id: 1 }, 401);
    await guest(
      "POST",
      "/register",
      {
        name: "Hacker",
        email: `hack-${stamp}@example.test`,
        password: "Password123456",
        role: "admin",
      },
      403,
    );

    const regRes = await readerA(
      "POST",
      "/register",
      {
        name: "Alice Reader",
        email: `alice-${stamp}@example.test`,
        password: "Password123456",
        phone: "+84912345678",
        preferred_lang: "vi",
      },
      201,
    );
    const aliceId = regRes.data.user.id;

    // Verify AES-256-GCM phone encryption in DB and decryption via /me + /users/:id
    const [[rawUserRow]] = await pools.auth.execute(
      "SELECT phone_enc, phone_iv FROM users WHERE id = ?",
      [aliceId],
    );
    assert.ok(Buffer.isBuffer(rawUserRow.phone_enc));
    assert.ok(!rawUserRow.phone_enc.toString("utf8").includes("912345678"));

    const { decryptPhone } = require("../backend/phone");
    const record = { ...rawUserRow, id: aliceId };
    assert.equal(record.phone_iv.length, 12);
    assert.throws(() => decryptPhone({ ...record, id: aliceId+1 }));
    for (const field of ["phone_iv", "phone_enc"]) {
      const bytes = Buffer.from(record[field]);
      bytes[0] ^= 1;
      assert.throws(() => decryptPhone({ ...record, [field]: bytes }));
    }
    const migrate = require("../scripts/migrate-phones");
    const { withTx } = require("../backend/db");
    await withTx(pools.auth, async db => {
      await db.query("SET SESSION block_encryption_mode = 'aes-256-cbc'");
      const iv = require("node:crypto").randomBytes(16);
      await db.execute("UPDATE users SET phone_iv=?,phone_enc=AES_ENCRYPT(?,UNHEX(?),?) WHERE id=?",
        [iv,"+84912345678",process.env.FIELD_ENC_KEY,iv,aliceId]);
      assert.equal(await migrate(db,false),1);
      assert.equal(await migrate(db,true),1);
      assert.equal(await migrate(db,true),0);
    });

    const meAlice = await readerA("GET", "/me");
    assert.equal(meAlice.data.user.phone, "+84912345678");

    // Public profile MUST NOT leak email, phone, loans, or fines
    const pubProfile = await guest("GET", `/profiles/${aliceId}`);
    assert.equal(pubProfile.data.profile.email, undefined);
    assert.equal(pubProfile.data.profile.phone, undefined);
    assert.equal(pubProfile.data.loans, undefined);
    assert.equal(pubProfile.data.fines, undefined);

    // Reader cannot elevate own role on PATCH /me/profile
    await readerA("PATCH", "/me/profile", { role: "admin" }, 403);

    // Reader B cannot cancel Reader A's reservation
    const resvA = await readerA("POST", "/reservations", { book_id: 1 }, 201);
    await readerB(
      "POST",
      "/register",
      {
        name: "Bob Reader",
        email: `bob-${stamp}@example.test`,
        password: "Password123456",
      },
      201,
    );
    await readerB("DELETE", `/reservations/${resvA.data.reservation.id}`, undefined, 403);
    await readerB("GET", "/me/loans", undefined, 200);

    // Admin creates a Librarian and tests Librarian boundaries
    await admin("POST", "/login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    const adminAlice = await admin("GET", `/users/${aliceId}`);
    assert.equal(adminAlice.data.user.phone, "+84912345678");

    await admin(
      "POST",
      "/users",
      {
        name: "Lib Staff",
        email: `lib-${stamp}@example.test`,
        password: "Password123456",
        role: "librarian",
      },
      201,
    );
    await librarian("POST", "/login", {
      email: `lib-${stamp}@example.test`,
      password: "Password123456",
    });

    await librarian("GET", "/members", undefined, 200);
    await librarian("PATCH", "/policies", { loan_days: 20 }, 403);
    await librarian("GET", "/audit-logs", undefined, 403);
    await librarian("POST", "/users", { name: "X", email: "x@x.test", password: "Password123456", role: "admin" }, 403);

    // 3. Password recovery flow: identical response, mailbox delivery, expired token, session revocation, no reuse
    clearOutbox();
    for (let n=0; n<4; n++) {
      await guest("POST", "/password/forgot", {email:`limit-${stamp}@example.test`}, n===3 ? 429 : 200);
    }
    const msgKnown = await guest("POST", "/password/forgot", { email: `alice-${stamp}@example.test` });
    const msgUnknown = await guest("POST", "/password/forgot", { email: `nobody-${stamp}@example.test` });
    assert.equal(msgKnown.data.message, msgUnknown.data.message);

    const outbox = getOutbox();
    assert.equal(outbox.length, 1);
    const resetToken = outbox[0].resetToken;
    assert.ok(resetToken && resetToken.length === 64);

    // Expired token check
    await pools.auth.execute(
      "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (SHA2('expired-tok', 256), ?, NOW() - INTERVAL 1 HOUR)",
      [aliceId],
    );
    await guest(
      "POST",
      "/password/reset",
      { token: "expired-tok", password: "NewPassword123456" },
      400,
    );

    // Valid token reset revokes Alice's existing session
    await guest("POST", "/password/reset", {
      token: resetToken,
      password: "NewPassword123456",
    });
    await readerA("GET", "/me", undefined, 401);

    // Reusing the same token is rejected
    await guest(
      "POST",
      "/password/reset",
      { token: resetToken, password: "AnotherPassword123" },
      400,
    );

    // Signing in with new password succeeds
    await readerA("POST", "/login", {
      email: `alice-${stamp}@example.test`,
      password: "NewPassword123456",
    });
    await readerA("GET", "/me", undefined, 200);

    // 4. Expired session returns 401
    await pools.auth.execute("UPDATE sessions SET expires = NOW() - INTERVAL 1 MINUTE WHERE user_id = ?", [
      aliceId,
    ]);
    await readerA("GET", "/me", undefined, 401);
  },
);
