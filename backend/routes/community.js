const express = require("express");
const { randomBytes } = require("node:crypto");
const { withTx, setAesMode, getFieldEncKey } = require("../db");
const {
  check,
  str,
  optStr,
  nullableStr,
  posInt,
  numRange,
  boolVal,
  writeAudit,
} = require("../middleware/validate");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

// Public profile (strictly NO email, phone, loans, or fines)
router.get("/profiles/:id", async (req, res) => {
  const userId = posInt(req.params.id, "profile id");
  const [[profile]] = await req.db.execute(
    "SELECT id, name, role, bio, avatar_url, created_at FROM public_profiles WHERE id = ?",
    [userId],
  );
  check(profile, "Public profile not found", 404);

  const [collections] = await req.db.execute(
    `SELECT c.id, c.title, c.description, c.created_at,
            (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) AS item_count
     FROM collections c
     WHERE c.user_id = ? AND c.is_public = TRUE
     ORDER BY c.updated_at DESC`,
    [userId],
  );

  const [reviews] = await req.db.execute(
    `SELECT r.id, r.book_id, b.title AS book_title, b.cover_url, r.rating, r.body, r.updated_at
     FROM reviews r
     JOIN books b ON b.id = r.book_id
     WHERE r.user_id = ?
     ORDER BY r.updated_at DESC
     LIMIT 20`,
    [userId],
  );

  const [[counts]] = await req.db.execute(
    `SELECT
       (SELECT COUNT(*) FROM user_follows WHERE following_id = ?) AS followers,
       (SELECT COUNT(*) FROM user_follows WHERE follower_id = ?) AS following`,
    [userId, userId],
  );

  let isFollowing = false;
  if (req.user) {
    const [[row]] = await req.db.execute(
      "SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ?",
      [req.user.id, userId],
    );
    isFollowing = Boolean(row);
  }

  res.json({
    profile: {
      ...profile,
      followers: Number(counts.followers),
      following: Number(counts.following),
      isFollowing,
    },
    collections,
    reviews,
  });
});

// Own profile update (never allows changing role or active)
router.patch("/me/profile", requireAuth, async (req, res) => {
  const b = req.body;
  check(
    b.role === undefined && b.active === undefined,
    "Cannot modify role or account active state here",
    403,
  );

  const updated = await withTx(req.db, async (conn) => {
    const [[existing]] = await conn.execute(
      `SELECT id, name, bio, avatar_url, preferred_lang, profile_public, phone_enc, phone_iv
       FROM users WHERE id = ?`,
      [req.user.id],
    );
    check(existing, "User not found", 404);

    const name = b.name !== undefined ? str(b.name, 120, "name") : existing.name;
    const bio = b.bio !== undefined ? optStr(b.bio, 500) : existing.bio;
    const avatarUrl =
      b.avatar_url !== undefined ? nullableStr(b.avatar_url, 255) : existing.avatar_url;
    const preferredLang =
      b.preferred_lang !== undefined
        ? (check(["en", "vi"].includes(b.preferred_lang), "Invalid language", 400), b.preferred_lang)
        : existing.preferred_lang;
    const profilePublic =
      b.profile_public !== undefined
        ? boolVal(b.profile_public, "profile_public")
        : Boolean(existing.profile_public);

    let phoneEnc = existing.phone_enc;
    let phoneIv = existing.phone_iv;
    const encKey = getFieldEncKey();

    if (b.phone !== undefined) {
      const cleanPhone = optStr(b.phone, 32);
      if (!cleanPhone) {
        phoneEnc = null;
        phoneIv = null;
      } else {
        check(Boolean(encKey), "Phone encryption key is not configured", 400);
        await setAesMode(conn);
        phoneIv = randomBytes(16);
        const [[encRow]] = await conn.execute(
          "SELECT AES_ENCRYPT(?, UNHEX(?), ?) AS enc",
          [cleanPhone, encKey, phoneIv],
        );
        phoneEnc = encRow.enc;
      }
    }

    await conn.execute(
      `UPDATE users
       SET name = ?, bio = ?, avatar_url = ?, preferred_lang = ?, profile_public = ?, phone_enc = ?, phone_iv = ?
       WHERE id = ?`,
      [name, bio, avatarUrl, preferredLang, profilePublic, phoneEnc, phoneIv, req.user.id],
    );

    let phone = null;
    if (phoneEnc && phoneIv && encKey) {
      await setAesMode(conn);
      const [[dec]] = await conn.execute(
        "SELECT CAST(AES_DECRYPT(?, UNHEX(?), ?) AS CHAR) AS phone",
        [phoneEnc, encKey, phoneIv],
      );
      phone = dec?.phone || null;
    }

    const [[row]] = await conn.execute(
      `SELECT id, name, email, role, bio, avatar_url, preferred_lang, profile_public
       FROM users WHERE id = ?`,
      [req.user.id],
    );
    return { ...row, profile_public: Boolean(row.profile_public), phone };
  });

  res.json({ user: updated });
});

