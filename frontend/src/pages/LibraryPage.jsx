import React, { useEffect, useState, useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import { Lock, Globe, Trash2, RefreshCw } from "lucide-react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";
import { BookCard } from "../components/BookCard";
import { Modal } from "../components/Modal";

export function LibraryPage() {
  const { user, refreshMe } = useAuth();
  const { t, formatDate, formatMoney } = useI18n();

  const [tab, setTab] = useState("loans");
  const [loans, setLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [fines, setFines] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [collections, setCollections] = useState([]);
  const [follows, setFollows] = useState({ users: [], authors: [] });
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [colTitle, setColTitle] = useState("");
  const [colDesc, setColDesc] = useState("");
  const [colPublic, setColPublic] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) return;
    const [l, r, f, fav, col, fl, n] = await Promise.all([
      apiFetch("/me/loans"),
      apiFetch("/me/reservations"),
      apiFetch("/me/fines"),
      apiFetch("/me/favorites"),
      apiFetch("/collections"),
      apiFetch("/me/follows"),
      apiFetch("/me/notifications"),
    ]);
    setLoans(l.items || []);
    setReservations(r.items || []);
    setFines(f.items || []);
    setFavorites(fav.items || []);
    setCollections(col.items || []);
    setFollows(fl);
    setNotifications(n.items || []);
  }, [user]);

  useEffect(() => {
    loadAll().catch((e) => setError(e.message));
  }, [loadAll]);

  if (!user) {
    return (
      <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
        <h1 style={{ margin: 0 }}>{t("library.title")}</h1>
        <p className="muted" style={{ margin: 0 }}>{t("book.signInPrompt")}</p>
        <Link to="/login?returnTo=/library">
          <button type="button" className="btn-amber">{t("nav.signIn")}</button>
        </Link>
      </div>
    );
  }

  const handleRenew = async (loanId) => {
    setError("");
    setNotice("");
    try {
      await apiFetch(`/loans/${loanId}/renew`, { method: "POST", body: {} });
      setNotice("Loan extended.");
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCancelRes = async (resId) => {
    setError("");
    try {
      await apiFetch(`/reservations/${resId}`, { method: "DELETE" });
      await Promise.all([loadAll(), refreshMe()]);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateCollection = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/collections", {
        method: "POST",
        body: { title: colTitle, description: colDesc, is_public: colPublic },
      });
      setColTitle("");
      setColDesc("");
      setColPublic(false);
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleCollectionPrivacy = async (col) => {
    await apiFetch(`/collections/${col.id}`, {
      method: "PATCH",
      body: { is_public: !col.is_public },
    });
    await loadAll();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <h1 style={{ margin: 0, fontSize: 26 }}>{t("library.title")}</h1>
      {error && <div className="alert-error" role="alert">{error}</div>}
      {notice && <div className="alert-success">{notice}</div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {["loans", "reservations", "fines", "favorites", "collections", "following", "notifications"].map((k) => (
          <button
            key={k}
            type="button"
            className={tab === k ? "btn-amber btn-sm" : "btn-sm"}
            onClick={() => setTab(k)}
          >
            {t(`library.tabs.${k}`)}
          </button>
        ))}
      </div>

      {tab === "loans" && (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Book</th>
                <th>Borrowed</th>
                <th>Due</th>
                <th>Status</th>
                <th>{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {loans.length === 0 ? (
                <tr><td colSpan={5} className="muted">{t("library.emptyLoans")}</td></tr>
              ) : (
                loans.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <Link to={`/books/${l.book_id}`} style={{ fontWeight: 700, color: "var(--amber-soft)" }}>
                        {l.book_title}
                      </Link>
                      <div className="dim" style={{ fontSize: 12 }}>{l.barcode}</div>
                    </td>
                    <td>{formatDate(l.borrowed)}</td>
                    <td>{formatDate(l.due)}</td>
                    <td>
                      {l.overdue ? (
                        <span className="badge badge-danger">{t("library.overdue")}</span>
                      ) : l.returned ? (
                        <span className="badge">{l.status} · {formatDate(l.returned)}</span>
                      ) : (
                        <span className="badge badge-success">Open</span>
                      )}
                    </td>
                    <td>
                      {!l.returned && !l.overdue && (
                        <button type="button" className="btn-sm" onClick={() => handleRenew(l.id)}>
                          <RefreshCw size={13} />
                          {t("library.renew")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "reservations" && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {reservations.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{t("library.emptyReservations")}</p>
          ) : (
            reservations.map((r) => (
              <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>
                <div>
                  <Link to={`/books/${r.book_id}`} style={{ fontWeight: 700, color: "var(--amber-soft)" }}>
                    {r.book_title}
                  </Link>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {t("library.queuePos", { pos: r.queue_position, total: r.queue_total })} · {formatDate(r.created)}
                  </div>
                </div>
                <button type="button" className="btn-danger btn-sm" onClick={() => handleCancelRes(r.id)}>
                  {t("common.cancel")}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "fines" && (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Book</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {fines.length === 0 ? (
                <tr><td colSpan={5} className="muted">{t("library.emptyFines")}</td></tr>
              ) : (
                fines.map((f) => (
                  <tr key={f.id}>
                    <td>{f.book_title}</td>
                    <td><span className="badge">{f.fine_type}</span></td>
                    <td style={{ fontWeight: 700 }}>{formatMoney(f.amount)}</td>
                    <td>
                      <span className={`badge ${f.status === "unpaid" ? "badge-danger" : "badge-success"}`}>
                        {f.status}
                      </span>
                    </td>
                    <td className="muted">{f.notes}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "favorites" && (
        favorites.length === 0 ? (
          <div className="panel muted">—</div>
        ) : (
          <div className="shelf-row">
            {favorites.map((b) => <BookCard key={b.id} book={b} />)}
          </div>
        )
      )}

      {tab === "collections" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <button type="button" className="btn-amber btn-sm" onClick={() => setModalOpen(true)}>
              + {t("library.newCollection")}
            </button>
          </div>
          {collections.length === 0 ? (
            <div className="panel muted">{t("library.emptyCollections")}</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
              {collections.map((c) => (
                <div key={c.id} className="panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <Link to={`/collections/${c.id}`} style={{ fontWeight: 800, fontSize: 16, color: "var(--amber-soft)" }}>
                      {c.title}
                    </Link>
                    <span className={`badge ${c.is_public ? "badge-success" : ""}`}>
                      {c.is_public ? <Globe size={11} /> : <Lock size={11} />}
                      {c.is_public ? t("library.publicBadge") : t("library.privateBadge")}
                    </span>
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>{c.description || "—"}</p>
                  <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                    <button type="button" className="btn-sm" onClick={() => toggleCollectionPrivacy(c)}>
                      {c.is_public ? t("library.privateBadge") : t("library.publicBadge")}
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      aria-label={t("common.delete")}
                      onClick={async () => {
                        await apiFetch(`/collections/${c.id}`, { method: "DELETE" });
                        await loadAll();
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "following" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Authors</h3>
            {follows.authors.length === 0 ? <p className="muted">—</p> : follows.authors.map((a) => (
              <div key={a.id} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
                <Link to={`/authors/${a.id}`} style={{ color: "var(--amber-soft)" }}>{a.name}</Link>
                <button type="button" className="btn-sm" onClick={async () => {
                  await apiFetch(`/me/follows/author/${a.id}`, { method: "DELETE" });
                  await loadAll();
                }}>{t("profile.unfollow")}</button>
              </div>
            ))}
          </div>
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Readers</h3>
            {follows.users.length === 0 ? <p className="muted">—</p> : follows.users.map((u) => (
              <div key={u.id} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
                <Link to={`/profiles/${u.id}`} style={{ color: "var(--amber-soft)" }}>{u.name}</Link>
                <button type="button" className="btn-sm" onClick={async () => {
                  await apiFetch(`/me/follows/user/${u.id}`, { method: "DELETE" });
                  await loadAll();
                }}>{t("profile.unfollow")}</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "notifications" && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {notifications.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>—</p>
          ) : (
            notifications.map((n) => (
              <div key={n.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{n.title}</div>
                  <div className="muted" style={{ fontSize: 13 }}>{n.message}</div>
                </div>
                {!n.is_read && (
                  <button type="button" className="btn-sm" onClick={async () => {
                    await apiFetch(`/me/notifications/${n.id}/read`, { method: "PATCH", body: {} });
                    await Promise.all([loadAll(), refreshMe()]);
                  }}>{t("library.markRead")}</button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      <Modal open={modalOpen} title={t("library.newCollection")} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreateCollection} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label>
            {t("library.collectionTitle")}
            <input required value={colTitle} onChange={(e) => setColTitle(e.target.value)} />
          </label>
          <label>
            {t("library.collectionDesc")}
            <textarea rows={2} value={colDesc} onChange={(e) => setColDesc(e.target.value)} />
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={colPublic} onChange={(e) => setColPublic(e.target.checked)} style={{ width: "auto" }} />
            <span>{t("library.publicToggle")}</span>
          </label>
          <button type="submit" className="btn-amber">{t("common.save")}</button>
        </form>
      </Modal>
    </div>
  );
}

export function CollectionDetailPage() {
  const { id } = useParams();
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/collections/${id}`);
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <div className="alert-error">{error}</div>;
  if (!data) return <div className="panel muted">{t("common.loading")}</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <section className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <h1 style={{ margin: 0 }}>{data.collection.title}</h1>
            <p className="muted" style={{ margin: "6px 0 0" }}>{data.collection.description}</p>
          </div>
          <span className={`badge ${data.collection.is_public ? "badge-success" : ""}`}>
            {data.collection.is_public ? t("library.publicBadge") : t("library.privateBadge")}
          </span>
        </div>
      </section>

      <div className="shelf-row">
        {data.books.map((book) => (
          <div key={book.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <BookCard book={book} />
            {data.collection.isOwner && (
              <button
                type="button"
                className="btn-danger btn-sm"
                onClick={async () => {
                  await apiFetch(`/collections/${id}/books/${book.id}`, { method: "DELETE" });
                  await load();
                }}
              >
                {t("common.delete")}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
