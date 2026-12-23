const { writeFileSync } = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const { startIsolatedMySQL } = require("./isolated-mysql");
process.env.DB_HOST = "127.0.0.1";
const { setup } = require("../backend/setup");

const ROOT = path.resolve(__dirname, "..");

// Deterministic PRNG (Mulberry32) so 100,000-row synthetic data is 100% reproducible
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function median(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseExplainTimeMs(explainText) {
  const m = explainText.match(/actual time=([\d.]+)\.\.([\d.]+)\s+rows=(\d+)/);
  if (!m) return { ms: null, rows: null };
  return { ms: Number(m[2]), rows: Number(m[3]) };
}

async function measureExplain(conn, sql, runs = 5) {
  await conn.query(sql); // warmup
  const timings = [];
  let lastPlan = "";
  let rowsOut = 0;

  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const [rows] = await conn.query(sql);
    const wallMs = performance.now() - t0;
    const planText = rows.map((r) => Object.values(r)[0]).join("\n");
    const parsed = parseExplainTimeMs(planText);
    timings.push(parsed.ms !== null ? parsed.ms : wallMs);
    lastPlan = planText;
    if (parsed.rows !== null) rowsOut = parsed.rows;
  }

  return {
    medianMs: Number(median(timings).toFixed(3)),
    allMs: timings.map((x) => Number(x.toFixed(3))),
    rowsOut,
    planText: lastPlan,
  };
}

