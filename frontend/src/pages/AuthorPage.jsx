import React, { useEffect, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { UserPlus, UserCheck } from "lucide-react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";
import { BookCard } from "../components/BookCard";

export function AuthorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadAuthor = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/authors/${id}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAuthor();
  }, [loadAuthor]);

  const toggleFollow = async () => {
    if (!user) return navigate(`/login?returnTo=/authors/${id}`);
    const method = data.author.isFollowing ? "DELETE" : "PUT";
    await apiFetch(`/me/follows/author/${id}`, { method });
    await loadAuthor();
  };

  if (loading) return <div className="panel muted">{t("common.loading")}</div>;
  if (!data?.author) return <div className="alert-error">Author not found</div>;

  const { author, books } = data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <section className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28 }}>{author.name}</h1>
          <p className="muted" style={{ margin: "6px 0 0" }}>{author.bio}</p>
          <div className="dim" style={{ fontSize: 13, marginTop: 6 }}>
            {author.follower_count} {t("profile.followers")} · {books.length} titles
          </div>
        </div>
        <button
          type="button"
          className={author.isFollowing ? "" : "btn-amber"}
          onClick={toggleFollow}
        >
          {author.isFollowing ? <UserCheck size={16} /> : <UserPlus size={16} />}
          {author.isFollowing ? t("profile.unfollow") : t("profile.follow")}
        </button>
      </section>

      <div className="shelf-row">
        {books.map((book) => (
          <BookCard key={book.id} book={book} />
        ))}
      </div>
    </div>
  );
}
