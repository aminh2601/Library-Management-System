import React, { useState, useMemo } from "react";
import { Search } from "lucide-react";
import { useI18n } from "../i18n";

export function DataTable({
  columns,
  rows,
  searchPlaceholder = "Filter…",
  pageSize = 10,
  emptyText = "No records",
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      columns.some((col) => {
        const raw = col.searchValue ? col.searchValue(row) : row[col.key];
        return String(raw ?? "").toLowerCase().includes(q);
      }),
    );
  }, [rows, columns, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ position: "relative", width: "min(320px, 100%)" }}>
          <Search size={15} className="topbar-search-icon" style={{ top: 12 }} />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            style={{ paddingLeft: 34 }}
          />
        </div>
        <div className="muted" style={{ fontSize: 13 }}>
          {filtered.length} / {rows.length}
        </div>
      </div>

      <div className="data-table-wrap" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key}>{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="muted" style={{ textAlign: "center", padding: 24 }}>
                  {emptyText}
                </td>
              </tr>
            ) : (
              pageRows.map((row, idx) => (
                <tr key={row.id ?? idx}>
                  {columns.map((col) => (
                    <td key={col.key}>{col.render ? col.render(row) : row[col.key]}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="btn-sm"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t("common.prev")}
          </button>
          <span className="muted" style={{ fontSize: 13 }}>
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            className="btn-sm"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {t("common.next")}
          </button>
        </div>
      )}
    </div>
  );
}
