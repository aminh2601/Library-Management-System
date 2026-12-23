const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn, execFileSync } = require("node:child_process");
const mysql = require("mysql2/promise");

const MYSQL_BIN_DIR = process.env.MYSQL_BIN_DIR || "/usr/local/mysql/bin";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForMySQL(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const conn = await mysql.createConnection({
        host: "127.0.0.1",
        port,
        user: "root",
        password: "",
        allowPublicKeyRetrieval: true,
      });
      await conn.query("SELECT 1");
      await conn.end();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Timed out waiting for isolated MySQL on port ${port}`);
}

async function startIsolatedMySQL() {
  const port = await getFreePort();
  const baseDir = mkdtempSync(path.join(tmpdir(), "folio-mysql-"));
  const dataDir = path.join(baseDir, "data");
  const socketFile = path.join(baseDir, "mysql.sock");
  const pidFile = path.join(baseDir, "mysql.pid");
  const logFile = path.join(baseDir, "error.log");
  const mysqldBin = path.join(MYSQL_BIN_DIR, "mysqld");

  execFileSync(
    mysqldBin,
    [
      "--no-defaults",
      "--initialize-insecure",
      `--datadir=${dataDir}`,
      "--log-error-verbosity=2",
    ],
    { stdio: "pipe" },
  );

  const proc = spawn(
    mysqldBin,
    [
      "--no-defaults",
      `--datadir=${dataDir}`,
      `--port=${port}`,
      // On Windows the monitor otherwise leaves a child server running after proc.kill().
      ...(process.platform === "win32" ? ["--no-monitor"] : []),
      "--bind-address=127.0.0.1",
      `--socket=${socketFile}`,
      `--pid-file=${pidFile}`,
      `--log-error=${logFile}`,
      "--mysqlx=OFF",
      "--skip-networking=OFF",
    ],
    { stdio: "ignore" },
  );

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      if (!proc.killed && proc.exitCode === null) {
        proc.kill("SIGTERM");
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            try {
              proc.kill("SIGKILL");
            } catch {
              // ignore
            }
            resolve();
          }, 5000);
          proc.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    } finally {
      try {
        rmSync(baseDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
  };

  try {
    await waitForMySQL(port);
  } catch (err) {
    await stop();
    throw err;
  }

  return {
    port,
    host: "127.0.0.1",
    rootPassword: "",
    dataDir,
    stop,
  };
}

module.exports = { startIsolatedMySQL };
