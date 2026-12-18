import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { apiFetch } from "../api";
import { useI18n } from "../i18n";
import { BookCard } from "../components/BookCard";

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useI18n();

  const [q, setQ] = useState(searchParams.get("q") || "");
  const [format, setFormat] = useState(searchParams.get("format") || "");
  const [category, setCategory] = useState(searchParams.get("category") || "");
  const [sort, setSort] = useState(searchParams.get("sort") || (searchParams.get("q") ? "relevance" : "title"));
  const [availableOnly, setAvailableOnly] = useState(searchParams.get("availableOnly") === "true");
  const [page, setPage] = useState(Number(searchParams.get("page") || 1));

  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [categories, setCategories] = useState([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setQ(searchParams.get("q") || "");
    setFormat(searchParams.get("format") || "");
    setCategory(searchParams.get("category") || "");
    setSort(searchParams.get("sort") || (searchParams.get("q") ? "relevance" : "title"));
    setAvailableOnly(searchParams.get("availableOnly") === "true");
    setPage(Number(searchParams.get("page") || 1));
  }, [searchParams]);

  useEffect(() => {
    apiFetch("/categories").then((d) => setCategories(d.items || [])).catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setFailed(false);
      try {
        const qs = new URLSearchParams();
        if (q.trim()) qs.set("q", q.trim());
        if (format) qs.set("format", format);
        if (category) qs.set("category", category);
        if (sort) qs.set("sort", sort);
        if (availableOnly) qs.set("availableOnly", "true");
        qs.set("page", String(page));
        qs.set("limit", "24");

        const data = await apiFetch(`/books?${qs.toString()}`);
        if (!active) return;
        setItems(data.items || []);
        setPagination(data.pagination || { page: 1, total: 0, totalPages: 1 });
      } catch {
        if (active) {
          setFailed(true);
          setItems([]);
          setPagination({ page: 1, total: 0, totalPages: 1 });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [q, format, category, sort, availableOnly, page]);

  const updateFilter = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === "" || v === false || v === null || v === undefined) next.delete(k);
      else next.set(k, String(v));
    }
    if (!("page" in patch)) next.set("page", "1");
    setSearchParams(next);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        {failed && <span role="alert">{t("search.failed")}</span>}
        <h1 style={{ margin: 0, fontSize: 26 }}>{t("search.title")}</h1>
        <span className="muted" style={{ fontSize: 13 }}>
          {t("search.resultsCount", { count: pagination.total })}
        </span>
      </div>

      <div className="panel" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 12, alignItems: "end" }}>
        <label>
          {t("nav.search")}
          <input
            type="search"
            value={q}
            onChange={(e) => updateFilter({ q: e.target.value })}
            placeholder={t("app.searchPlaceholder")}
          />
        </label>

        <label>
          {t("formats.all")}
          <select value={format} onChange={(e) => updateFilter({ format: e.target.value })}>
            <option value="">{t("formats.all")}</option>
            <option value="print">{t("formats.print")}</option>
            <option value="ebook">{t("formats.ebook")}</option>
            <option value="audiobook">{t("formats.audiobook")}</option>
          </select>
        </label>

        <label>
          {t("search.category")}
          <select value={category} onChange={(e) => updateFilter({ category: e.target.value })}>
            <option value="">{t("search.allCategories")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>{c.name}</option>
            ))}
          </select>
        </label>

        <label>
          {t("search.sort")}
          <select value={sort} onChange={(e) => updateFilter({ sort: e.target.value })}>
            <option value="relevance">{t("search.relevance")}</option>
            <option value="title">{t("search.sortTitle")}</option>
            <option value="newest">{t("search.sortNewest")}</option>
            <option value="popular">{t("search.sortPopular")}</option>
            <option value="rating">{t("search.sortRating")}</option>
            <option value="available">{t("search.sortAvailable")}</option>
          </select>
        </label>

        <label style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 8 }}>
          <input
            type="checkbox"
            checked={availableOnly}
            onChange={(e) => updateFilter({ availableOnly: e.target.checked })}
            style={{ width: "auto" }}
          />
          <span>{t("search.availableOnly")}</span>
        </label>
      </div>

      {loading ? (
        <div className="panel muted">{t("common.loading")}</div>
      ) : items.length === 0 ? (
        <div className="panel muted">{t("search.empty")}</div>
      ) : (
        <div className="shelf-row">
          {items.map((book) => (
            <BookCard key={book.id} book={book} />
          ))}
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            disabled={pagination.page <= 1}
            onClick={() => updateFilter({ page: pagination.page - 1 })}
          >
            {t("common.prev")}
          </button>
          <span className="muted">
            {pagination.page} / {pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => updateFilter({ page: pagination.page + 1 })}
          >
            {t("common.next")}
          </button>
        </div>
      )}
    </div>
  );
}
