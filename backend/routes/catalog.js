const express = require("express");
const { withTx } = require("../db");
const {
  check,
  str,
  optStr,
  nullableStr,
  posInt,
  optPosInt,
  numRange,
  parsePagination,
  pickSort,
  writeAudit,
} = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");

const router = express.Router();

const BOOK_SORT_MAP = {
  title: "c.title ASC, c.id ASC",
  newest: "c.published DESC, c.id DESC",
  popular: "c.popularity DESC, c.avg_rating DESC, c.title ASC",
  rating: "c.avg_rating DESC, c.review_count DESC, c.title ASC",
  available: "c.available DESC, c.title ASC",
  recent: "c.created_at DESC, c.id DESC",
};

function slugify(text) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 110) || "category";
}

async function resolveEntityId(conn, table, name) {
  if (table === "categories") {
    const slug = slugify(name);
    const [res] = await conn.execute(
      `INSERT INTO categories (name, slug) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [name, slug],
    );
    return res.insertId;
  }
  const [res] = await conn.execute(
    `INSERT INTO ${table} (name) VALUES (?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
    [name],
  );
  return res.insertId;
}

// Public catalog endpoints
router.get("/books", async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query, 24, 100);
  let orderBy = pickSort(req.query.sort === "relevance" ? "title" : req.query.sort, BOOK_SORT_MAP, "title") + ", c.id";
  let source = "catalog c";
  const ranking = [];
  const includeArchived =
    req.query.includeArchived === "true" &&
    req.user &&
    req.user.role !== "member";

  const where = [];
  const params = [];

  if (!includeArchived) {
    where.push("c.archived = FALSE");
  }

  if (typeof req.query.q === "string" && req.query.q.trim()) {
    const q = str(req.query.q, 128, "query");
    const literal = q.replace(/[!%_]/g, "!$&");
    const like = `%${literal}%`;
    const match = q.length >= 3 ? "MATCH(b.title,b.description) AGAINST (? IN NATURAL LANGUAGE MODE)" : "(0+0)";
    source += " JOIN books b ON b.id=c.id";
    where.push(`(b.isbn=? OR b.title LIKE ? ESCAPE '!' OR c.authors LIKE ? ESCAPE '!' OR c.categories LIKE ? ESCAPE '!' OR ${match})`);
    params.push(q, like, like, like);
    if (q.length >= 3) params.push(q);
    if (!req.query.sort || req.query.sort === "relevance") {
      orderBy = `(b.isbn <=> ?) DESC, (b.title LIKE ? ESCAPE '!') DESC, ${match} DESC, c.title, c.id`;
      ranking.push(q, literal + "%");
      if (q.length >= 3) ranking.push(q);
    }
  }

  if (typeof req.query.format === "string" && req.query.format) {
    if (req.query.format === "print") where.push("c.has_print = 1");
    else if (req.query.format === "ebook") where.push("c.has_ebook = 1");
    else if (req.query.format === "audiobook") where.push("c.has_audiobook = 1");
    else check(false, "Invalid format filter", 400);
  }

  if (typeof req.query.category === "string" && req.query.category.trim()) {
    where.push(
      `EXISTS (
        SELECT 1 FROM book_categories bc
        JOIN categories cat ON cat.id = bc.category_id
        WHERE bc.book_id = c.id AND (cat.slug = ? OR cat.name = ?)
      )`,
    );
    const cat = req.query.category.trim();
    params.push(cat, cat);
  }

  if (req.query.authorId) {
    const authorId = posInt(req.query.authorId, "authorId");
    where.push(
      "EXISTS (SELECT 1 FROM book_authors ba WHERE ba.book_id = c.id AND ba.author_id = ?)",
    );
    params.push(authorId);
  }

  if (req.query.publisherId) {
    const publisherId = posInt(req.query.publisherId, "publisherId");
    where.push("c.publisher_id = ?");
    params.push(publisherId);
  }

  if (typeof req.query.language === "string" && req.query.language.trim()) {
    where.push("c.language = ?");
    params.push(req.query.language.trim());
  }

  if (req.query.availableOnly === "true") {
    where.push("c.available > 0");
  }

  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  const [[countRow]] = await req.db.execute(
    `SELECT COUNT(*) AS total FROM ${source} ${whereSql}`,
    params,
  );
  const [items] = await req.db.execute(
    `SELECT c.* FROM ${source} ${whereSql} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`,
    [...params, ...ranking],
  );

  res.json({
    items,
    pagination: {
      page,
      limit,
      total: Number(countRow.total),
      totalPages: Math.max(1, Math.ceil(Number(countRow.total) / limit)),
    },
  });
});

