const $ = (s) => document.querySelector(s);
const page = $("#page"),
  dialog = $("dialog"),
  editor = $("#editor");
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
let state,
  staff,
  tab = "Catalog",
  chart;
const button = (label, action, id = "") =>
  `<button type="button" data-action="${action}" data-id="${id}">${label}</button>`;
const options = (items) =>
  items
    .map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`)
    .join("");
const table = (headers, rows) =>
  `<div class="scroll"><table><thead><tr>${headers.map((h) => "<th>" + h + "</th>").join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((cell) => "<td>" + cell + "</td>").join("") + "</tr>").join("")}</tbody></table>${rows.length ? "" : '<p class="card">No records</p>'}</div>`;
const title = (id) => esc(state.books.find((b) => b.id === id)?.title);
const person = (id) =>
  staff ? esc(state.users.find((u) => u.id === id)?.name) + " #" + id : "You";
async function api(action, body) {
  const r = await fetch("/api/" + action, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 401 || action === "logout") {
    dialog.close();
    $("#login").hidden = false;
    $("#workspace").hidden = $("#logout").hidden = true;
    $("#account").textContent = "";
    page.innerHTML = "";
    editor.innerHTML = "";
    state = null;
    tab = "Catalog";
    if (action !== "login") return;
  }
  const data = await r.json().catch(() => ({ error: "Try again later" }));
  if (!r.ok) throw Error(data.error);
  return data;
}
function report(e) {
  if (!state) $("#login").hidden = false;
  if (dialog.open) $("#message").textContent = e.message;
  else {
    $("#error").textContent = e.message;
    window.scrollTo(0, 0);
  }
}
async function refresh() {
  state = await api("state");
  if (!state) return;
  staff = state.me.role !== "member";
  $("#login").hidden = true;
  $("#workspace").hidden = $("#logout").hidden = false;
  $("#account").textContent = state.me.name + " · " + state.me.role;
  render();
}
async function save(action, data) {
  await api(action, data);
  dialog.close();
  $("#error").textContent = "";
  await refresh();
}
$("#login").onsubmit = (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  e.target.reset();
  save("login", data).catch(report);
};
$("#logout").onclick = () => api("logout", {}).catch(report);
function render() {
  chart?.destroy();
  const tabs = [
    "Catalog",
    "Loans",
    "Reservations",
    ...(staff ? ["People", "Reports"] : []),
  ];
  $("#tabs").innerHTML = tabs
    .map((t) => `<button aria-pressed="${t === tab}">${t}</button>`)
    .join("");
  const { books, users, loans, reservations, copies } = state;
  page.innerHTML = '<div class="bar"><h1>' + tab + "</h1></div>";
  const bar = $(".bar");
  if (tab === "Catalog") {
    if (staff) bar.innerHTML += button("+ New book", "book");
    page.insertAdjacentHTML(
      "beforeend",
      `<div class="bar"><input type="search" id="search" aria-label="Search catalog" placeholder="Title, author or ISBN"><select aria-label="Category" id="category"><option value="">All categories</option>${options([...new Set(books.map((b) => b.category))].map((c) => [c, c]))}</select><select aria-label="Sort" id="sort"><option value="title">Title A–Z</option><option value="published">Newest</option><option value="available">Most available</option></select></div><div id="results"></div>`,
    );
    function filter() {
      const key = $("#sort").value,
        cat = $("#category").value,
        q = $("#search").value.toLowerCase();
      const rows = books.filter(
        (b) =>
          (!cat || cat === b.category) &&
          [b.title, b.authors, b.isbn].some((x) => x.toLowerCase().includes(q)),
      );
      if (key !== "title") rows.sort((a, b) => b[key] - a[key]);
      $("#results").innerHTML = table(
        ["Book", "Authors", "Category", "Available", "Actions"],
        rows.map((b) => [
          title(b.id) +
            "<br><small>" +
            esc(b.isbn) +
            " · " +
            b.published +
            "</small>",
          esc(b.authors),
          esc(b.category),
          b.available + " / " + b.total,
          button("Reserve", "reserve", b.id) +
            (staff
              ? button("Copies", "copies", b.id) +
                button("Edit", "book", b.id) +
                button("Delete", "delete", b.id)
              : ""),
        ]),
      );
    }
    $("#search").oninput =
      $("#category").onchange =
      $("#sort").onchange =
        filter;
    filter();
  }
  if (tab === "People") {
    bar.innerHTML += button("+ New account", "user");
    page.insertAdjacentHTML(
      "beforeend",
      table(
        ["Name", "Email", "Role", "Status", "Actions"],
        users.map((u) => [
          person(u.id),
          esc(u.email),
          u.role,
          u.active ? "Active" : "Inactive",
          u.role === "admin"
            ? ""
            : button("Edit", "user", u.id) + button("History", "history", u.id),
        ]),
      ),
    );
  }
  if (tab === "Loans") {
    if (staff) bar.innerHTML += button("+ Check out", "borrow");
    page.insertAdjacentHTML(
      "beforeend",
      '<select aria-label="Filter loans" id="filter"><option value="">All loans</option><option value="late">Overdue</option>' +
        options(
          users
            .filter((u) => u.role === "member")
            .map((u) => [u.id, u.name + " #" + u.id]),
        ) +
        '</select><div id="records"></div>',
    );
    function show() {
      const v = $("#filter").value;
      $("#records").innerHTML = table(
        ["Book", "Member", "Borrowed", "Due", "Returned"],
        loans
          .filter(
            (l) => !v || (v === "late" ? l.overdue : l.member_id === Number(v)),
          )
          .map((l) => [
            title(copies.find((c) => c.id === l.copy_id).book_id) +
              " #" +
              l.copy_id,
            person(l.member_id),
            l.borrowed,
            l.overdue
              ? '<span class="late">' + l.due + " overdue</span>"
              : l.due,
            l.returned || (staff ? button("Return", "return", l.id) : "Open"),
          ]),
      );
    }
    $("#filter").onchange = show;
    show();
  }
  if (tab === "Reservations")
    page.insertAdjacentHTML(
      "beforeend",
      table(
        ["Book", "Member", "Requested", "Actions"],
        [...reservations]
          .reverse()
          .map((r) => [
            title(r.book_id),
            person(r.member_id),
            r.created,
            button("Cancel", "cancel", r.id),
          ]),
      ),
    );
  if (tab === "Reports") {
    bar.innerHTML +=
      '<select aria-label="Period" id="period"><option value="10">Daily</option><option value="7">Monthly</option><option value="4">Annual</option></select>';
    page.insertAdjacentHTML(
      "beforeend",
      '<div class="grid">' +
        [
          ["Total loans", loans.length],
          ["Overdue", loans.filter((l) => l.overdue).length],
          ["Available copies", copies.filter((c) => c.available).length],
        ]
          .map(([k, n]) => '<div class="card">' + k + "<b>" + n + "</b></div>")
          .join("") +
        '</div><div class="card plot"><canvas aria-label="Loans by period"></canvas></div><h2>Most borrowed</h2>' +
        table(
          ["Book", "Loans"],
          [...books]
            .sort((a, b) => b.popularity - a.popularity)
            .slice(0, 10)
            .map((b) => [title(b.id), b.popularity]),
        ),
    );
    function plot() {
      const counts = {};
      for (const loan of loans) {
        const date = loan.borrowed.slice(0, Number($("#period").value));
        counts[date] = (counts[date] || 0) + 1;
      }
      chart?.destroy();
      const labels = Object.keys(counts).sort();
      chart = new Chart($("canvas"), {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "Loans",
              data: labels.map((x) => counts[x]),
              backgroundColor: "#146455",
            },
          ],
        },
        options: {
          maintainAspectRatio: false,
          scales: { y: { ticks: { precision: 0 } } },
        },
      });
    }
    $("#period").onchange = plot;
    plot();
  }
}
$("#tabs").onclick = (e) => {
  if (e.target.matches("button")) {
    tab = e.target.textContent;
    render();
  }
};
const input = (label, name, value = "", type = "text") =>
  `<label>${label}<input required name="${name}" type="${type}" value="${esc(value)}"></label>`;
const select = (label, name, items) =>
  `<label>${label}<select name="${name}" required><option value="">Choose…</option>${options(items)}</select></label>`;
function act(action, id) {
  const { books, copies, users, me } = state;
  const members = select(
    "Member",
    "member",
    users
      .filter((u) => u.active && u.role === "member")
      .map((u) => [u.id, u.name + " #" + u.id]),
  );
  let fields = "",
    label = "",
    extra = { id };
  switch (action) {
    case "close":
      dialog.close();
      return;
    case "history":
      tab = "Loans";
      render();
      $("#filter").value = id;
      $("#filter").onchange();
      return;
    case "copies":
      label = "Copies · " + title(id);
      fields = copies
        .filter((c) => c.book_id === id)
        .map(
          (c) =>
            "<p>#" +
            c.id +
            " " +
            (c.available ? button("Remove", "removeCopy", c.id) : "On loan") +
            "</p>",
        )
        .join("");
      action = "copy";
      extra = { book: id };
      break;
    case "book": {
      const b = books.find((x) => x.id === id) || {};
      label = id ? "Edit book" : "New book";
      fields =
        input("Title", "title", b.title) +
        input("ISBN", "isbn", b.isbn) +
        input("Publication year", "year", b.published, "number") +
        input("Authors, comma separated", "authors", b.authors) +
        input("Category", "category", b.category);
      break;
    }
    case "user": {
      const u = users.find((x) => x.id === id) || {};
      label = id ? "Edit account" : "New account";
      fields =
        input("Name", "name", u.name) +
        input("Email", "email", u.email, "email");
      if (id) {
        extra.role = u.role;
        fields +=
          '<label><input type="checkbox" name="active" ' +
          (u.active ? "checked" : "") +
          ">Active</label>";
      } else
        fields +=
          input("Password (12+ characters)", "password", "", "password") +
          select("Role", "role", [
            ["member", "Member"],
            ...(me.role === "admin" ? [["librarian", "Librarian"]] : []),
          ]);
      break;
    }
    case "borrow":
      label = "Check out";
      fields =
        members +
        select(
          "Available copy",
          "copy",
          copies
            .filter((c) => c.available)
            .map((c) => [
              c.id,
              books.find((b) => b.id === c.book_id).title + " #" + c.id,
            ]),
        ) +
        input("Due date", "due", "", "date");
      break;
    case "reserve":
      label = "Reserve · " + title(id);
      fields = staff ? members : "";
      extra = { book: id };
      break;
    default:
      if (confirm("Confirm " + action + " #" + id + "?"))
        return save(action, extra).catch(report);
      return;
  }
  editor.innerHTML =
    "<h2>" +
    label +
    "</h2>" +
    fields +
    '<p role="alert" id="message"></p><button>' +
    (action === "copy" ? "Add copy" : "Save") +
    "</button> " +
    button("Close", "close");
  editor.onsubmit = (e) => {
    e.preventDefault();
    const data = { ...extra, ...Object.fromEntries(new FormData(editor)) };
    if (action === "user" && id) data.active = !!data.active;
    save(action, data).catch(report);
  };
  dialog.showModal();
}
document.addEventListener("click", (e) => {
  const { action, id } = e.target.dataset;
  if (action) act(action, Number(id));
});
refresh().catch(report);
