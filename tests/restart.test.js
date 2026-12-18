const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");

test("session and favorite survive a new API process", { skip: process.env.TEST_LIBRARY !== "yes" }, async () => {
  let cookie;
  for (const restart of [false, true]) {
    const child = spawn(process.execPath, ["-e", `
      const server = require("./api").listen(0, "127.0.0.1", () => process.send(server.address().port));
    `], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
    try {
      const [port] = await Promise.race([
        once(child, "message"),
        once(child, "exit").then(() => { throw Error("API did not start"); }),
      ]);
      const url = `http://127.0.0.1:${port}/api`;
      assert.equal((await fetch(url + "/health")).status, 200);
      if (!restart) {
        const res = await fetch(url + "/register", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Cold start", email: "restart@example.test", password: require("node:crypto").randomBytes(16).toString("hex") }),
        });
        assert.equal(res.status, 201);
        cookie = res.headers.get("set-cookie").split(";")[0];
        assert.ok((await fetch(url + "/me/favorites/1", { method: "PUT", headers: { cookie } })).ok);
      } else {
        const res = await fetch(url + "/me/favorites", { headers: { cookie } });
        assert.equal((await res.json()).items.length, 1);
      }
    } finally {
      child.kill();
    }
  }
});