router.get("/books/:id", async (req, res) => {
  const bookId = posInt(req.params.id, "book id");
  const [[book]] = await req.db.execute("SELECT * FROM catalog WHERE id = ?", [bookId]);
  check(book, "Book not found", 404);

  const [authors] = await req.db.execute(
    `SELECT a.id, a.name, a.bio, a.nationality
     FROM authors a
     JOIN book_authors ba ON ba.author_id = a.id
     WHERE ba.book_id = ?
     ORDER BY a.name ASC`,
    [bookId],
  );

  const [categories] = await req.db.execute(
    `SELECT cat.id, cat.name, cat.slug, bc.is_primary
     FROM categories cat
     JOIN book_categories bc ON bc.category_id = cat.id
     WHERE bc.book_id = ?
     ORDER BY bc.is_primary DESC, cat.name ASC`,
    [bookId],
  );

  const [copies] = await req.db.execute(
    `SELECT id, barcode, shelf_location, status, is_available
     FROM copy_availability
     WHERE book_id = ?
     ORDER BY id ASC`,
    [bookId],
  );

  const [editions] = await req.db.execute(
    `SELECT id, book_id, format, language, narrator, duration_seconds, source_url, license_info
     FROM digital_editions WHERE book_id = ? ORDER BY format ASC`,
    [bookId],
  );

  for (const ed of editions) {
    const [chapters] = await req.db.execute(
      `SELECT id, edition_id, chapter_number, title, audio_url, duration_seconds, word_count
       FROM chapters WHERE edition_id = ? ORDER BY chapter_number ASC`,
      [ed.id],
    );
    ed.chapters = chapters;
  }

  const [reviews] = await req.db.execute(
    `SELECT r.id, r.user_id, COALESCE(pp.name, 'Reader') AS reviewer_name,
            r.rating, r.body, r.created_at, r.updated_at
     FROM reviews r
     LEFT JOIN public_profiles pp ON pp.id = r.user_id
     WHERE r.book_id = ?
     ORDER BY r.updated_at DESC`,
    [bookId],
  );

  const [related] = await req.db.execute(
    `SELECT DISTINCT c.*
     FROM catalog c
     WHERE c.id <> ? AND c.archived = FALSE
       AND (
         EXISTS (SELECT 1 FROM book_authors ba1 JOIN book_authors ba2 ON ba1.author_id = ba2.author_id WHERE ba1.book_id = ? AND ba2.book_id = c.id)
         OR EXISTS (SELECT 1 FROM book_categories bc1 JOIN book_categories bc2 ON bc1.category_id = bc2.category_id WHERE bc1.book_id = ? AND bc2.book_id = c.id)
       )
     ORDER BY c.popularity DESC
     LIMIT 6`,
    [bookId, bookId, bookId],
  );

  let userState = null;
  if (req.user) {
    const [[fav]] = await req.db.execute(
      "SELECT 1 AS ok FROM favorites WHERE user_id = ? AND book_id = ?",
      [req.user.id, bookId],
    );
    const [[resv]] = await req.db.execute(
      "SELECT id, created FROM reservations WHERE book_id = ? AND member_id = ?",
      [bookId, req.user.id],
    );
    const [[openLoan]] = await req.db.execute(
      `SELECT l.id, l.copy_id, l.borrowed, l.due
       FROM loans l
       JOIN copies cp ON cp.id = l.copy_id
       WHERE cp.book_id = ? AND l.member_id = ? AND l.returned IS NULL AND l.status = 'open'
       LIMIT 1`,
      [bookId, req.user.id],
    );
    userState = {
      isFavorite: Boolean(fav),
      reservation: resv || null,
      openLoan: openLoan || null,
    };
  }

  res.json({
    book,
    authors,
    categories,
    copies,
    editions,
    reviews,
    related,
    userState,
  });
});

