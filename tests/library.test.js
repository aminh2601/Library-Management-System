const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../backend/server");
const { pool } = require("../backend/db");
test(
  "circulation, permissions, queue and history",
  { skip: process.env.TEST_LIBRARY !== "yes" },
  async (t) => {
    const server = app.listen(0, "127.0.0.1");
    t.after(async () => {
      server.close();
      await pool.end();
    });
    await require("node:events").once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port + "/api/";
    function client() {
      let cookie = "";
      return async (action, body, status = 200) => {
        const r = await fetch(url + action, {
          headers: { cookie, "Content-Type": "application/json" },
          method: body ? "POST" : "GET",
          body: JSON.stringify(body),
        });
        if (r.headers.has("set-cookie"))
          cookie = r.headers.get("set-cookie").split(";")[0];
        const data = await r.json();
        assert.equal(r.status, status, action + " " + data.error);
        return data;
      };
    }
    const admin = client(),
      reader = client(),
      stamp = Date.now();
    await admin("state", undefined, 401);
    await admin("login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    const user = {
      name: "Reader",
      email: stamp + "@example.test",
      password: "temporary-test-" + stamp,
      role: "member",
    };
    await admin("user", user);
    await reader("login", user);
    const member = (await reader("state")).me.id;
    await reader("delete", { id: 1 }, 403);
    const book = {
      title: "Example",
      year: 2020,
      isbn: String(stamp),
      authors: "One, Two",
      category: "Novel",
    };
    await admin("book", book);
    const state = await admin("state");
    const item = state.books.find((x) => x.isbn === book.isbn);
    await admin("book", { ...book, id: item.id, title: "Edited" });
    const copy = state.copies.find((x) => x.book_id === item.id).id;
    await reader("reserve", { book: item.id });
    await admin("user", { ...user, email: "second" + user.email });
    const other = (await admin("state")).users.find(
      (x) => x.email === "second" + user.email,
    ).id;
    const loan = { copy, member, due: "2099-01-01" };
    await admin("borrow", { ...loan, member: other }, 409);
    await admin("borrow", loan);
    await admin("borrow", loan, 409);
    const current = await reader("state");
    assert.equal(current.users.length, 0);
    assert.equal(current.reservations.length, 0);
    assert.equal(current.books.find((x) => x.id === item.id).available, 0);
    await admin("return", { id: current.loans[0].id });
    await admin("delete", { id: item.id }, 409);
    assert.equal(
      (await reader("state")).books.find((x) => x.id === item.id).available,
      1,
    );
    await admin("user", { ...user, id: member, active: false });
    await reader("state", undefined, 401);
  },
);
