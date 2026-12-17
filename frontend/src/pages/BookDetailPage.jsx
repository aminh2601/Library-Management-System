import React, { useEffect, useState, useCallback } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  BookOpen,
  Headphones,
  Heart,
  FolderPlus,
  BookmarkCheck,
  Star,
  Trash2,
} from "lucide-react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useAudioPlayer } from "../context/AudioPlayerContext";
import { useI18n } from "../i18n";
import { Shelf } from "../components/Shelf";
import { Modal } from "../components/Modal";

export function BookDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, isReader, refreshMe } = useAuth();
  const { loadAudiobook } = useAudioPlayer();
  const { t, formatDate } = useI18n();

  const [detail, setDetail] = useState(null);
  const [collections, setCollections] = useState([]);
  const [colModalOpen, setColModalOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewBody, setReviewBody] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch(`/books/${id}`);
      setDetail(data);
      const mine = data.reviews?.find((r) => user && r.user_id === user.id);
      if (mine) {
        setRating(mine.rating);
        setReviewBody(mine.body || "");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id, user]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const openCollectionModal = async () => {
    if (!user) return navigate(`/login?returnTo=/books/${id}`);
    const data = await apiFetch("/collections");
    setCollections(data.items || []);
    setColModalOpen(true);
  };

  const handleReserve = async () => {
    if (!user) return navigate(`/login?returnTo=/books/${id}`);
    setError("");
    setNotice("");
    try {
      await apiFetch("/reservations", { method: "POST", body: { book_id: Number(id) } });
      setNotice(t("book.reservedNotice"));
      await Promise.all([loadDetail(), refreshMe()]);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCancelReservation = async () => {
    if (!detail?.userState?.reservation) return;
    setError("");
    try {
      await apiFetch(`/reservations/${detail.userState.reservation.id}`, { method: "DELETE" });
      await Promise.all([loadDetail(), refreshMe()]);
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleFavorite = async () => {
    if (!user) return navigate(`/login?returnTo=/books/${id}`);
    const isFav = detail?.userState?.isFavorite;
    await apiFetch(`/me/favorites/${id}`, { method: isFav ? "DELETE" : "PUT" });
    await loadDetail();
  };

  const handleSaveReview = async (e) => {
    e.preventDefault();
    if (!user) return navigate(`/login?returnTo=/books/${id}`);
    setError("");
    try {
      await apiFetch(`/me/reviews/${id}`, {
        method: "PUT",
        body: { rating: Number(rating), body: reviewBody },
      });
      await loadDetail();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteReview = async () => {
    await apiFetch(`/me/reviews/${id}`, { method: "DELETE" });
    setReviewBody("");
    await loadDetail();
  };

  if (loading) return <div className="panel muted">{t("common.loading")}</div>;
  if (!detail?.book) return <div className="alert-error">{error || "Not found"}</div>;

  const { book, authors, categories, copies, editions, reviews, related, userState } = detail;
  const ebookEdition = editions.find((e) => e.format === "ebook");
  const audioEdition = editions.find((e) => e.format === "audiobook");
  const myReview = user ? reviews.find((r) => r.user_id === user.id) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      {error && <div className="alert-error" role="alert">{error}</div>}
      {notice && <div className="alert-success">{notice}</div>}

      <section
        className="hero-card"
        style={{
          background: `radial-gradient(circle at 18% 20%, ${book.cover_color || "#8C4A27"}55, #181715 74%)`,
        }}
      >
        <img
          src={book.cover_url || "/covers/book-001.svg"}
          alt={book.title}
          className="hero-cover"
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {categories.map((cat) => (
              <Link key={cat.id} to={`/search?category=${encodeURIComponent(cat.slug)}`}>
                <span className="badge badge-amber">{cat.name}</span>
              </Link>
            ))}
            {book.isbn && <span className="badge">ISBN {book.isbn}</span>}
            <span className="badge">{book.published}</span>
          </div>

          <h1 style={{ margin: 0, fontSize: "clamp(24px, 3vw, 34px)" }}>{book.title}</h1>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            {authors.map((a) => (
              <Link key={a.id} to={`/authors/${a.id}`} style={{ color: "var(--amber-soft)", fontWeight: 700 }}>
                {a.name}
              </Link>
            ))}
            {book.publisher && <span className="muted">· {book.publisher}</span>}
            {Number(book.avg_rating) > 0 && (
              <span className="badge">
                <Star size={12} fill="currentColor" />
                {Number(book.avg_rating).toFixed(1)} ({book.review_count})
              </span>
            )}
          </div>

          <p style={{ margin: 0, color: "var(--text-muted)" }}>{book.description}</p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 6 }}>
            {ebookEdition && (
              <Link to={`/reader/${ebookEdition.id}`}>
                <button type="button" className="btn-amber">
                  <BookOpen size={16} />
                  {t("book.readEbook")}
                </button>
              </Link>
            )}

            {audioEdition && (
              <button
                type="button"
                className="btn-amber"
                onClick={() => loadAudiobook({ book, editionId: audioEdition.id })}
              >
                <Headphones size={16} />
                {t("book.listenAudio")}
              </button>
            )}

            {(!user || isReader) && (
              userState?.reservation ? (
                <button type="button" className="btn-danger" onClick={handleCancelReservation}>
                  <BookmarkCheck size={16} />
                  {t("book.cancelReservation")}
                </button>
              ) : (
                <button type="button" onClick={handleReserve}>
                  <BookmarkCheck size={16} />
                  {t("book.reserve")} ({book.available}/{book.total})
                </button>
              )
            )}

            <button type="button" onClick={toggleFavorite}>
              <Heart size={16} fill={userState?.isFavorite ? "#FFAA33" : "none"} color={userState?.isFavorite ? "#FFAA33" : "currentColor"} />
              {userState?.isFavorite ? t("book.favorited") : t("book.favorite")}
            </button>

            <button type="button" onClick={openCollectionModal}>
              <FolderPlus size={16} />
              {t("book.addToCollection")}
            </button>
          </div>

          {!user && (
            <div className="muted" style={{ fontSize: 13 }}>
              <Link to={`/login?returnTo=/books/${id}`} style={{ color: "var(--amber-soft)", textDecoration: "underline" }}>
                {t("book.signInPrompt")}
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Physical copies & digital chapters */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
        <section className="panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{t("book.copiesTitle")}</h2>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("book.barcode")}</th>
                  <th>{t("book.shelf")}</th>
                  <th>{t("book.status")}</th>
                </tr>
              </thead>
              <tbody>
                {copies.map((cp) => (
                  <tr key={cp.id}>
                    <td>{cp.barcode}</td>
                    <td>{cp.shelf_location}</td>
                    <td>
                      {cp.is_available ? (
                        <span className="badge badge-success">{t("book.available")}</span>
                      ) : (
                        <span className="badge badge-danger">
                          {cp.status === "available" ? t("book.onLoan") : cp.status}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {editions.length > 0 && (
          <section className="panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{t("book.chaptersTitle")}</h2>
            {editions.map((ed) => (
              <div key={ed.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div className="badge badge-amber" style={{ alignSelf: "flex-start" }}>
                  {ed.format.toUpperCase()} {ed.narrator ? `· ${ed.narrator}` : ""}
                </div>
                {ed.chapters.map((ch) => (
                  <div
                    key={ch.id}
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "6px 0", borderBottom: "1px solid var(--border)" }}
                  >
                    <span style={{ fontSize: 14 }}>
                      {ch.chapter_number}. {ch.title}
                    </span>
                    {ed.format === "ebook" ? (
                      <Link to={`/reader/${ed.id}?chapter=${ch.id}`}>
                        <button type="button" className="btn-sm">{t("book.readEbook")}</button>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => loadAudiobook({ book, editionId: ed.id, chapterId: ch.id })}
                      >
                        <Headphones size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </section>
        )}
      </div>

      {/* Reviews */}
      <section className="panel" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{t("book.reviewsTitle")}</h2>

        {user && (
          <form onSubmit={handleSaveReview} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ width: 150 }}>
                {t("book.ratingLabel")}
                <select value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>{"★".repeat(n)} ({n})</option>
                  ))}
                </select>
              </label>
            </div>
            <textarea
              rows={2}
              value={reviewBody}
              onChange={(e) => setReviewBody(e.target.value)}
              placeholder={t("book.reviewPlaceholder")}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="btn-amber btn-sm">{t("book.submitReview")}</button>
              {myReview && (
                <button type="button" className="btn-danger btn-sm" onClick={handleDeleteReview}>
                  <Trash2 size={14} />
                  {t("book.deleteReview")}
                </button>
              )}
            </div>
          </form>
        )}

        {reviews.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{t("book.noReviews")}</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {reviews.map((rev) => (
              <div key={rev.id} style={{ padding: 12, borderRadius: 8, background: "#141311", border: "1px solid var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <Link to={`/profiles/${rev.user_id}`} style={{ fontWeight: 700, color: "var(--amber-soft)" }}>
                    {rev.reviewer_name}
                  </Link>
                  <span className="badge badge-amber">{"★".repeat(rev.rating)}</span>
                </div>
                {rev.body && <p style={{ margin: "6px 0 4px" }}>{rev.body}</p>}
                <span className="dim" style={{ fontSize: 12 }}>{formatDate(rev.updated_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Source attribution */}
      <section className="panel" style={{ fontSize: 13 }}>
        <strong style={{ color: "var(--amber-soft)" }}>{t("book.sourceTitle")}: </strong>
        <span className="muted">{book.source_attribution || "Folio Catalog"}</span>
      </section>

      <Shelf title={t("book.relatedTitle")} books={related} />

      <Modal open={colModalOpen} title={t("book.addToCollection")} onClose={() => setColModalOpen(false)}>
        {collections.length === 0 ? (
          <p className="muted">{t("library.emptyCollections")}</p>
        ) : (
          collections.map((c) => (
            <button
              key={c.id}
              type="button"
              style={{ justifyContent: "space-between" }}
              onClick={async () => {
                await apiFetch(`/collections/${c.id}/books/${id}`, { method: "PUT", body: {} });
                setColModalOpen(false);
                setNotice(`Added to "${c.title}"`);
              }}
            >
              <span>{c.title}</span>
              <span className="badge">{c.item_count}</span>
            </button>
          ))
        )}
      </Modal>
    </div>
  );
}
