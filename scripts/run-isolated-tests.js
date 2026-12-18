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
        ["--test", "--test-concurrency=1", "tests/deployment.test.js", "tests/discovery.test.js", "tests/library.test.js", "tests/concurrency.test.js", "tests/security.test.js", "tests/reports.test.js", "tests/features-p1-and-digital.test.js"],
        {
          cwd: ROOT,
          stdio: "inherit",
          env: {
            ...process.env,
            TEST_LIBRARY: "yes",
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

    process.exitCode = exitCode;
  } finally {
    await inst.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