// Favorites
router.get("/me/favorites", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT c.*, f.created_at AS favorited_at
     FROM favorites f
     JOIN catalog c ON c.id = f.book_id
     WHERE f.user_id = ?
     ORDER BY f.created_at DESC`,
    [req.user.id],
  );
  res.json({ items });
});

router.put("/me/favorites/:bookId", requireAuth, async (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  const [[book]] = await req.db.execute("SELECT id FROM books WHERE id = ?", [bookId]);
  check(book, "Book not found", 404);
  await req.db.execute(
    "INSERT IGNORE INTO favorites (user_id, book_id) VALUES (?, ?)",
    [req.user.id, bookId],
  );
  res.json({ ok: true, bookId });
});

router.delete("/me/favorites/:bookId", requireAuth, async (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  await req.db.execute("DELETE FROM favorites WHERE user_id = ? AND book_id = ?", [
    req.user.id,
    bookId,
  ]);
  res.json({ ok: true });
});

// Reviews
router.put("/me/reviews/:bookId", requireAuth, async (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  const rating = Math.trunc(numRange(req.body.rating, 1, 5, "rating"));
  const body = optStr(req.body.body, 2000);

  const [[book]] = await req.db.execute("SELECT id FROM books WHERE id = ?", [bookId]);
  check(book, "Book not found", 404);

  await req.db.execute(
    `INSERT INTO reviews (user_id, book_id, rating, body)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE rating = VALUES(rating), body = VALUES(body), updated_at = CURRENT_TIMESTAMP`,
    [req.user.id, bookId, rating, body],
  );
  const [[review]] = await req.db.execute(
    "SELECT * FROM reviews WHERE user_id = ? AND book_id = ?",
    [req.user.id, bookId],
  );
  res.json({ review });
});

router.delete("/me/reviews/:bookId", requireAuth, async (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  await req.db.execute("DELETE FROM reviews WHERE user_id = ? AND book_id = ?", [
    req.user.id,
    bookId,
  ]);
  res.json({ ok: true });
});

// Follows (users & authors)
router.get("/me/follows", requireAuth, async (req, res) => {
  const [users] = await req.db.execute(
    `SELECT pp.id, pp.name, pp.bio, pp.avatar_url, uf.created_at
     FROM user_follows uf
     JOIN public_profiles pp ON pp.id = uf.following_id
     WHERE uf.follower_id = ?
     ORDER BY uf.created_at DESC`,
    [req.user.id],
  );
  const [authors] = await req.db.execute(
    `SELECT a.id, a.name, a.nationality, af.created_at
     FROM author_follows af
     JOIN authors a ON a.id = af.author_id
     WHERE af.user_id = ?
     ORDER BY af.created_at DESC`,
    [req.user.id],
  );
  res.json({ users, authors });
});

router.put("/me/follows/:type/:id", requireAuth, async (req, res) => {
  const targetId = posInt(req.params.id, "target id");
  const { type } = req.params;
  check(type === "user" || type === "author", "Follow type must be user or author", 400);

  if (type === "user") {
    check(targetId !== req.user.id, "Cannot follow yourself", 400);
    const [[target]] = await req.db.execute(
      "SELECT id FROM public_profiles WHERE id = ?",
      [targetId],
    );
    check(target, "Public profile not found", 404);
    await req.db.execute(
      "INSERT IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)",
      [req.user.id, targetId],
    );
  } else {
    const [[author]] = await req.db.execute("SELECT id FROM authors WHERE id = ?", [targetId]);
    check(author, "Author not found", 404);
    await req.db.execute(
      "INSERT IGNORE INTO author_follows (user_id, author_id) VALUES (?, ?)",
      [req.user.id, targetId],
    );
  }
  res.json({ ok: true });
});

router.delete("/me/follows/:type/:id", requireAuth, async (req, res) => {
  const targetId = posInt(req.params.id, "target id");
  const { type } = req.params;
  check(type === "user" || type === "author", "Follow type must be user or author", 400);

  if (type === "user") {
    await req.db.execute(
      "DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?",
      [req.user.id, targetId],
    );
  } else {
    await req.db.execute(
      "DELETE FROM author_follows WHERE user_id = ? AND author_id = ?",
      [req.user.id, targetId],
    );
  }
  res.json({ ok: true });
});

// Collections (private by default)
router.get("/collections", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT c.*,
            (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) AS item_count
     FROM collections c
     WHERE c.user_id = ?
     ORDER BY c.updated_at DESC, c.id DESC`,
    [req.user.id],
  );
  res.json({ items });
});

