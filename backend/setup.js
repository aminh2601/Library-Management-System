const { readFileSync, existsSync } = require("node:fs");
const path = require("node:path");
const { mysql, config, getDbName, hash } = require("./db");

function splitSqlStatements(sqlText) {
  const normalized = sqlText.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  let delimiter = ";";
  let current = "";
  let inSingleQuote = false;
  const statements = [];

  for (const rawLine of lines) {
    if (!inSingleQuote) {
      const trimmed = rawLine.trim();
      const delimMatch = trimmed.match(/^DELIMITER\s+(\S+)$/i);
      if (delimMatch) {
        if (current.trim()) {
          statements.push(current.trim());
          current = "";
        }
        delimiter = delimMatch[1];
        continue;
      }
      if (!current.trim() && (trimmed === "" || trimmed.startsWith("--"))) {
        continue;
      }
    }

    const lineWithNewline = rawLine + "\n";
    let i = 0;
    while (i < lineWithNewline.length) {
      const ch = lineWithNewline[i];

      if (inSingleQuote) {
        current += ch;
        if (ch === "\\") {
          if (i + 1 < lineWithNewline.length) {
            current += lineWithNewline[i + 1];
            i += 2;
            continue;
          }
        } else if (ch === "'") {
          if (lineWithNewline[i + 1] === "'") {
            current += "'";
            i += 2;
            continue;
          }
          inSingleQuote = false;
        }
        i += 1;
        continue;
      }

      if (ch === "'") {
        inSingleQuote = true;
        current += ch;
        i += 1;
        continue;
      }

      // Check for SQL line comment outside quotes
      if (ch === "-" && lineWithNewline[i + 1] === "-") {
        break;
      }

      if (lineWithNewline.startsWith(delimiter, i)) {
        const afterChar = lineWithNewline[i + delimiter.length];
        if (afterChar === undefined || /\s/.test(afterChar)) {
          const stmt = current.trim();
          if (stmt) statements.push(stmt);
          current = "";
          i += delimiter.length;
          continue;
        }
      }

      current += ch;
      i += 1;
    }
  }

  if (current.trim()) {
    statements.push(current.trim());
  }
  return statements;
}

async function runSqlFile(db, filePath, transform = (s) => s) {
  const content = transform(readFileSync(filePath, "utf8"));
  const statements = splitSqlStatements(content);
  for (const stmt of statements) {
    const cleaned = stmt.trim();
    if (!cleaned) continue;
    await db.query(cleaned);
  }
}

async function setup(options = {}) {
  const env = process.env;
  const dbName = options.dbName || getDbName();
  const dbPassword = options.dbPassword || env.DB_PASSWORD || "";
  const rootPassword = options.rootPassword ?? env.MYSQL_ROOT_PASSWORD ?? "";
  const adminEmail = options.adminEmail || env.ADMIN_EMAIL || "";
  const adminPassword = options.adminPassword || env.ADMIN_PASSWORD || "";
  const minimal = options.minimal ?? process.argv.includes("--minimal");
  const demoUsers =
    options.demoUsers ??
    (process.argv.includes("--demo-users") || env.SEED_DEMO_USERS === "yes");

  if (
    !/^[a-zA-Z0-9_-]{16,100}$/.test(dbPassword) ||
    !adminEmail ||
    !(adminPassword.length >= 12 && adminPassword.length <= 128)
  ) {
    throw new Error(
      "Set DB_PASSWORD (16–100 letters, digits, _ or -), ADMIN_EMAIL and ADMIN_PASSWORD (12–128 characters)",
    );
  }

  const hosts = (options.port ? "127.0.0.1" : env.DB_ACCOUNT_HOST || "127.0.0.1").split(",").map(h => h.trim());
  if (hosts.some(h => !/^[a-zA-Z0-9.:-]+$/.test(h))) throw Error("Use exact DB_ACCOUNT_HOST addresses");
  const db = await mysql.createConnection({
    socketPath: options.port ? undefined : env.MYSQL_SETUP_SOCKET,
    ...config,
    port: options.port || config.port,
    user: options.port ? "root" : env.MYSQL_SETUP_USER || "root",
    password: rootPassword,
    multipleStatements: true,
  });

  const rootDir = path.resolve(__dirname, "..");

  try {
    await db.query(
      `CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await db.query(`USE \`${dbName}\``);

    for (const file of ["schema", "views", "triggers", "procedures", "seed"]) {
      await runSqlFile(db, path.join(rootDir, "database", `${file}.sql`));
    }

    const catalogSeedPath = path.join(rootDir, "database", "seed_catalog.sql");
    if (!minimal && existsSync(catalogSeedPath)) {
      await runSqlFile(db, catalogSeedPath);
    }

    await db.execute(
      "INSERT INTO users (name, email, password_hash, role, preferred_lang) VALUES ('Administrator', ?, ?, 'admin', 'en')",
      [adminEmail, await hash(adminPassword)],
    );

    if (demoUsers) {
      const demoPass = options.demoPassword || adminPassword;
      await db.execute(
        "INSERT INTO users (name, email, password_hash, role, bio, preferred_lang) VALUES (?, ?, ?, 'librarian', ?, 'vi')",
        [
          "Minh Thu (Librarian)",
          "librarian@folio.local",
          await hash(demoPass),
          "Head librarian managing Folio print & digital catalog.",
        ],
      );
      await db.execute(
        "INSERT INTO users (name, email, password_hash, role, bio, preferred_lang) VALUES (?, ?, ?, 'member', ?, 'vi')",
        [
          "An Nguyen (Reader)",
          "reader@folio.local",
          await hash(demoPass),
          "Avid reader of classic literature, science, and philosophy.",
        ],
      );
    }

    await runSqlFile(db, path.join(rootDir, "database", "grants.sql"), (sql) =>
      sql.replaceAll("`library`", `\`${dbName}\``),
    );

    const roleAccounts = [
      ["folio_guest", "folio_guest_role", env.DB_GUEST_PASSWORD || dbPassword],
      ["folio_reader", "folio_reader_role", env.DB_READER_PASSWORD || dbPassword],
      [
        "folio_librarian",
        "folio_librarian_role",
        env.DB_LIBRARIAN_PASSWORD || dbPassword,
      ],
      ["folio_admin", "folio_admin_role", env.DB_ADMIN_PASSWORD || dbPassword],
      ["folio_auth", "folio_auth_role", env.DB_AUTH_PASSWORD || dbPassword],
    ];

    for (const host of hosts) {
      const tls = ["127.0.0.1", "localhost", "::1"].includes(host) ? "" : " REQUIRE SSL";
      for (const [user, role, pwd] of roleAccounts) {
        await db.query(`CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?${tls}`, [user, host, pwd]);
        await db.query("GRANT ? TO ?@?", [role, user, host]);
        await db.query("SET DEFAULT ROLE ? TO ?@?", [role, user, host]);
      }
    }
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  setup().catch((e) => {
    console.error(e.code || e.message);
    process.exitCode = 1;
  });
}

module.exports = { setup, splitSqlStatements, runSqlFile };
