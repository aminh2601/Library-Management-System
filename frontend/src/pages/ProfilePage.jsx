import React, { useEffect, useState, useCallback } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { UserCheck, UserPlus } from "lucide-react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";

export function MyProfilePage() {
  const { user, refreshMe } = useAuth();
  const { t, setLang } = useI18n();
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [phone, setPhone] = useState("");
  const [preferredLang, setPreferredLang] = useState("vi");
  const [profilePublic, setProfilePublic] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    setName(user.name || "");
    setBio(user.bio || "");
    setPhone(user.phone || "");
    setPreferredLang(user.preferred_lang || "vi");
    setProfilePublic(Boolean(user.profile_public));
  }, [user]);

  if (!user) {
    return (
      <div className="panel">
        <Link to="/login?returnTo=/profile">
          <button type="button" className="btn-amber">{t("nav.signIn")}</button>
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiFetch("/me/profile", {
        method: "PATCH",
        body: {
          name,
          bio,
          phone,
          preferred_lang: preferredLang,
          profile_public: profilePublic,
        },
      });
      setLang(preferredLang);
      await refreshMe();
      setNotice(t("profile.saved"));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 640 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <h1 style={{ margin: 0 }}>{t("profile.myProfile")}</h1>
        <Link to={`/profiles/${user.id}`}>
          <button type="button" className="btn-sm">{t("profile.viewPublicProfile")}</button>
        </Link>
      </div>

      {error && <div className="alert-error" role="alert">{error}</div>}
      {notice && <div className="alert-success">{notice}</div>}

      <form onSubmit={handleSubmit} className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <label>
          {t("auth.name")}
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t("auth.email")}
          <input disabled value={user.email} />
        </label>
        <label>
          {t("profile.bio")}
          <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} />
        </label>
        <label>
          {t("auth.phone")}
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+84..." />
        </label>
        <label>
          {t("app.language")}
          <select value={preferredLang} onChange={(e) => setPreferredLang(e.target.value)}>
            <option value="vi">Tiếng Việt</option>
            <option value="en">English</option>
          </select>
        </label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <input
            type="checkbox"
            checked={profilePublic}
            onChange={(e) => setProfilePublic(e.target.checked)}
            style={{ width: "auto" }}
          />
          <span>{t("profile.publicToggle")}</span>
        </label>
        <button type="submit" className="btn-amber">{t("profile.saveProfile")}</button>
      </form>
    </div>
  );
}

export function PublicProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t, formatDate } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/profiles/${id}`);
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleFollow = async () => {
    if (!user) return navigate(`/login?returnTo=/profiles/${id}`);
    await apiFetch(`/me/follows/user/${id}`, {
      method: data.profile.isFollowing ? "DELETE" : "PUT",
    });
    await load();
  };

  if (error) return <div className="alert-error">{error}</div>;
  if (!data) return <div className="panel muted">{t("common.loading")}</div>;

  const { profile, collections, reviews } = data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <section className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
        <div>
          <span className="badge badge-amber">{t("profile.publicProfile")}</span>
          <h1 style={{ margin: "6px 0 4px" }}>{profile.name}</h1>
          <p className="muted" style={{ margin: 0 }}>{profile.bio || "—"}</p>
          <div className="dim" style={{ fontSize: 13, marginTop: 8 }}>
            {profile.followers} {t("profile.followers")} · {profile.following} {t("profile.followingCount")}
          </div>
        </div>
        {user && user.id !== profile.id && (
          <button type="button" className={profile.isFollowing ? "" : "btn-amber"} onClick={toggleFollow}>
            {profile.isFollowing ? <UserCheck size={16} /> : <UserPlus size={16} />}
            {profile.isFollowing ? t("profile.unfollow") : t("profile.follow")}
          </button>
        )}
      </section>

      <section className="panel">
        <h2 style={{ marginTop: 0, fontSize: 18 }}>{t("profile.publicCollections")}</h2>
        {collections.length === 0 ? (
          <p className="muted">—</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12 }}>
            {collections.map((c) => (
              <Link key={c.id} to={`/collections/${c.id}`} className="panel" style={{ display: "block" }}>
                <strong style={{ color: "var(--amber-soft)" }}>{c.title}</strong>
                <div className="muted" style={{ fontSize: 12 }}>{c.item_count} books</div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2 style={{ marginTop: 0, fontSize: 18 }}>{t("profile.recentReviews")}</h2>
        {reviews.length === 0 ? (
          <p className="muted">—</p>
        ) : (
          reviews.map((r) => (
            <div key={r.id} style={{ borderBottom: "1px solid var(--border)", padding: "8px 0" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <Link to={`/books/${r.book_id}`} style={{ fontWeight: 700, color: "var(--amber-soft)" }}>{r.book_title}</Link>
                <span className="badge badge-amber">{"★".repeat(r.rating)}</span>
              </div>
              {r.body && <p style={{ margin: "4px 0" }}>{r.body}</p>}
              <span className="dim" style={{ fontSize: 12 }}>{formatDate(r.updated_at)}</span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