router.post("/collections", requireAuth, async (req, res) => {
  const title = str(req.body.title, 120, "title");
  const description = optStr(req.body.description, 500);
  const isPublic = req.body.is_public === true;

  const [ins] = await req.db.execute(
    "INSERT INTO collections (user_id, title, description, is_public) VALUES (?, ?, ?, ?)",
    [req.user.id, title, description, isPublic],
  );
  const [[collection]] = await req.db.execute("SELECT * FROM collections WHERE id = ?", [
    ins.insertId,
  ]);
  res.status(201).json({ collection });
});

router.get("/collections/:id", async (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const [[collection]] = await req.db.execute(
    `SELECT c.*, COALESCE(pp.name, 'Reader') AS owner_name
     FROM collections c
     LEFT JOIN public_profiles pp ON pp.id = c.user_id
     WHERE c.id = ?`,
    [colId],
  );
  check(collection, "Collection not found", 404);

  const isOwner = req.user && req.user.id === collection.user_id;
  if (!collection.is_public && !isOwner) {
    check(false, "This collection is private", 403);
  }

  const [books] = await req.db.execute(
    `SELECT cat.*, ci.sort_order, ci.added_at
     FROM collection_items ci
     JOIN catalog cat ON cat.id = ci.book_id
     WHERE ci.collection_id = ?
     ORDER BY ci.sort_order ASC, ci.added_at DESC`,
    [colId],
  );

  res.json({
    collection: { ...collection, is_public: Boolean(collection.is_public), isOwner },
    books,
  });
});

router.patch("/collections/:id", requireAuth, async (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const [[existing]] = await req.db.execute("SELECT * FROM collections WHERE id = ?", [colId]);
  check(existing, "Collection not found", 404);
  check(existing.user_id === req.user.id, "Forbidden", 403);

  const title = req.body.title !== undefined ? str(req.body.title, 120, "title") : existing.title;
  const description =
    req.body.description !== undefined
      ? optStr(req.body.description, 500)
      : existing.description;
  const isPublic =
    req.body.is_public !== undefined
      ? boolVal(req.body.is_public, "is_public")
      : Boolean(existing.is_public);

  await req.db.execute(
    "UPDATE collections SET title = ?, description = ?, is_public = ? WHERE id = ?",
    [title, description, isPublic, colId],
  );
  const [[collection]] = await req.db.execute("SELECT * FROM collections WHERE id = ?", [colId]);
  res.json({ collection: { ...collection, is_public: Boolean(collection.is_public) } });
});

