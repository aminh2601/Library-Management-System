const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { startIsolatedMySQL } = require("./isolated-mysql");

async function listenWithFallback(app, preferredPort = 3000) {
  for (const port of [preferredPort, preferredPort + 1, 0]) {
    const server = app.listen(port, "127.0.0.1");
    try {
      await once(server, "listening");
      return server;
    } catch (err) {
      server.close();
      if (err.code !== "EADDRINUSE") throw err;
    }
  }
  throw new Error("Unable to bind local HTTP port");
}

async function main() {
  const inst = await startIsolatedMySQL();

  const dbPassword = randomBytes(24).toString("hex");
  const adminEmail = "admin@folio.local";
  const adminPassword = randomBytes(16).toString("base64url");

  process.env.DB_HOST = "127.0.0.1";
  process.env.DB_PORT = String(inst.port);
  process.env.DB_NAME = "library";
  process.env.DB_PASSWORD = dbPassword;
  process.env.ADMIN_EMAIL = adminEmail;
  process.env.ADMIN_PASSWORD = adminPassword;
  process.env.FIELD_ENC_KEY =
    randomBytes(32).toString("hex");

  const { setup } = require("../backend/setup");
  await setup({
    port: inst.port,
    rootPassword: inst.rootPassword,
    dbPassword,
    adminEmail,
    adminPassword,
    minimal: false,
    demoUsers: true,
  });

  if (process.argv.includes("--seed-demo")) {
    try {
      await require("./seed-demo")(inst, adminPassword);
    } catch (error) {
      await inst.stop();
      throw error;
    }
  }

  const app = require("../backend/server");
  const { closeAllPools } = require("../backend/db");
  const server = await listenWithFallback(app, Number(process.env.PORT || 3000));
  const actualPort = server.address().port;

  console.log(`Folio local server running at http://127.0.0.1:${actualPort}`);
  console.log(`Isolated MySQL running on 127.0.0.1:${inst.port} (db: library)`);
  console.log(`Demo accounts (password: ${adminPassword}):`);
  console.log(`  - Admin:     ${adminEmail}`);
  console.log("  - Librarian: librarian@folio.local");
  console.log("  - Reader:    reader@folio.local");

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close();
    await closeAllPools();
    await inst.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
