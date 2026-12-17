import React from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { BookCard } from "./BookCard";
import { useI18n } from "../i18n";

export function Shelf({ title, books, viewAllTo = null, columns = 5, cardMeta = "formats" }) {
  const { t } = useI18n();
  if (!books || books.length === 0) return null;

  const gridClass =
    columns === 6 ? "shelf-grid-6" : columns === 5 ? "shelf-grid-5" : "shelf-row";

  return (
    <section className="shelf-section">
      <div className="shelf-header">
        <h2 className="shelf-title">{title}</h2>
        {viewAllTo && (
          <Link to={viewAllTo} className="shelf-view-all">
            <span>{t("home.viewAll")}</span>
            <ChevronRight size={15} />
          </Link>
        )}
      </div>
      <div className={gridClass}>
        {books.map((book) => (
          <BookCard key={book.id} book={book} metaMode={cardMeta} />
        ))}
      </div>
    </section>
  );
}
