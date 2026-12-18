const test = require("node:test");
const assert = require("node:assert/strict");

test("production fails closed even with preview flag", () => {
  delete process.env.DB_HOST;
  process.env.VERCEL_ENV = "production";
  process.env.FOLIO_VERCEL_DEMO = "1";
  const handler = require("../api");
  assert.equal(handler({}, { status(code) { return { json: () => code }; } }), 503);
});

test("preview rejects writes and cross-site login", async t => {
  const server = require("../backend/demo-api").listen(0, "127.0.0.1");
  t.after(() => server.close());
  await require("node:events").once(server, "listening");
  for (const path of ["register", "password/reset", "login"]) {
    const headers = path === "login" ? { origin: "https://evil.invalid" } : {};
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method: "POST", headers });
    assert.equal(response.status, 403);
  }
});