router.get("/categories", async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT c.id, c.name, c.slug, c.description,
            (SELECT COUNT(*) FROM book_categories bc JOIN books b ON b.id = bc.book_id WHERE bc.category_id = c.id AND b.archived = FALSE) AS book_count
     FROM categories c
     ORDER BY c.name ASC`,
  );
  res.json({ items });
});

router.get("/publishers", async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT p.id, p.name, p.country, p.website,
            (SELECT COUNT(*) FROM books b WHERE b.publisher_id = p.id AND b.archived = FALSE) AS book_count
     FROM publishers p
     ORDER BY p.name ASC`,
  );
  res.json({ items });
});

router.get("/authors", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const where = q ? "WHERE a.name LIKE ?" : "";
  const args = q ? [`%${q}%`] : [];
  const [items] = await req.db.execute(
    `SELECT a.id, a.name, a.bio, a.birth_year, a.nationality,
            (SELECT COUNT(*) FROM book_authors ba WHERE ba.author_id = a.id) AS book_count
     FROM authors a ${where}
     ORDER BY a.name ASC`,
    args,
  );
  res.json({ items });
});

router.get("/authors/:id", async (req, res) => {
  const authorId = posInt(req.params.id, "author id");
  const [[author]] = await req.db.execute(
    "SELECT id, name, bio, birth_year, nationality, avatar_url FROM authors WHERE id = ?",
    [authorId],
  );
  check(author, "Author not found", 404);

  const [books] = await req.db.execute(
    `SELECT c.*
     FROM catalog c
     JOIN book_authors ba ON ba.book_id = c.id
     WHERE ba.author_id = ? AND c.archived = FALSE
     ORDER BY c.published DESC, c.title ASC`,
    [authorId],
  );

  const [[followRow]] = await req.db.execute(
    "SELECT COUNT(*) AS follower_count FROM author_follows WHERE author_id = ?",
    [authorId],
  );

  let isFollowing = false;
  if (req.user) {
    const [[meFollow]] = await req.db.execute(
      "SELECT 1 AS ok FROM author_follows WHERE user_id = ? AND author_id = ?",
      [req.user.id, authorId],
    );
    isFollowing = Boolean(meFollow);
  }

  res.json({
    author: {
      ...author,
      follower_count: Number(followRow.follower_count),
      isFollowing,
    },
    books,
  });
});