router.delete("/collections/:id", requireAuth, async (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const [[existing]] = await req.db.execute("SELECT * FROM collections WHERE id = ?", [colId]);
  check(existing, "Collection not found", 404);
  check(existing.user_id === req.user.id, "Forbidden", 403);

  await req.db.execute("DELETE FROM collections WHERE id = ?", [colId]);
  res.json({ ok: true });
});

router.put("/collections/:id/books/:bookId", requireAuth, async (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const bookId = posInt(req.params.bookId, "bookId");
  const [[existing]] = await req.db.execute("SELECT user_id FROM collections WHERE id = ?", [
    colId,
  ]);
  check(existing, "Collection not found", 404);
  check(existing.user_id === req.user.id, "Forbidden", 403);

  const [[book]] = await req.db.execute("SELECT id FROM books WHERE id = ?", [bookId]);
  check(book, "Book not found", 404);

  const sortOrder =
    req.body.sort_order !== undefined
      ? Math.trunc(numRange(req.body.sort_order, 0, 100000, "sort_order"))
      : 0;

  await req.db.execute(
    `INSERT INTO collection_items (collection_id, book_id, sort_order)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order)`,
    [colId, bookId, sortOrder],
  );
  res.json({ ok: true });
});

router.delete("/collections/:id/books/:bookId", requireAuth, async (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const bookId = posInt(req.params.bookId, "bookId");
  const [[existing]] = await req.db.execute("SELECT user_id FROM collections WHERE id = ?", [
    colId,
  ]);
  check(existing, "Collection not found", 404);
  check(existing.user_id === req.user.id, "Forbidden", 403);

  await req.db.execute(
    "DELETE FROM collection_items WHERE collection_id = ? AND book_id = ?",
    [colId, bookId],
  );
  res.json({ ok: true });
});

// Personalized Recommendations (falls back to popular/top-rated for cold-start users)
router.get("/me/recommendations", requireAuth, async (req, res) => {
  const uid = req.user.id;
  const [personalized] = await req.db.execute(
    `WITH user_cats AS (
       SELECT bc.category_id, COUNT(*) AS weight
       FROM book_categories bc
       WHERE bc.book_id IN (
         SELECT book_id FROM favorites WHERE user_id = ?
         UNION
         SELECT cp.book_id FROM loans l JOIN copies cp ON cp.id = l.copy_id WHERE l.member_id = ?
       )
       GROUP BY bc.category_id
     ),
     user_authors AS (
       SELECT author_id FROM author_follows WHERE user_id = ?
     ),
     seen_books AS (
       SELECT book_id FROM favorites WHERE user_id = ?
       UNION
       SELECT cp.book_id FROM loans l JOIN copies cp ON cp.id = l.copy_id WHERE l.member_id = ?
     )
     SELECT c.*,
            (
              COALESCE((SELECT SUM(uc.weight) FROM book_categories bc JOIN user_cats uc ON uc.category_id = bc.category_id WHERE bc.book_id = c.id), 0) * 3
              + (SELECT COUNT(*) FROM book_authors ba JOIN user_authors ua ON ua.author_id = ba.author_id WHERE ba.book_id = c.id) * 4
              + c.avg_rating
              + LEAST(c.popularity, 10) * 0.2
            ) AS score
     FROM catalog c
     WHERE c.archived = FALSE
       AND c.id NOT IN (SELECT book_id FROM seen_books)
     ORDER BY score DESC, c.popularity DESC, c.id ASC
     LIMIT 12`,
    [uid, uid, uid, uid, uid],
  );

  const [[hasSignals]] = await req.db.execute(
    `SELECT (
       EXISTS(SELECT 1 FROM favorites WHERE user_id = ?) OR
       EXISTS(SELECT 1 FROM loans WHERE member_id = ?) OR
       EXISTS(SELECT 1 FROM author_follows WHERE user_id = ?)
     ) AS active_signals`,
    [uid, uid, uid],
  );

  res.json({
    strategy: hasSignals.active_signals ? "personalized" : "trending",
    items: personalized,
  });
});

module.exports = router;