async function main() {
  const inst = await startIsolatedMySQL();
  const benchDb = "library_bench";

  try {
    await setup({
      port: inst.port,
      rootPassword: inst.rootPassword,
      dbName: benchDb,
      dbPassword: "folio_bench_pass_2026",
      adminEmail: "bench@folio.test",
      adminPassword: "BenchPassword123!",
      minimal: false,
      demoUsers: false,
    });

    const conn = await mysql.createConnection({
      host: "127.0.0.1",
      port: inst.port,
      user: "root",
      password: inst.rootPassword,
      database: benchDb,
      allowPublicKeyRetrieval: true,
    });

    const rand = mulberry32(20261217);

    // 1. Seed 500 members (IDs starting after admin id=1)
    const memberValues = [];
    for (let i = 1; i <= 500; i++) {
      memberValues.push([
        `Bench Member ${i}`,
        `bench_member_${i}@bench.local`,
        "bench_hash_placeholder",
        "member",
        1,
      ]);
    }
    await conn.query(
      "INSERT INTO users (name, email, password_hash, role, active) VALUES ?",
      [memberValues],
    );
    const [memberRows] = await conn.query("SELECT id FROM users WHERE role = 'member' ORDER BY id");
    const memberIds = memberRows.map((r) => r.id);
    const targetMemberId = memberIds[41]; // 42nd member

    const [copyRows] = await conn.query("SELECT id FROM copies ORDER BY id");
    const copyIds = copyRows.map((r) => r.id);

    // 2. Seed 100,000 synthetic historical loans (all returned so open_copy stays NULL) in batches of 5,000
    const TOTAL_LOANS = 100_000;
    const BATCH = 5000;
    const startEpoch = Date.UTC(2022, 0, 1);
    const dayMs = 86_400_000;

    const makeBatch = (count) => {
      const rows = [];
      for (let i = 0; i < count; i++) {
        const copyId = copyIds[Math.floor(rand() * copyIds.length)];
        const memberId = memberIds[Math.floor(rand() * memberIds.length)];
        const offsetDays = Math.floor(rand() * 1825); // 5 years: 2022..2026
        const bDate = new Date(startEpoch + offsetDays * dayMs);
        const dDate = new Date(bDate.getTime() + 14 * dayMs);
        const rDate = new Date(bDate.getTime() + (2 + Math.floor(rand() * 18)) * dayMs);
        rows.push([
          copyId,
          memberId,
          bDate.toISOString().slice(0, 10),
          dDate.toISOString().slice(0, 10),
          rDate.toISOString().slice(0, 10),
          "returned",
        ]);
      }
      return rows;
    };

    for (let done = 0; done < TOTAL_LOANS; done += BATCH) {
      await conn.query(
        "INSERT INTO loans (copy_id, member_id, borrowed, due, returned, status) VALUES ?",
        [makeBatch(BATCH)],
      );
    }
    await conn.query("ANALYZE TABLE loans, books, copies");

    const queryA = `EXPLAIN ANALYZE
SELECT l.id, l.copy_id, l.borrowed, l.due, l.returned, l.status
FROM loans l
WHERE l.member_id = ${targetMemberId}
  AND l.borrowed BETWEEN '2025-01-01' AND '2025-12-31'
ORDER BY l.borrowed DESC`;

    // 3. Measure WITH index and WITHOUT index on the EXACT SAME 100,000-row snapshot first!
    const results = async () => (await conn.query(queryA.replace("EXPLAIN ANALYZE", "")))[0]
      .sort((a,b) => a.id - b.id);
    const expected = await results();
    const withIndex = await measureExplain(conn, queryA, 5);

    await conn.query("ALTER TABLE loans DROP FOREIGN KEY fk_loans_member");
    await conn.query("ALTER TABLE loans DROP INDEX idx_loans_member_borrowed");
    await conn.query("ANALYZE TABLE loans");

    require("node:assert/strict").deepEqual(await results(), expected);
    const withoutIndex = await measureExplain(conn, queryA, 5);

    // 4. Measure bulk write overhead (5,000-row INSERT) without index vs with index
    const writeStartNoIdx = performance.now();
    await conn.query(
      "INSERT INTO loans (copy_id, member_id, borrowed, due, returned, status) VALUES ?",
      [makeBatch(5000)],
    );
    const writeWithoutIdxMs = Number((performance.now() - writeStartNoIdx).toFixed(2));

    // Restore index & FK, then measure write overhead WITH index
    await conn.query("ALTER TABLE loans ADD INDEX idx_loans_member_borrowed (member_id, borrowed)");
    await conn.query(
      "ALTER TABLE loans ADD CONSTRAINT fk_loans_member FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE RESTRICT",
    );
    await conn.query("ANALYZE TABLE loans");

    const writeStartWithIdx = performance.now();
    await conn.query(
      "INSERT INTO loans (copy_id, member_id, borrowed, due, returned, status) VALUES ?",
      [makeBatch(5000)],
    );
    const writeWithIdxMs = Number((performance.now() - writeStartWithIdx).toFixed(2));

    // 5. Negative / Non-indexed cases (Query B1: low-selectivity status on non-covering col; Query B2: leading wildcard)
    await conn.query("ALTER TABLE loans ADD INDEX idx_bench_status (status)");
    await conn.query("ANALYZE TABLE loans");
    const lowSelectivity = await measureExplain(
      conn,
      "EXPLAIN ANALYZE SELECT MAX(due) FROM loans WHERE status = 'returned'",
      5,
    );
    const leadingWildcard = await measureExplain(
      conn,
      "EXPLAIN ANALYZE SELECT id, title FROM books WHERE title LIKE '%History%'",
      5,
    );

    const [[totalRow]] = await conn.query("SELECT COUNT(*) AS cnt FROM loans");
    const speedup = withoutIndex.medianMs > 0 && withIndex.medianMs > 0
      ? (withoutIndex.medianMs / withIndex.medianMs).toFixed(1)
      : "N/A";

    const [[version]] = await conn.query("SELECT VERSION() AS v");
    let plans = "";
    const current = require("../backend/recommendations")().replace("?", String(targetMemberId));
    if (process.env.BASELINE_QUERY) {
      const baseline = require(process.env.BASELINE_QUERY)().replace("?", String(targetMemberId));
      await conn.query("ALTER TABLE loans ADD INDEX old_copy(copy_id), ALTER INDEX idx_loans_copy INVISIBLE");
      const [before] = await conn.query(baseline);
      const result = await measureExplain(conn, "EXPLAIN ANALYZE " + baseline);
      await conn.query("ALTER TABLE loans ALTER INDEX idx_loans_copy VISIBLE, DROP INDEX old_copy");
      const [after] = await conn.query(current);
      require("node:assert/strict").deepEqual(after, before);
      plans += "\n### Original recommendations (" + result.medianMs + " ms)\n\n~~~text\n" + result.planText + "\n~~~\n";
    }
    for (const [name, sql] of Object.entries({
      fulltext: "SELECT id,title FROM books WHERE MATCH(title,description) AGAINST ('History')",
      overdue: "SELECT id FROM loans WHERE returned IS NULL AND due < CURDATE()",
      dashboard: "SELECT status, COUNT(*) FROM loans GROUP BY status",
      recommendations: current,
    })) {
      const result = await measureExplain(conn, "EXPLAIN ANALYZE " + sql);
      plans += "\n### " + name + " (" + result.medianMs + " ms)\n\n~~~text\n" + result.planText + "\n~~~\n";
    }
    const md = `# Folio Query Performance Benchmark Results (MySQL ${version.v})

Generated deterministically on a separate \`${benchDb}\` database (**${Number(totalRow.cnt).toLocaleString()}** total synthetic loans across 500 members and 233 copies, Mulberry32 seed \`20261217\`).

## 1. Benchmark A: Member Loan History by Date Range

**Query:**
\`\`\`sql
SELECT l.id, l.copy_id, l.borrowed, l.due, l.returned, l.status
FROM loans l
WHERE l.member_id = ${targetMemberId}
  AND l.borrowed BETWEEN '2025-01-01' AND '2025-12-31'
ORDER BY l.borrowed DESC;
\`\`\`

| Metric | Without \`idx_loans_member_borrowed\` | With \`idx_loans_member_borrowed (member_id, borrowed)\` | Improvement |
|---|---|---|---|
| Median Execution Time (5 runs after 1 warmup) | **${withoutIndex.medianMs} ms** | **${withIndex.medianMs} ms** | **${speedup}x faster** |
| All 5 Runs (ms) | ${withoutIndex.allMs.join(", ")} | ${withIndex.allMs.join(", ")} | — |
| Rows Returned | ${withoutIndex.rowsOut} | ${withIndex.rowsOut} | Exact match |
| Bulk Write Overhead (5,000-row \`INSERT\`) | ${writeWithoutIdxMs} ms | ${writeWithIdxMs} ms | +${(writeWithIdxMs - writeWithoutIdxMs).toFixed(2)} ms index maintenance |

### \`EXPLAIN ANALYZE\` Before Optimization (No Composite Index)

\`\`\`text
${withoutIndex.planText}
\`\`\`

### \`EXPLAIN ANALYZE\` After Optimization (\`idx_loans_member_borrowed (member_id, borrowed)\`)

\`\`\`text
${withIndex.planText}
\`\`\`

## 2. Benchmark B: Cases Where an Index Does NOT Improve Performance

### B1. Low-Selectivity Predicate (\`SELECT MAX(due) FROM loans WHERE status = 'returned'\`, ~100% of rows)
This run measures a low-selectivity predicate with the status index present. The history query uses a different workload and cannot serve as its control.

- **Median Execution Time:** ${lowSelectivity.medianMs} ms

\`\`\`text
${lowSelectivity.planText}
\`\`\`

### B2. Leading Wildcard Search (\`title LIKE '%History%'\`)
A standard B-Tree index (\`idx_books_title\`) supports prefix lookups (\`'History%'\`) but cannot narrow down a leading wildcard (\`'%History%'\`), resulting in a full index/table scan. For keyword search at scale, \`FULLTEXT KEY ft_books_title_desc (title, description)\` with \`MATCH ... AGAINST\` is provided in \`schema.sql\`.

- **Median Execution Time:** ${leadingWildcard.medianMs} ms

\`\`\`text
${leadingWildcard.planText}
\`\`\`
`;

    writeFileSync(path.join(ROOT, "docs", "benchmark-results.md"), md + plans, "utf8");
    console.log(
      `Benchmark complete (${totalRow.cnt} loans). Without index: ${withoutIndex.medianMs} ms vs With index: ${withIndex.medianMs} ms (${speedup}x speedup).`,
    );
    await conn.end();
  } finally {
    await inst.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
