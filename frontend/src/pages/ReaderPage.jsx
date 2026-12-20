import React, { useEffect, useState, useRef, useCallback } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, List } from "lucide-react";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";

export function ReaderPage() {
  const { editionId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { t } = useI18n();

  const [edition, setEdition] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [chapterData, setChapterData] = useState(null);
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem("folio_reader_fs") || 18));
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("folio_reader_theme");
    return ["midnight", "sepia", "paper"].includes(saved) ? saved : "midnight";
  });
  const [tocOpen, setTocOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const saveTimerRef = useRef(null);
  const activeChapterIdRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("folio_reader_fs", String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem("folio_reader_theme", theme);
  }, [theme]);

  // Load edition chapters and pick requested or last-saved chapter
  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const data = await apiFetch(`/editions/${editionId}/chapters`);
        if (!active) return;
        setEdition(data.edition);
        setChapters(data.chapters || []);

        const paramCh = Number(searchParams.get("chapter") || 0);
        let targetId = paramCh;
        if (!targetId && data.chapters?.length) {
          const withProg = data.chapters
            .filter((c) => c.progress)
            .sort((a, b) => new Date(b.progress.updated_at) - new Date(a.progress.updated_at));
          targetId = withProg[0]?.id || data.chapters[0].id;
        }
        if (targetId) {
          const contentRes = await apiFetch(`/chapters/${targetId}/content`);
          if (!active) return;
          setChapterData(contentRes);
          activeChapterIdRef.current = targetId;

          const fraction = Number(contentRes.progress?.progress_percent || 0) / 100;
          requestAnimationFrame(() => {
            if (active) window.scrollTo({ top: fraction * Math.max(0, document.documentElement.scrollHeight - window.innerHeight), behavior: "instant" });
          });
        }
      } catch {
        if (active) setChapterData(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [editionId, searchParams]);

  const persistProgress = useCallback(
    async (chapterId, scrollY) => {
      if (!user || !chapterId) return;
      const docHeight = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        0,
      );
      const pct = !docHeight ? 100 : Math.min(100, Math.max(0, (scrollY / docHeight) * 100));
      try {
        await apiFetch(`/me/progress/${chapterId}`, {
          method: "PUT",
          body: {
            position_value: Math.round(scrollY),
            progress_percent: Number(pct.toFixed(2)),
            completed: pct >= 95,
          },
        });
        setSavedNotice(t("reader.progressSaved"));
      } catch {
        setSavedNotice(t("reader.failed"));
      }
    },
    [user, t],
  );

  // Throttled scroll tracking
  useEffect(() => {
    if (loading || !user || !chapterData?.chapter) return;
    const chId = chapterData.chapter.id;
    const onScroll = () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        persistProgress(chId, window.scrollY);
      }, 800);
    };
    onScroll();
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [user, chapterData, persistProgress, fontSize, loading]);

  const switchChapter = (chId) => {
    if (user && activeChapterIdRef.current) {
      persistProgress(activeChapterIdRef.current, window.scrollY);
    }
    setSearchParams({ chapter: String(chId) });
    setTocOpen(false);
  };

  if (loading) return <div className="panel muted">{t("common.loading")}</div>;
  if (!edition || !chapterData?.chapter) return <div className="alert-error" role="alert">{t("reader.loadFailed")}</div>;

  const ch = chapterData.chapter;
  const idx = chapters.findIndex((c) => c.id === ch.id);
  const prevCh = idx > 0 ? chapters[idx - 1] : null;
  const nextCh = idx >= 0 && idx < chapters.length - 1 ? chapters[idx + 1] : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Reader Toolbar */}
      <div className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Link to={`/books/${edition.book_id}`} data-button="" className="btn-sm">
              <ArrowLeft size={15} />
              <span>{t("reader.backToBook")}</span>
            </Link>
          <button type="button" className="btn-sm" onClick={() => setTocOpen((v) => !v)}>
            <List size={15} />
            <span>{t("reader.toc")}</span>
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <select
            aria-label={t("reader.theme")}
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            style={{ width: "auto", padding: "5px 10px", fontSize: 13 }}
          >
            <option value="midnight">{t("reader.midnight")}</option>
            <option value="sepia">{t("reader.sepia")}</option>
            <option value="paper">{t("reader.paper")}</option>
          </select>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <button type="button" className="btn-sm" aria-label="A- Decrease font size" onClick={() => setFontSize((s) => Math.max(14, s - 2))}>
              A-
            </button>
            <span className="muted" style={{ fontSize: 12, minWidth: 32, textAlign: "center" }}>{fontSize}px</span>
            <button type="button" className="btn-sm" aria-label="A+ Increase font size" onClick={() => setFontSize((s) => Math.min(28, s + 2))}>
              A+
            </button>
          </div>

          {savedNotice && <span role="status" className="badge">{savedNotice}</span>}
        </div>
      </div>

      {!user && (
        <div className="panel muted" style={{ fontSize: 13 }}>
          <Link to={`/login?returnTo=/reader/${editionId}`} style={{ color: "var(--amber-soft)", textDecoration: "underline" }}>
            {t("reader.signInToSync")}
          </Link>
        </div>
      )}

      {tocOpen && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {chapters.map((c) => (
            <button
              key={c.id}
              type="button"
              className={c.id === ch.id ? "btn-amber btn-sm" : "btn-ghost btn-sm"}
              style={{ justifyContent: "space-between" }}
              onClick={() => switchChapter(c.id)}
            >
              <span>{c.chapter_number}. {c.title}</span>
              <span style={{ fontSize: 11, opacity: 0.8 }}>{c.word_count} w</span>
            </button>
          ))}
        </div>
      )}

      <article className={`reader-surface theme-${theme}`} style={{ fontSize: `${fontSize}px` }}>
        <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, opacity: 0.75, marginBottom: 8 }}>
          {edition.book_title} · {ch.chapter_number}/{chapters.length}
        </div>
        <h1 style={{ marginTop: 0, fontSize: "1.6em", lineHeight: 1.25 }}>{ch.title}</h1>
        {String(ch.content_text || "")
          .split(/\n\s*\n/)
          .map((para, i) => (
            <p key={i} style={{ margin: "1.1em 0" }}>
              {para}
            </p>
          ))}
      </article>

      <div style={{ display: "flex", justifyContent: "space-between", maxWidth: 780, width: "100%", margin: "0 auto" }}>
        <button type="button" disabled={!prevCh} onClick={() => prevCh && switchChapter(prevCh.id)}>
          <ChevronLeft size={16} />
          {t("reader.prevChapter")}
        </button>
        <button type="button" className="btn-amber" disabled={!nextCh} onClick={() => nextCh && switchChapter(nextCh.id)}>
          {t("reader.nextChapter")}
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
