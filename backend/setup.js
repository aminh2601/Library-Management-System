const { mysql, config, hash } = require("./db");
const { readFileSync } = require("node:fs");
const { DB_PASSWORD, MYSQL_ROOT_PASSWORD, ADMIN_PASSWORD, ADMIN_EMAIL } =
  process.env;
async function setup() {
  if (
    !/^[a-zA-Z0-9_-]{16,100}$/.test(DB_PASSWORD || "") ||
    !ADMIN_EMAIL ||
    !(ADMIN_PASSWORD?.length >= 12 && ADMIN_PASSWORD.length <= 128)
  )
    throw Error(
      "Set DB_PASSWORD (16–100 letters, digits, _ or -), ADMIN_EMAIL and ADMIN_PASSWORD (12–128 characters)",
    );
  const db = await mysql.createConnection({
    ...config,
    user: "root",
    password: MYSQL_ROOT_PASSWORD,
    multipleStatements: true,
  });
  try {
    await db.query("CREATE DATABASE library CHARACTER SET utf8mb4");
    await db.query("USE library");
    for (const file of ["schema", "views", "triggers", "procedures", "seed"])
      await db.query(readFileSync("database/" + file + ".sql", "utf8").trim());
    await db.execute(
      "INSERT INTO users(name,email,password_hash,role) VALUES('Administrator',?,?,'admin')",
      [ADMIN_EMAIL, await hash(ADMIN_PASSWORD)],
    );
    await db.query("CREATE ROLE 'library_runtime'");
    for (const table of [
      "books",
      "book_authors",
      "copies",
      "reservations",
      "sessions",
    ])
      await db.query(
        "GRANT SELECT,INSERT,UPDATE,DELETE ON library." +
          table +
          " TO 'library_runtime'",
      );
    for (const table of ["users", "authors", "categories"])
      await db.query(
        "GRANT SELECT,INSERT,UPDATE ON library." +
          table +
          " TO 'library_runtime'",
      );
    for (const table of ["loans", "catalog", "roles"])
      await db.query(
        "GRANT SELECT ON library." + table + " TO 'library_runtime'",
      );
    await db.query("GRANT EXECUTE ON library.* TO 'library_runtime'");
    await db.query("CREATE USER 'library_app'@'127.0.0.1' IDENTIFIED BY ?", [
      DB_PASSWORD,
    ]);
    await db.query("GRANT 'library_runtime' TO 'library_app'@'127.0.0.1'");
    await db.query(
      "SET DEFAULT ROLE 'library_runtime' TO 'library_app'@'127.0.0.1'",
    );
  } finally {
    await db.end();
  }
}
setup().catch((e) => {
  console.error(e.code || e.message);
  process.exitCode = 1;
});