// Staff Catalog CRUD
router.post("/books", requireStaff, async (req, res) => {
  const b = req.body;
  const title = str(b.title, 200, "title");
  const subtitle = optStr(b.subtitle, 255);
  const isbn = nullableStr(b.isbn, 20);
  const published = numRange(b.published ?? b.year, -3000, 9999, "published year");
  const language = optStr(b.language, 16) || "en";
  const pages = optPosInt(b.pages, null);
  const description = optStr(b.description, 5000);
  const coverUrl = nullableStr(b.cover_url, 255);
  const coverColor = optStr(b.cover_color, 16) || "#292622";
  const replacementCost =
    b.replacement_cost !== undefined ? numRange(b.replacement_cost, 0, 100000000, "replacement_cost") : 150000;
  const sourceAttribution = optStr(b.source_attribution, 255) || "Folio Local Catalog";
  const initialCopies = b.initial_copies !== undefined ? numRange(b.initial_copies, 0, 50, "initial_copies") : 1;

  const authorListRaw = Array.isArray(b.authors)
    ? b.authors.map((a) => str(a, 120, "author"))
    : str(b.authors, 900, "authors")
        .split(",")
        .map((a) => str(a, 120, "author"));
  const authorNames = [...new Set(authorListRaw)];
  check(authorNames.length > 0, "At least one author is required", 400);

  const categoryListRaw = Array.isArray(b.categories)
    ? b.categories.map((c) => str(c, 120, "category"))
    : str(b.category || "Uncategorized", 400, "category")
        .split(",")
        .map((c) => str(c, 120, "category"));
  const categoryNames = [...new Set(categoryListRaw)];

  const created = await withTx(req.db, async (conn) => {
    let publisherId = optPosInt(b.publisher_id, null);
    if (!publisherId && typeof b.publisher === "string" && b.publisher.trim()) {
      publisherId = await resolveEntityId(conn, "publishers", b.publisher.trim());
    }

    const [ins] = await conn.execute(
      `INSERT INTO books
       (title, subtitle, isbn, published, language, pages, publisher_id, description, cover_url, cover_color, replacement_cost, source_attribution)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        subtitle,
        isbn,
        Math.trunc(published),
        language,
        pages,
        publisherId,
        description,
        coverUrl || `/covers/book-001.svg`,
        coverColor,
        replacementCost,
        sourceAttribution,
      ],
    );
    const bookId = ins.insertId;

    for (const aName of authorNames) {
      const aId = await resolveEntityId(conn, "authors", aName);
      await conn.execute("INSERT INTO book_authors (book_id, author_id) VALUES (?, ?)", [
        bookId,
        aId,
      ]);
    }

    for (let i = 0; i < categoryNames.length; i++) {
      const cId = await resolveEntityId(conn, "categories", categoryNames[i]);
      await conn.execute(
        "INSERT INTO book_categories (book_id, category_id, is_primary) VALUES (?, ?, ?)",
        [bookId, cId, i === 0],
      );
    }

    for (let k = 1; k <= initialCopies; k++) {
      const barcode = `FOL-${String(bookId).padStart(4, "0")}-${String(k).padStart(2, "0")}-${Date.now().toString(36).slice(-3)}`;
      await conn.execute(
        "INSERT INTO copies (book_id, barcode, shelf_location, status) VALUES (?, ?, ?, 'available')",
        [bookId, barcode, optStr(b.shelf_location, 32) || "A1-01"],
      );
    }

    await writeAudit(conn, req.user.id, "book_created", "books", bookId, {
      title,
      isbn,
      initialCopies,
    });

    const [[book]] = await conn.execute("SELECT * FROM catalog WHERE id = ?", [bookId]);
    return book;
  });

  res.status(201).json({ book: created });
});

router.patch("/books/:id", requireStaff, async (req, res) => {
  const bookId = posInt(req.params.id, "book id");
  const b = req.body;

  const updated = await withTx(req.db, async (conn) => {
    const [[existing]] = await conn.execute("SELECT * FROM books WHERE id = ? FOR UPDATE", [
      bookId,
    ]);
    check(existing, "Book not found", 404);

    const title = b.title !== undefined ? str(b.title, 200, "title") : existing.title;
    const subtitle = b.subtitle !== undefined ? optStr(b.subtitle, 255) : existing.subtitle;
    const isbn = b.isbn !== undefined ? nullableStr(b.isbn, 20) : existing.isbn;
    const published =
      b.published !== undefined || b.year !== undefined
        ? Math.trunc(numRange(b.published ?? b.year, -3000, 9999, "published year"))
        : existing.published;
    const language = b.language !== undefined ? str(b.language, 16, "language") : existing.language;
    const pages = b.pages !== undefined ? optPosInt(b.pages, null) : existing.pages;
    const description =
      b.description !== undefined ? optStr(b.description, 5000) : existing.description;
    const coverColor =
      b.cover_color !== undefined ? str(b.cover_color, 16) : existing.cover_color;
    const replacementCost =
      b.replacement_cost !== undefined
        ? numRange(b.replacement_cost, 0, 100000000, "replacement_cost")
        : existing.replacement_cost;
    const archived =
      b.archived !== undefined ? Boolean(b.archived) : Boolean(existing.archived);

    let publisherId = existing.publisher_id;
    if (b.publisher_id !== undefined) {
      publisherId = optPosInt(b.publisher_id, null);
    } else if (typeof b.publisher === "string" && b.publisher.trim()) {
      publisherId = await resolveEntityId(conn, "publishers", b.publisher.trim());
    }

    await conn.execute(
      `UPDATE books
       SET title = ?, subtitle = ?, isbn = ?, published = ?, language = ?, pages = ?,
           publisher_id = ?, description = ?, cover_color = ?, replacement_cost = ?, archived = ?
       WHERE id = ?`,
      [
        title,
        subtitle,
        isbn,
        published,
        language,
        pages,
        publisherId,
        description,
        coverColor,
        replacementCost,
        archived,
        bookId,
      ],
    );

    if (b.authors !== undefined) {
      const authorListRaw = Array.isArray(b.authors)
        ? b.authors.map((a) => str(a, 120, "author"))
        : str(b.authors, 900, "authors")
            .split(",")
            .map((a) => str(a, 120, "author"));
      const authorNames = [...new Set(authorListRaw)];
      await conn.execute("DELETE FROM book_authors WHERE book_id = ?", [bookId]);
      for (const aName of authorNames) {
        const aId = await resolveEntityId(conn, "authors", aName);
        await conn.execute("INSERT INTO book_authors (book_id, author_id) VALUES (?, ?)", [
          bookId,
          aId,
        ]);
      }
    }

    if (b.category !== undefined || b.categories !== undefined) {
      const categoryListRaw = Array.isArray(b.categories)
        ? b.categories.map((c) => str(c, 120, "category"))
        : str(b.category, 400, "category")
            .split(",")
            .map((c) => str(c, 120, "category"));
      const categoryNames = [...new Set(categoryListRaw)];
      await conn.execute("DELETE FROM book_categories WHERE book_id = ?", [bookId]);
      for (let i = 0; i < categoryNames.length; i++) {
        const cId = await resolveEntityId(conn, "categories", categoryNames[i]);
        await conn.execute(
          "INSERT INTO book_categories (book_id, category_id, is_primary) VALUES (?, ?, ?)",
          [bookId, cId, i === 0],
        );
      }
    }

    await writeAudit(conn, req.user.id, "book_updated", "books", bookId, { title, archived });
    const [[book]] = await conn.execute("SELECT * FROM catalog WHERE id = ?", [bookId]);
    return book;
  });

  res.json({ book: updated });
});

router.delete("/books/:id", requireStaff, async (req, res) => {
  const bookId = posInt(req.params.id, "book id");
  await withTx(req.db, async (conn) => {
    const [del] = await conn.execute("DELETE FROM books WHERE id = ?", [bookId]);
    check(del.affectedRows > 0, "Book not found", 404);
    await writeAudit(conn, req.user.id, "book_deleted", "books", bookId, {});
  });
  res.json({ ok: true });
});

// Copies CRUD
router.get("/copies", requireStaff, async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.bookId) {
    where.push("cp.book_id = ?");
    params.push(posInt(req.query.bookId, "bookId"));
  }
  if (req.query.availableOnly === "true") {
    where.push("cp.status = 'available' AND l.id IS NULL");
  }
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  const [items] = await req.db.execute(
    `SELECT cp.id, cp.book_id, b.title AS book_title, cp.barcode, cp.shelf_location, cp.status,
            (cp.status = 'available' AND l.id IS NULL) AS is_available,
            l.id AS open_loan_id
     FROM copies cp
     JOIN books b ON b.id = cp.book_id
     LEFT JOIN loans l ON l.open_copy = cp.id
     ${whereSql}
     ORDER BY cp.book_id ASC, cp.id ASC`,
    params,
  );
  res.json({ items });
});

router.post("/copies", requireStaff, async (req, res) => {
  const bookId = posInt(req.body.book_id ?? req.body.book, "book_id");
  const shelf = optStr(req.body.shelf_location, 32) || "A1-01";
  const barcode =
    optStr(req.body.barcode, 32) ||
    `FOL-${String(bookId).padStart(4, "0")}-${Date.now().toString(36).toUpperCase()}`;

  const copy = await withTx(req.db, async (conn) => {
    const [[book]] = await conn.execute("SELECT id FROM books WHERE id = ?", [bookId]);
    check(book, "Book not found", 404);
    const [ins] = await conn.execute(
      "INSERT INTO copies (book_id, barcode, shelf_location, status) VALUES (?, ?, ?, 'available')",
      [bookId, barcode, shelf],
    );
    await writeAudit(conn, req.user.id, "copy_added", "copies", ins.insertId, {
      bookId,
      barcode,
    });
    const [[row]] = await conn.execute("SELECT * FROM copies WHERE id = ?", [ins.insertId]);
    return row;
  });

  res.status(201).json({ copy });
});

router.patch("/copies/:id", requireStaff, async (req, res) => {
  const copyId = posInt(req.params.id, "copy id");
  const status = req.body.status;
  if (status !== undefined) {
    check(["available", "lost", "damaged", "retired"].includes(status), "Invalid copy status", 400);
  }
  const copy = await withTx(req.db, async (conn) => {
    const [[existing]] = await conn.execute("SELECT * FROM copies WHERE id = ? FOR UPDATE", [
      copyId,
    ]);
    check(existing, "Copy not found", 404);
    const newShelf =
      req.body.shelf_location !== undefined
        ? str(req.body.shelf_location, 32, "shelf_location")
        : existing.shelf_location;
    const newStatus = status ?? existing.status;
    await conn.execute("UPDATE copies SET shelf_location = ?, status = ? WHERE id = ?", [
      newShelf,
      newStatus,
      copyId,
    ]);
    const [[row]] = await conn.execute("SELECT * FROM copies WHERE id = ?", [copyId]);
    return row;
  });
  res.json({ copy });
});

router.delete("/copies/:id", requireStaff, async (req, res) => {
  const copyId = posInt(req.params.id, "copy id");
  await withTx(req.db, async (conn) => {
    const [del] = await conn.execute("DELETE FROM copies WHERE id = ?", [copyId]);
    check(del.affectedRows > 0, "Copy not found", 404);
  });
  res.json({ ok: true });
});

// Authors, Categories, Publishers CRUD for Staff
router.post("/authors", requireStaff, async (req, res) => {
  const name = str(req.body.name, 120, "name");
  const bio = optStr(req.body.bio, 2000);
  const nationality = optStr(req.body.nationality, 80);
  const birthYear =
    req.body.birth_year !== undefined && req.body.birth_year !== null
      ? Math.trunc(numRange(req.body.birth_year, -3000, 2100, "birth_year"))
      : null;

  const [ins] = await req.db.execute(
    "INSERT INTO authors (name, bio, birth_year, nationality) VALUES (?, ?, ?, ?)",
    [name, bio, birthYear, nationality],
  );
  const [[author]] = await req.db.execute("SELECT * FROM authors WHERE id = ?", [ins.insertId]);
  res.status(201).json({ author });
});

router.patch("/authors/:id", requireStaff, async (req, res) => {
  const idVal = posInt(req.params.id, "author id");
  const [[existing]] = await req.db.execute("SELECT * FROM authors WHERE id = ?", [idVal]);
  check(existing, "Author not found", 404);
  const name = req.body.name !== undefined ? str(req.body.name, 120, "name") : existing.name;
  const bio = req.body.bio !== undefined ? optStr(req.body.bio, 2000) : existing.bio;
  const nationality =
    req.body.nationality !== undefined ? optStr(req.body.nationality, 80) : existing.nationality;
  await req.db.execute("UPDATE authors SET name = ?, bio = ?, nationality = ? WHERE id = ?", [
    name,
    bio,
    nationality,
    idVal,
  ]);
  const [[author]] = await req.db.execute("SELECT * FROM authors WHERE id = ?", [idVal]);
  res.json({ author });
});

router.delete("/authors/:id", requireStaff, async (req, res) => {
  const idVal = posInt(req.params.id, "author id");
  const [del] = await req.db.execute("DELETE FROM authors WHERE id = ?", [idVal]);
  check(del.affectedRows > 0, "Author not found", 404);
  res.json({ ok: true });
});

router.post("/categories", requireStaff, async (req, res) => {
  const name = str(req.body.name, 120, "name");
  const slug = slugify(req.body.slug || name);
  const description = optStr(req.body.description, 255);
  const [ins] = await req.db.execute(
    "INSERT INTO categories (name, slug, description) VALUES (?, ?, ?)",
    [name, slug, description],
  );
  const [[category]] = await req.db.execute("SELECT * FROM categories WHERE id = ?", [
    ins.insertId,
  ]);
  res.status(201).json({ category });
});

router.patch("/categories/:id", requireStaff, async (req, res) => {
  const idVal = posInt(req.params.id, "category id");
  const [[existing]] = await req.db.execute("SELECT * FROM categories WHERE id = ?", [idVal]);
  check(existing, "Category not found", 404);
  const name = req.body.name !== undefined ? str(req.body.name, 120, "name") : existing.name;
  const slug = req.body.slug !== undefined ? slugify(req.body.slug) : existing.slug;
  const description =
    req.body.description !== undefined ? optStr(req.body.description, 255) : existing.description;
  await req.db.execute(
    "UPDATE categories SET name = ?, slug = ?, description = ? WHERE id = ?",
    [name, slug, description, idVal],
  );
  const [[category]] = await req.db.execute("SELECT * FROM categories WHERE id = ?", [idVal]);
  res.json({ category });
});

router.delete("/categories/:id", requireStaff, async (req, res) => {
  const idVal = posInt(req.params.id, "category id");
  const [del] = await req.db.execute("DELETE FROM categories WHERE id = ?", [idVal]);
  check(del.affectedRows > 0, "Category not found", 404);
  res.json({ ok: true });
});

router.post("/publishers", requireStaff, async (req, res) => {
  const name = str(req.body.name, 150, "name");
  const country = optStr(req.body.country, 80);
  const website = nullableStr(req.body.website, 255);
  const [ins] = await req.db.execute(
    "INSERT INTO publishers (name, country, website) VALUES (?, ?, ?)",
    [name, country, website],
  );
  const [[publisher]] = await req.db.execute("SELECT * FROM publishers WHERE id = ?", [
    ins.insertId,
  ]);
  res.status(201).json({ publisher });
});

router.patch("/publishers/:id", requireStaff, async (req, res) => {
  const idVal = posInt(req.params.id, "publisher id");
  const [[existing]] = await req.db.execute("SELECT * FROM publishers WHERE id = ?", [idVal]);
  check(existing, "Publisher not found", 404);
  const name = req.body.name !== undefined ? str(req.body.name, 150, "name") : existing.name;
  const country =
    req.body.country !== undefined ? optStr(req.body.country, 80) : existing.country;
  const website =
    req.body.website !== undefined ? nullableStr(req.body.website, 255) : existing.website;
  await req.db.execute(
    "UPDATE publishers SET name = ?, country = ?, website = ? WHERE id = ?",
    [name, country, website, idVal],
  );
  const [[publisher]] = await req.db.execute("SELECT * FROM publishers WHERE id = ?", [idVal]);
  res.json({ publisher });
});

router.delete("/publishers/:id", requireStaff, async (req, res) => {
  const idVal = posInt(req.params.id, "publisher id");
  const [del] = await req.db.execute("DELETE FROM publishers WHERE id = ?", [idVal]);
  check(del.affectedRows > 0, "Publisher not found", 404);
  res.json({ ok: true });
});

module.exports = router;
