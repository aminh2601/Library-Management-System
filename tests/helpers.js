const assert = require("node:assert/strict");
const { once } = require("node:events");
const mysql = require("mysql2/promise");
const app = require("../backend/server");
const { closeAllPools, config, getDbName } = require("../backend/db");

async function openRootConn(t) {
  const conn = await mysql.createConnection({
    ...config,
    user: "root",
    password: process.env.MYSQL_ROOT_PASSWORD ?? "",
    database: getDbName(),
  });
  if (t) {
    t.after(async () => {
      await conn.end();
    });
  }
  return conn;
}

async function startTestServer(t) {
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    server.close();
    await closeAllPools();
  });
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { server, baseUrl };
}

function makeClient(baseUrl) {
  let cookie = "";
  return async (method, path, body, expectedStatus = 200) => {
    const headers = { cookie };
    const init = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetch(`${baseUrl}/api${path}`, init);
    if (res.headers.has("set-cookie")) {
      const raw = res.headers.get("set-cookie");
      if (raw.includes("sid=;")) {
        cookie = "";
      } else {
        cookie = raw.split(";")[0];
      }
    }
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (expectedStatus !== null) {
      assert.equal(
        res.status,
        expectedStatus,
        `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${data.error || text}`,
      );
    }
    return { status: res.status, data, headers: res.headers };
  };
}

function uniqueStamp() {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

module.exports = { startTestServer, makeClient, uniqueStamp, openRootConn };
