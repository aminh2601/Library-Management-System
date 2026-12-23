const { spawn } = require("node:child_process");
const path = require("node:path");
const { startIsolatedMySQL } = require("./isolated-mysql");
process.env.DB_HOST = "127.0.0.1";
process.env.DB_NAME = "library";
const { setup } = require("../backend/setup");

const ROOT = path.resolve(__dirname, "..");

async function main() {
  const inst = await startIsolatedMySQL();
  const dbPassword = "folio_test_password_2026";
  const adminEmail = "admin@folio.test";
  const adminPassword = "AdminTestPassword123!";
  const fieldEncKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  try {
    await setup({
      port: inst.port,
      rootPassword: inst.rootPassword,
      dbPassword,
      adminEmail,
      adminPassword,
      minimal: false,
      demoUsers: true,
    });

    const exitCode = await new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        process.argv.includes("--browser") ? ["--test", "tests/browser.cjs"] : ["--test", "--test-concurrency=1", "tests/deployment.test.js", "tests/discovery.test.js", "tests/library.test.js", "tests/concurrency.test.js", "tests/security.test.js", "tests/restart.test.js", "tests/reports.test.js", "tests/features-p1-and-digital.test.js"],
        {
          cwd: ROOT,
          stdio: "inherit",
          env: {
            ...process.env,
            TEST_LIBRARY: "yes",
            NODE_ENV: "test",
            VERCEL: "",
            PUBLIC_ORIGIN: "",
            COOKIE_SECURE: "false",
            FOLIO_VERCEL_DEMO: "0",
            DB_HOST: "127.0.0.1",
            DB_PORT: String(inst.port),
            DB_NAME: "library",
            DB_PASSWORD: dbPassword,
            MYSQL_ROOT_PASSWORD: inst.rootPassword,
            ADMIN_EMAIL: adminEmail,
            ADMIN_PASSWORD: adminPassword,
            FIELD_ENC_KEY: fieldEncKey,
            MAILBOX_DIR: path.join(ROOT, ".mailbox"),
          },
        },
      );
      child.on("close", (code) => resolve(code ?? 1));
    });

    if (!exitCode && !process.argv.includes("--browser")) {
      const { execFileSync } = require("node:child_process");
      const { readFileSync } = require("node:fs");
      const client = path.join(process.env.MYSQL_BIN_DIR || "/usr/local/mysql/bin", "mysql");
      const migration = readFileSync(path.join(ROOT, "database/migrate_v2_to_v3.sql"), "utf8");
      const result = execFileSync(client, ["--no-defaults", "-h127.0.0.1", "-P" + inst.port, "-uroot", "-N", "library"], {
        cwd: ROOT, encoding: "utf8",
        input: `ALTER TABLE fines ADD member_id INT;
          UPDATE fines f JOIN loans l ON l.id=f.loan_id SET f.member_id=l.member_id;
          ALTER TABLE fines MODIFY member_id INT NOT NULL, ADD INDEX idx_fines_member_status(member_id,status),
            ADD CONSTRAINT fk_fines_member FOREIGN KEY (member_id) REFERENCES users(id);
          SET @before=(SELECT COUNT(*) FROM fines);
          ${migration}
          SOURCE database/migrate_v3_to_v4.sql
          ALTER TABLE book_categories DROP INDEX uq_primary_category, DROP COLUMN primary_marker, DROP CHECK chk_primary_flag;
          SOURCE database/migrate_v4_to_v5.sql
          SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='library' AND table_name='book_categories' AND index_name='uq_primary_category' AND non_unique=0;
          SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='library' AND table_name='loans' AND index_name='idx_loans_copy';
          SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='library' AND table_type='BASE TABLE';
          SELECT @before>0 AND @before=COUNT(*) FROM fines;
          SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='library' AND table_name='fines' AND column_name='member_id';
        `,
      });
      require("node:assert/strict").deepEqual(result.trim().split(/\s+/).slice(-5), ["2","3","28","1","0"]);
      console.log("Fine and index migrations verified");
    }
    process.exitCode = exitCode;
  } finally {
    await inst.stop();
    require("node:assert/strict").ok(!require("node:fs").existsSync(inst.dataDir), "Disposable MySQL data still present");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
