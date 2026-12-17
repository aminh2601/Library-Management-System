import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Headphones, Bookmark, ChevronRight } from "lucide-react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useAudioPlayer } from "../context/AudioPlayerContext";
import { useI18n } from "../i18n";
import { Shelf } from "../components/Shelf";

const FLAGSHIP_ORDER = [
  "Pride and Prejudice",
  "A Study in Scarlet",
  "Alice's Adventures in Wonderland",
  "The Art of War",
  "The Time Machine",
];

function orderFlagships(list) {
  return [...list].sort((a, b) => {
    const ia = FLAGSHIP_ORDER.indexOf(a.title);
    const ib = FLAGSHIP_ORDER.indexOf(b.title);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.title.localeCompare(b.title);
  });
}

export function HomePage() {
  const { user } = useAuth();
  const { loadAudiobook } = useAudioPlayer();
  const { t, formatCategory } = useI18n();

  const [format, setFormat] = useState("");
  const [books, setBooks] = useState([]);
  const [popular, setPopular] = useState([]);
  const [tripleBooks, setTripleBooks] = useState([]);
  const [categories, setCategories] = useState([]);
  const [progress, setProgress] = useState([]);
  const [recs, setRecs] = useState([]);
  const [heroFormat, setHeroFormat] = useState("audiobook");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const formatQuery = format ? `&format=${format}` : "";
        const [allRes, popRes, audioRes, catRes] = await Promise.all([
          apiFetch(`/books?limit=18&sort=title${formatQuery}`),
          apiFetch(`/books?limit=12&sort=popular${formatQuery}`),
          apiFetch("/books?limit=10&format=audiobook"),
          apiFetch("/categories"),
        ]);
        if (!active) return;
        setBooks(allRes.items || []);
        setPopular(popRes.items || []);
        setTripleBooks(audioRes.items || []);
        setCategories(catRes.items || []);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [format]);

  useEffect(() => {
    if (!user) {
      setProgress([]);
      setRecs([]);
      return;
    }
    apiFetch("/me/progress").then((d) => setProgress(d.items || [])).catch(() => {});
    apiFetch("/me/recommendations").then((d) => setRecs(d.items || [])).catch(() => {});
  }, [user]);

  const orderedTriple = useMemo(() => orderFlagships(tripleBooks), [tripleBooks]);

  const featured = useMemo(() => {
    if (format === "" || format === "audiobook") {
      return orderedTriple[0] || books[0] || null;
    }
    return books[0] || orderedTriple[0] || null;
  }, [format, orderedTriple, books]);

  const featuredFormats = useMemo(() => {
    if (!featured) return [];
    const list = [];
    if (featured.has_print) list.push("print");
    if (featured.has_ebook) list.push("ebook");
    if (featured.has_audiobook) list.push("audiobook");
    return list;
  }, [featured]);

  useEffect(() => {
    if (!featured) return;
    if (format && featuredFormats.includes(format)) {
      setHeroFormat(format);
    } else if (featured.has_audiobook) {
      setHeroFormat("audiobook");
    } else if (featured.has_ebook) {
      setHeroFormat("ebook");
    } else {
      setHeroFormat("print");
    }
  }, [featured?.id, format, featuredFormats.join(",")]);

  const spotlight = useMemo(() => {
    return (
      orderedTriple.find((b) => b.id !== featured?.id) ||
      books.find((b) => b.id !== featured?.id) ||
      null
    );
  }, [orderedTriple, books, featured]);

  const latestProgress = progress[0] || null;

  const formatSpotlightSummary = (book) => {
    if (!book) return "";
    const parts = [];
    if (book.has_print) {
      parts.push(t("home.printShort", { available: book.available ?? 0, total: book.total ?? 0 }));
    }
    if (book.has_ebook) parts.push(t("formats.ebook"));
    if (book.has_audiobook) parts.push(t("formats.audiobook"));
    return parts.join(" · ");
  };

  const heroAvailabilityLine = () => {
    if (!featured) return "";
    if (heroFormat === "ebook") return t("home.ebookSummary");
    if (heroFormat === "audiobook") return t("home.audioSummary");
    return t("home.printAvailability", { available: featured.available ?? 0, total: featured.total ?? 0 });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      {/* Top Row: Heading + Signature Amber Thread Format Tabs */}
      <div className="home-header-row">
        <h1 className="home-page-label">{t("nav.home")}</h1>
        <div className="thread-tabs" role="tablist" aria-label={t("formats.all")}>
          {[
            ["", t("formats.all")],
            ["print", t("formats.print")],
            ["ebook", t("formats.ebook")],
            ["audiobook", t("formats.audiobook")],
          ].map(([val, label]) => (
            <button
              key={val || "all"}
              type="button"
              role="tab"
              aria-selected={format === val}
              className={`thread-tab ${format === val ? "active" : ""}`}
              onClick={() => setFormat(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Split 8:4 Editorial Hero */}
      {featured && (
        <section className="home-hero-grid" aria-label={featured.title}>
          <div className="hero-featured">
            <Link to={`/books/${featured.id}`} className="hero-featured-cover-link">
              <img
                src={featured.cover_url || "/covers/book-001.jpg"}
                alt={featured.title}
                className="hero-featured-cover"
              />
            </Link>

            <div className="hero-featured-body">
              <h2 className="hero-featured-title">{featured.title}</h2>
              <div className="hero-featured-meta">
                {featured.authors}
                {featured.published ? ` · ${featured.published}` : ""}
                {featured.category ? ` · ${formatCategory(featured.category)}` : ""}
              </div>

              {featuredFormats.length > 0 && (
                <div className="thread-tabs" style={{ gap: 16 }}>
                  {featuredFormats.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`thread-tab compact ${heroFormat === fmt ? "active" : ""}`}
                      onClick={() => setHeroFormat(fmt)}
                    >
                      {t(`formats.${fmt}`)}
                    </button>
                  ))}
                </div>
              )}

              <div className="hero-actions-row">
                {featured.audiobook_edition_id && (
                  <button
                    type="button"
                    className="btn-amber"
                    onClick={() =>
                      loadAudiobook({
                        book: featured,
                        editionId: featured.audiobook_edition_id,
                        autoPlay: true,
                      })
                    }
                  >
                    <Headphones size={16} />
                    <span>{t("book.listenAudio")}</span>
                  </button>
                )}

                {featured.ebook_edition_id && (
                  <Link to={`/reader/${featured.ebook_edition_id}`}>
                    <button type="button" className={featured.audiobook_edition_id ? "btn-outline" : "btn-amber"}>
                      <BookOpen size={16} />
                      <span>{t("book.readEbook")}</span>
                    </button>
                  </Link>
                )}

                <Link to={`/books/${featured.id}`}>
                  <button type="button" className={featured.audiobook_edition_id || featured.ebook_edition_id ? "btn-ghost" : "btn-amber"}>
                    <Bookmark size={16} />
                    <span>{t("book.reserve")}</span>
                  </button>
                </Link>
              </div>

              <div className="hero-availability-note">{heroAvailabilityLine()}</div>
            </div>
          </div>

          {/* Right 4-Col Secondary Spotlight / Continue Reading */}
          {latestProgress ? (
            <aside className="hero-spotlight" aria-label={t("home.continueNow")}>
              <div className="hero-spotlight-label">{t("home.continueNow")}</div>
              <div className="hero-spotlight-row">
                <img
                  src={latestProgress.cover_url || "/covers/book-005.jpg"}
                  alt={latestProgress.book_title}
                  className="hero-spotlight-cover"
                />
                <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div
                    className="font-serif"
                    style={{ fontWeight: 700, fontSize: 16, lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {latestProgress.book_title}
                  </div>
                  <div className="muted" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {latestProgress.chapter_title}
                  </div>
                  <div style={{ height: 4, borderRadius: 999, background: "var(--border)", overflow: "hidden", marginTop: 4 }}>
                    <div
                      style={{
                        width: `${Math.min(100, Math.round(Number(latestProgress.progress_percent || 0)))}%`,
                        height: "100%",
                        background: "var(--amber)",
                      }}
                    />
                  </div>
                  <div className="dim tabular-nums" style={{ fontSize: 12 }}>
                    {t(`formats.${latestProgress.format === "audiobook" ? "audiobook" : "ebook"}`)} · {Math.round(Number(latestProgress.progress_percent || 0))}%
                  </div>
                </div>
              </div>

              {latestProgress.format === "ebook" ? (
                <Link to={`/reader/${latestProgress.edition_id}?chapter=${latestProgress.chapter_id}`} className="hero-spotlight-footer">
                  <span>{t("home.resumeReading")}</span>
                  <ChevronRight size={15} className="muted" />
                </Link>
              ) : (
                <button
                  type="button"
                  className="btn-ghost hero-spotlight-footer"
                  style={{ width: "100%", borderRadius: 0, paddingLeft: 0, paddingRight: 0, justifyContent: "space-between" }}
                  onClick={() =>
                    loadAudiobook({
                      book: {
                        id: latestProgress.book_id,
                        title: latestProgress.book_title,
                        cover_url: latestProgress.cover_url,
                        cover_color: latestProgress.cover_color,
                      },
                      editionId: latestProgress.edition_id,
                      chapterId: latestProgress.chapter_id,
                    })
                  }
                >
                  <span>{t("home.resumeListening")}</span>
                  <ChevronRight size={15} className="muted" />
                </button>
              )}
            </aside>
          ) : spotlight ? (
            <aside className="hero-spotlight" aria-label={t("home.continueNow")}>
              <div className="hero-spotlight-label">{t("home.continueNow")}</div>
              <div className="hero-spotlight-row">
                <img
                  src={spotlight.cover_url || "/covers/book-005.jpg"}
                  alt={spotlight.title}
                  className="hero-spotlight-cover"
                />
                <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div
                    className="font-serif"
                    style={{ fontWeight: 700, fontSize: 16, lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {spotlight.title}
                  </div>
                  <div className="muted" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {spotlight.authors}
                    {spotlight.published ? ` · ${spotlight.published}` : ""}
                  </div>
                  <div className="dim tabular-nums" style={{ fontSize: 12, marginTop: 2 }}>
                    {formatSpotlightSummary(spotlight)}
                  </div>
                </div>
              </div>

              <Link to={`/books/${spotlight.id}`} className="hero-spotlight-footer">
                <span>{t("home.openDetails")}</span>
                <ChevronRight size={15} className="muted" />
              </Link>
            </aside>
          ) : null}
        </section>
      )}

      {/* Shelves */}
      {loading ? (
        <div className="panel muted">{t("common.loading")}</div>
      ) : (
        <>
          {format !== "" && (
            <Shelf
              title={t("home.filteredHeading", { format: t(`formats.${format}`) })}
              books={books.slice(0, 12)}
              columns={6}
              cardMeta="formats"
              viewAllTo={`/search?format=${format}`}
            />
          )}

          {user && recs.length > 0 && (
            <Shelf
              title={t("home.recommendedForYou")}
              books={recs.slice(0, 6)}
              columns={6}
              cardMeta="rating"
              viewAllTo="/search?sort=rating"
            />
          )}

          {(format === "" || format === "audiobook") && (
            <Shelf
              title={t("home.tripleFormatShelf")}
              books={orderedTriple.slice(0, 5)}
              columns={5}
              cardMeta="formats"
              viewAllTo="/search?format=audiobook"
            />
          )}

          <Shelf
            title={t("home.trendingNow")}
            books={popular.slice(0, 6)}
            columns={6}
            cardMeta="rating"
            viewAllTo={`/search?sort=popular${format ? `&format=${format}` : ""}`}
          />
        </>
      )}

      {/* Categories Grid */}
      <section className="shelf-section">
        <div className="shelf-header">
          <h2 className="shelf-title">{t("home.browseByCategory")}</h2>
          <Link to="/search" className="shelf-view-all">
            <span>{t("home.viewAll")}</span>
            <ChevronRight size={15} />
          </Link>
        </div>
        <div className="category-grid">
          {categories.slice(0, 8).map((cat) => (
            <Link
              key={cat.id}
              to={`/search?category=${encodeURIComponent(cat.slug)}`}
              className="category-tile"
            >
              <span>{formatCategory(cat.slug || cat.name)}</span>
              <span className="category-count">{cat.book_count}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
