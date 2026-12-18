import React, { useEffect, useState, useCallback, useRef } from "react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";
import { DataTable } from "../components/DataTable";
import { ChartCanvas } from "../components/ChartCanvas";
import { Modal } from "../components/Modal";

export function StaffDashboardPage() {
  const { user, isStaff, isAdmin } = useAuth();
  const { t, formatDate, formatMoney } = useI18n();

  const [tab, setTab] = useState("reports");
  const [period, setPeriod] = useState("monthly");
  const [report, setReport] = useState(null);
  const generation = useRef(0);
  const [loanPage, setLoanPage] = useState(1);
  const [loanPages, setLoanPages] = useState(1);
  const [loans, setLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [fines, setFines] = useState([]);
  const [books, setBooks] = useState([]);
  const [copies, setCopies] = useState([]);
  const [editions, setEditions] = useState([]);
  const [catalogView, setCatalogView] = useState("books");
  const [people, setPeople] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [policyDraft, setPolicyDraft] = useState({});
  const [auditLogs, setAuditLogs] = useState([]);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Modals
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState({ member_id: "", copy_id: "", due: "" });

  const [bookModal, setBookModal] = useState(null); // null | book object
  const [bookForm, setBookForm] = useState({
    title: "",
    isbn: "",
    published: "2024",
    authors: "",
    category: "Computer Science",
    description: "",
    replacement_cost: "150000",
    initial_copies: "1",
  });

  const [userModal, setUserModal] = useState(null);
  const [userForm, setUserForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "member",
    active: true,
  });

  const loadData = useCallback(async () => {
    if (!isStaff) return;
    const request = ++generation.current;
    setError("");
    const [repRes, loanRes, resvRes, fineRes, bookRes, copyRes, edRes, pplRes] = await Promise.all([
      apiFetch(`/reports/loans?period=${period}`),
      apiFetch(`/loans?limit=200&page=${loanPage}`),
      apiFetch("/reservations"),
      apiFetch("/fines"),
      apiFetch("/books?limit=100&includeArchived=true"),
      apiFetch("/copies"),
      apiFetch("/editions"),
      apiFetch(isAdmin ? "/users" : "/members"),
    ]);
    if (request !== generation.current) return;
    setLoanPages(loanRes.pagination?.totalPages || 1);
    setReport(repRes);
    setLoans(loanRes.items || []);
    setReservations(resvRes.items || []);
    setFines(fineRes.items || []);
    setBooks(bookRes.items || []);
    setCopies(copyRes.items || []);
    setEditions(edRes.items || []);
    setPeople(pplRes.items || []);

    if (isAdmin) {
      const [polRes, audRes] = await Promise.all([
        apiFetch("/policies"),
        apiFetch("/audit-logs?limit=100"),
      ]);
      if (request !== generation.current) return;
      setPolicies(polRes.items || []);
      const draft = {};
      (polRes.items || []).forEach((p) => {
        draft[p.policy_key] = p.policy_value;
      });
      setPolicyDraft(draft);
      setAuditLogs(audRes.items || []);
    }
  }, [isStaff, isAdmin, period, loanPage]);

  useEffect(() => {
    loadData().catch((err) => setError(err.message));
  }, [loadData]);

  if (!user || !isStaff) {
    return <div className="alert-error">Staff privileges required.</div>;
  }

  const availableCopies = copies.filter((c) => Boolean(c.is_available));
  const activeMembers = people.filter((p) => p.role === "member" && p.active);

  const handleCheckout = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiFetch("/loans", {
        method: "POST",
        body: {
          member_id: Number(checkoutForm.member_id),
          copy_id: Number(checkoutForm.copy_id),
          ...(checkoutForm.due ? { due: checkoutForm.due } : {}),
        },
      });
      setCheckoutOpen(false);
      setCheckoutForm({ member_id: "", copy_id: "", due: "" });
      setNotice("Copy checked out.");
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveBook = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const payload = {
        title: bookForm.title,
        isbn: bookForm.isbn || null,
        published: Number(bookForm.published),
        authors: bookForm.authors,
        category: bookForm.category,
        description: bookForm.description,
        replacement_cost: Number(bookForm.replacement_cost),
      };
      if (bookModal?.id) {
        await apiFetch(`/books/${bookModal.id}`, { method: "PATCH", body: payload });
      } else {
        await apiFetch("/books", {
          method: "POST",
          body: { ...payload, initial_copies: Number(bookForm.initial_copies || 1) },
        });
      }
      setBookModal(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    setError("");
    try {
      if (userModal?.id) {
        const endpoint = isAdmin ? `/users/${userModal.id}` : `/members/${userModal.id}`;
        await apiFetch(endpoint, {
          method: "PATCH",
          body: {
            name: userForm.name,
            email: userForm.email,
            active: Boolean(userForm.active),
            ...(isAdmin ? { role: userForm.role } : {}),
          },
        });
      } else {
        const endpoint = isAdmin ? "/users" : "/members";
        await apiFetch(endpoint, {
          method: "POST",
          body: {
            name: userForm.name,
            email: userForm.email,
            password: userForm.password,
            role: isAdmin ? userForm.role : "member",
          },
        });
      }
      setUserModal(null);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const tabs = [
    ["reports", t("dashboard.tabs.reports")],
    ["circulation", t("dashboard.tabs.circulation")],
    ["catalog", t("dashboard.tabs.catalog")],
    ["people", t("dashboard.tabs.people")],
    ...(isAdmin
      ? [
          ["policies", t("dashboard.tabs.policies")],
          ["audit", t("dashboard.tabs.audit")],
        ]
      : []),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <h1 style={{ margin: 0, fontSize: 26 }}>{t("dashboard.title")}</h1>
      {error && <div className="alert-error" role="alert">{error}</div>}
      {notice && <div className="alert-success">{notice}</div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={tab === k ? "btn-amber btn-sm" : "btn-sm"}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* REPORTS TAB */}
      {tab === "reports" && report && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="muted" style={{ fontSize: 13 }}>{t("dashboard.period")}:</span>
              {["daily", "monthly", "annual"].map((p) => (
                <button
                  key={p}
                  type="button"
                  className={period === p ? "btn-amber btn-sm" : "btn-sm"}
                  onClick={() => setPeriod(p)}
                >
                  {t(`dashboard.${p}`)}
                </button>
              ))}
            </div>
            <span className={`badge ${report.reconciliation.matches ? "badge-success" : "badge-danger"}`}>
              {t("dashboard.reconciled")}: {report.reconciliation.period_sum} === {report.reconciliation.raw_total}
            </span>
          </div>

          <div className="kpi-grid">
            <div className="panel"><div className="muted">{t("dashboard.totalLoans")}</div><div className="kpi-value">{report.kpis.total_loans}</div></div>
            <div className="panel"><div className="muted">{t("dashboard.openLoans")}</div><div className="kpi-value">{report.kpis.open_loans}</div></div>
            <div className="panel"><div className="muted">{t("dashboard.overdueLoans")}</div><div className="kpi-value">{report.kpis.overdue_loans}</div></div>
            <div className="panel"><div className="muted">{t("dashboard.availableCopies")}</div><div className="kpi-value">{report.kpis.available_copies}/{report.kpis.total_copies}</div></div>
            <div className="panel"><div className="muted">{t("dashboard.unpaidFines")}</div><div className="kpi-value" style={{ fontSize: 22 }}>{formatMoney(report.kpis.unpaid_fines_vnd)}</div></div>
          </div>

          <div className="panel">
            <ChartCanvas
              labels={report.byPeriod.map((r) => r.period)}
              data={report.byPeriod.map((r) => r.loan_count)}
              label={t("dashboard.totalLoans")}
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
            <div className="panel">
              <h3 style={{ marginTop: 0 }}>Top Borrowed (DENSE_RANK)</h3>
              <table className="data-table">
                <thead><tr><th>#</th><th>Book</th><th>Loans</th></tr></thead>
                <tbody>
                  {report.topBooksOverall.map((b) => (
                    <tr key={b.book_id}>
                      <td><span className="badge badge-amber">{b.overall_rank}</span></td>
                      <td>{b.title}</td>
                      <td>{b.loan_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="panel">
              <h3 style={{ marginTop: 0 }}>By Period Rank</h3>
              <table className="data-table">
                <thead><tr><th>Period</th><th>Rank</th><th>Book</th><th>Loans</th></tr></thead>
                <tbody>
                  {report.topBooksByPeriod.slice(0, 12).map((b, i) => (
                    <tr key={`${b.period}-${b.book_id}-${i}`}>
                      <td>{b.period}</td>
                      <td>#{b.period_rank}</td>
                      <td>{b.title}</td>
                      <td>{b.loan_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CIRCULATION TAB */}
      {tab === "circulation" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <button type="button" className="btn-amber" onClick={() => setCheckoutOpen(true)}>
              + {t("dashboard.checkout")}
            </button>
          </div>

          {loanPages > 1 && <div>
            <button disabled={loanPage <= 1} onClick={() => setLoanPage(loanPage - 1)}>{t("common.prev")}</button>
            {" "}{loanPage} / {loanPages}{" "}
            <button disabled={loanPage >= loanPages} onClick={() => setLoanPage(loanPage + 1)}>{t("common.next")}</button>
          </div>}
          <DataTable key={loanPage}
            rows={loans}
            searchPlaceholder="Filter loans by book, member, barcode…"
            columns={[
              { key: "id", label: "ID" },
              { key: "book_title", label: "Book", render: (r) => `${r.book_title} (${r.barcode})` },
              { key: "member_name", label: "Member" },
              { key: "borrowed", label: "Borrowed", render: (r) => formatDate(r.borrowed) },
              { key: "due", label: "Due", render: (r) => formatDate(r.due) },
              {
                key: "status",
                label: "Status",
                render: (r) => (
                  <span className={`badge ${r.overdue ? "badge-danger" : r.status === "open" ? "badge-success" : ""}`}>
                    {r.overdue ? t("library.overdue") : r.status}
                  </span>
                ),
              },
              {
                key: "actions",
                label: t("common.actions"),
                render: (r) =>
                  !r.returned && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn-amber btn-sm"
                        onClick={async () => {
                          await apiFetch(`/loans/${r.id}/return`, { method: "POST", body: {} });
                          await loadData();
                        }}
                      >
                        {t("dashboard.checkin")}
                      </button>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={async () => {
                          await apiFetch(`/loans/${r.id}/lost`, { method: "POST", body: {} });
                          await loadData();
                        }}
                      >
                        {t("dashboard.reportLost")}
                      </button>
                    </div>
                  ),
              },
            ]}
          />

          <h2 style={{ margin: "8px 0 0", fontSize: 18 }}>Reservations Queue ({reservations.length})</h2>
          <DataTable
            rows={reservations}
            searchPlaceholder="Filter reservations…"
            columns={[
              { key: "book_title", label: "Book" },
              { key: "member_name", label: "Member" },
              { key: "queue_position", label: "Queue", render: (r) => `#${r.queue_position}` },
              { key: "created", label: "Requested", render: (r) => formatDate(r.created) },
              {
                key: "actions",
                label: t("common.actions"),
                render: (r) => (
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    onClick={async () => {
                      await apiFetch(`/reservations/${r.id}`, { method: "DELETE" });
                      await loadData();
                    }}
                  >
                    {t("common.cancel")}
                  </button>
                ),
              },
            ]}
          />

          <h2 style={{ margin: "8px 0 0", fontSize: 18 }}>Fines ({fines.length})</h2>
          <DataTable
            rows={fines}
            searchPlaceholder="Filter fines…"
            columns={[
              { key: "member_name", label: "Member" },
              { key: "book_title", label: "Book" },
              { key: "fine_type", label: "Type" },
              { key: "amount", label: "Amount", render: (r) => formatMoney(r.amount) },
              {
                key: "status",
                label: "Status",
                render: (r) => (
                  <span className={`badge ${r.status === "unpaid" ? "badge-danger" : "badge-success"}`}>{r.status}</span>
                ),
              },
              {
                key: "actions",
                label: t("common.actions"),
                render: (r) =>
                  r.status === "unpaid" && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn-amber btn-sm"
                        onClick={async () => {
                          await apiFetch(`/fines/${r.id}/settle`, { method: "POST", body: { status: "paid" } });
                          await loadData();
                        }}
                      >
                        {t("dashboard.settlePaid")}
                      </button>
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={async () => {
                          await apiFetch(`/fines/${r.id}/settle`, { method: "POST", body: { status: "waived" } });
                          await loadData();
                        }}
                      >
                        {t("dashboard.settleWaived")}
                      </button>
                    </div>
                  ),
              },
            ]}
          />
        </div>
      )}

      {/* CATALOG TAB */}
      {tab === "catalog" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {[
                ["books", `Books (${books.length})`],
                ["copies", `Copies (${copies.length})`],
                ["editions", `Digital Editions (${editions.length})`],
              ].map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={catalogView === k ? "btn-amber btn-sm" : "btn-sm"}
                  onClick={() => setCatalogView(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn-amber"
              onClick={() => {
                setBookForm({
                  title: "",
                  isbn: "",
                  published: "2024",
                  authors: "",
                  category: "Computer Science",
                  description: "",
                  replacement_cost: "150000",
                  initial_copies: "1",
                });
                setBookModal({});
              }}
            >
              {t("dashboard.addBook")}
            </button>
          </div>

          {catalogView === "books" && (
            <DataTable
              rows={books}
              searchPlaceholder="Filter catalog by title, author, ISBN…"
              columns={[
                { key: "id", label: "ID" },
                { key: "title", label: "Title" },
                { key: "authors", label: "Authors" },
                { key: "category", label: "Category" },
                { key: "available", label: "Copies", render: (r) => `${r.available}/${r.total}` },
                {
                  key: "actions",
                  label: t("common.actions"),
                  render: (r) => (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => {
                          setBookForm({
                            title: r.title,
                            isbn: r.isbn || "",
                            published: String(r.published),
                            authors: r.authors,
                            category: r.category,
                            description: r.description || "",
                            replacement_cost: String(r.replacement_cost || 150000),
                            initial_copies: "1",
                          });
                          setBookModal(r);
                        }}
                      >
                        {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={async () => {
                          await apiFetch("/copies", { method: "POST", body: { book_id: r.id } });
                          setNotice(`Added copy for ${r.title}`);
                          await loadData();
                        }}
                      >
                        {t("dashboard.addCopy")}
                      </button>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={async () => {
                          try {
                            await apiFetch(`/books/${r.id}`, { method: "DELETE" });
                            await loadData();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          )}

          {catalogView === "copies" && (
            <DataTable
              rows={copies}
              searchPlaceholder="Filter copies by book, barcode, shelf…"
              columns={[
                { key: "id", label: "ID" },
                { key: "book_title", label: "Book" },
                { key: "barcode", label: "Barcode" },
                { key: "shelf_location", label: "Shelf" },
                {
                  key: "status",
                  label: "Status",
                  render: (r) => (
                    <span className={`badge ${r.is_available ? "badge-success" : "badge-danger"}`}>
                      {r.is_available ? "available" : r.status === "available" ? "on loan" : r.status}
                    </span>
                  ),
                },
                {
                  key: "actions",
                  label: t("common.actions"),
                  render: (r) => (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        disabled={!r.is_available}
                        onClick={async () => {
                          try {
                            await apiFetch(`/copies/${r.id}`, { method: "DELETE" });
                            await loadData();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          )}

          {catalogView === "editions" && (
            <DataTable
              rows={editions}
              searchPlaceholder="Filter digital editions…"
              columns={[
                { key: "id", label: "ID" },
                { key: "book_title", label: "Book" },
                { key: "format", label: "Format", render: (r) => <span className="badge badge-amber">{r.format}</span> },
                { key: "chapter_count", label: "Chapters" },
                { key: "narrator", label: "Narrator", render: (r) => r.narrator || "—" },
                { key: "license_info", label: "License" },
              ]}
            />
          )}
        </div>
      )}

      {/* PEOPLE TAB */}
      {tab === "people" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <button
              type="button"
              className="btn-amber"
              onClick={() => {
                setUserForm({ name: "", email: "", password: "", role: "member", active: true });
                setUserModal({});
              }}
            >
              {t("dashboard.addUser")}
            </button>
          </div>

          <DataTable
            rows={people}
            searchPlaceholder="Filter users…"
            columns={[
              { key: "id", label: "ID" },
              { key: "name", label: "Name" },
              { key: "email", label: "Email" },
              { key: "role", label: "Role", render: (r) => <span className="badge badge-amber">{r.role}</span> },
              {
                key: "active",
                label: "Status",
                render: (r) => (
                  <span className={`badge ${r.active ? "badge-success" : "badge-danger"}`}>
                    {r.active ? "Active" : "Inactive"}
                  </span>
                ),
              },
              {
                key: "actions",
                label: t("common.actions"),
                render: (r) =>
                  (isAdmin || r.role === "member") && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => {
                        setUserForm({
                          name: r.name,
                          email: r.email,
                          password: "",
                          role: r.role,
                          active: Boolean(r.active),
                        });
                        setUserModal(r);
                      }}
                    >
                      {t("common.edit")}
                    </button>
                  ),
              },
            ]}
          />
        </div>
      )}

      {/* POLICIES TAB (Admin) */}
      {tab === "policies" && isAdmin && (
        <form
          className="panel"
          style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 520 }}
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            setNotice("");
            try {
              const payload = {};
              for (const [k, v] of Object.entries(policyDraft)) payload[k] = Number(v);
              await apiFetch("/policies", { method: "PATCH", body: payload });
              setNotice("Policies updated.");
              await loadData();
            } catch (err) {
              setError(err.message);
            }
          }}
        >
          {policies.map((p) => (
            <label key={p.policy_key}>
              {p.policy_key} — <span className="dim">{p.description}</span>
              <input
                type="number"
                value={policyDraft[p.policy_key] ?? p.policy_value}
                onChange={(e) => setPolicyDraft({ ...policyDraft, [p.policy_key]: e.target.value })}
              />
            </label>
          ))}
          <button type="submit" className="btn-amber">{t("dashboard.savePolicies")}</button>
        </form>
      )}

      {/* AUDIT LOGS TAB (Admin) */}
      {tab === "audit" && isAdmin && (
        <DataTable
          rows={auditLogs}
          searchPlaceholder="Filter audit logs…"
          columns={[
            { key: "id", label: "ID" },
            { key: "created_at", label: "Time" },
            { key: "actor_name", label: "Actor", render: (r) => r.actor_name || "System" },
            { key: "action", label: "Action", render: (r) => <span className="badge badge-amber">{r.action}</span> },
            { key: "entity_type", label: "Entity", render: (r) => `${r.entity_type} #${r.entity_id || ""}` },
            { key: "details", label: "Details", render: (r) => <code style={{ fontSize: 12 }}>{JSON.stringify(r.details)}</code> },
          ]}
        />
      )}

      {/* Modals */}
      <Modal open={checkoutOpen} title={t("dashboard.checkout")} onClose={() => setCheckoutOpen(false)}>
        <form onSubmit={handleCheckout} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label>
            Member
            <select required value={checkoutForm.member_id} onChange={(e) => setCheckoutForm({ ...checkoutForm, member_id: e.target.value })}>
              <option value="">Choose member…</option>
              {activeMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.name} (#{m.id})</option>
              ))}
            </select>
          </label>
          <label>
            Available Copy
            <select required value={checkoutForm.copy_id} onChange={(e) => setCheckoutForm({ ...checkoutForm, copy_id: e.target.value })}>
              <option value="">Choose copy…</option>
              {availableCopies.map((c) => (
                <option key={c.id} value={c.id}>{c.book_title} · {c.barcode}</option>
              ))}
            </select>
          </label>
          <label>
            Due date (leave blank for default 14 days)
            <input type="date" value={checkoutForm.due} onChange={(e) => setCheckoutForm({ ...checkoutForm, due: e.target.value })} />
          </label>
          <button type="submit" className="btn-amber">{t("common.save")}</button>
        </form>
      </Modal>

      <Modal open={Boolean(bookModal)} title={bookModal?.id ? t("common.edit") : t("dashboard.addBook")} onClose={() => setBookModal(null)}>
        <form onSubmit={handleSaveBook} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label>Title<input required value={bookForm.title} onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })} /></label>
          <label>ISBN (optional)<input value={bookForm.isbn} onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })} /></label>
          <label>Published Year<input type="number" required value={bookForm.published} onChange={(e) => setBookForm({ ...bookForm, published: e.target.value })} /></label>
          <label>Authors (comma separated)<input required value={bookForm.authors} onChange={(e) => setBookForm({ ...bookForm, authors: e.target.value })} /></label>
          <label>Category<input required value={bookForm.category} onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })} /></label>
          <label>Replacement Cost (VND)<input type="number" required value={bookForm.replacement_cost} onChange={(e) => setBookForm({ ...bookForm, replacement_cost: e.target.value })} /></label>
          {!bookModal?.id && (
            <label>Initial Copies<input type="number" min={0} max={20} value={bookForm.initial_copies} onChange={(e) => setBookForm({ ...bookForm, initial_copies: e.target.value })} /></label>
          )}
          <label>Description<textarea rows={2} value={bookForm.description} onChange={(e) => setBookForm({ ...bookForm, description: e.target.value })} /></label>
          <button type="submit" className="btn-amber">{t("common.save")}</button>
        </form>
      </Modal>

      <Modal open={Boolean(userModal)} title={userModal?.id ? t("common.edit") : t("dashboard.addUser")} onClose={() => setUserModal(null)}>
        <form onSubmit={handleSaveUser} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label>Name<input required value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} /></label>
          <label>Email<input type="email" required value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} /></label>
          {!userModal?.id && (
            <label>Password (min 12 chars)<input type="password" required minLength={12} value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} /></label>
          )}
          {isAdmin && (
            <label>
              Role
              <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
                <option value="member">Reader (member)</option>
                <option value="librarian">Librarian</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          )}
          {userModal?.id && (
            <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input type="checkbox" checked={userForm.active} onChange={(e) => setUserForm({ ...userForm, active: e.target.checked })} style={{ width: "auto" }} />
              <span>Active account</span>
            </label>
          )}
          <button type="submit" className="btn-amber">{t("common.save")}</button>
        </form>
      </Modal>
    </div>
  );
}
