import React from "react";
import { Link } from "react-router-dom";
import { Book, BookOpen, Headphones, Star } from "lucide-react";
import { useI18n } from "../i18n";

export function BookCard({ book, metaMode = "formats" }) {
  const { t } = useI18n();
  const rating = Number(book.avg_rating || 0);

  return (
    <Link to={`/books/${book.id}`} className="book-card" aria-label={book.title}>
      <img
        src={book.cover_url || "/covers/book-001.jpg"}
        alt={book.title}
        className="book-card-cover"
        loading="lazy"
      />
      <div className="book-card-title" title={book.title}>
        {book.title}
      </div>
      <div className="book-card-author" title={book.authors || ""}>
        {book.authors || "—"}
      </div>
      <div className="book-card-meta">
        {metaMode === "rating" && rating > 0 ? (
          <span className="book-card-rating">
            <Star size={12} fill="var(--amber-soft)" color="var(--amber-soft)" />
            <span>{rating.toFixed(1)}</span>
          </span>
        ) : (
          <>
            {Boolean(book.has_print) && (
              <span
                title={`${t("formats.print")} (${book.available ?? 0}/${book.total ?? 0})`}
                aria-label={t("formats.print")}
                style={{ display: "inline-flex", color: "var(--text-muted)" }}
              >
                <Book size={13} />
              </span>
            )}
            {Boolean(book.has_ebook) && (
              <span
                title={t("formats.ebook")}
                aria-label={t("formats.ebook")}
                style={{ display: "inline-flex", color: "var(--text-muted)" }}
              >
                <BookOpen size={13} />
              </span>
            )}
            {Boolean(book.has_audiobook) && (
              <span
                title={t("formats.audiobook")}
                aria-label={t("formats.audiobook")}
                style={{ display: "inline-flex", color: "var(--amber)" }}
              >
                <Headphones size={13} />
              </span>
            )}
            {rating > 0 && metaMode === "rating" && (
              <span className="book-card-rating" style={{ marginLeft: "auto" }}>
                <Star size={12} fill="var(--amber-soft)" color="var(--amber-soft)" />
                <span>{rating.toFixed(1)}</span>
              </span>
            )}
          </>
        )}
      </div>
    </Link>
  );
}
