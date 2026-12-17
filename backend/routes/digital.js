const express = require("express");
const { withTx } = require("../db");
const {
  check,
  str,
  optStr,
  nullableStr,
  posInt,
  numRange,
  writeAudit,
} = require("../middleware/validate");
const { requireAuth, requireStaff } = require("../middleware/auth");

const router = express.Router();

// Public digital content inspection
router.get("/editions/:id/chapters", async (req, res) => {
  const editionId = posInt(req.params.id, "edition id");
  const [[edition]] = await req.db.execute(
    `SELECT de.*, b.title AS book_title, b.cover_url, b.cover_color
     FROM digital_editions de
     JOIN books b ON b.id = de.book_id
     WHERE de.id = ?`,
    [editionId],
  );
  check(edition, "Digital edition not found", 404);

  const [chapters] = await req.db.execute(
    `SELECT id, edition_id, chapter_number, title, audio_url, duration_seconds, word_count
     FROM chapters WHERE edition_id = ? ORDER BY chapter_number ASC`,
    [editionId],
  );

  let progressMap = {};
  if (req.user && chapters.length) {
    const [prog] = await req.db.execute(
      `SELECT rp.chapter_id, rp.position_value, rp.progress_percent, rp.completed, rp.updated_at
       FROM reading_progress rp
       JOIN chapters ch ON ch.id = rp.chapter_id
       WHERE rp.user_id = ? AND ch.edition_id = ?`,
      [req.user.id, editionId],
    );
    progressMap = Object.fromEntries(prog.map((p) => [p.chapter_id, p]));
  }

  res.json({
    edition,
    chapters: chapters.map((ch) => ({
      ...ch,
      progress: progressMap[ch.id] || null,
    })),
  });
});

router.get("/chapters/:id/content", async (req, res) => {
  const chapterId = posInt(req.params.id, "chapter id");
  const [[chapter]] = await req.db.execute(
    `SELECT ch.*, de.book_id, de.format, de.narrator, de.language, de.license_info, de.source_url,
            b.title AS book_title, b.cover_url, b.cover_color
     FROM chapters ch
     JOIN digital_editions de ON de.id = ch.edition_id
     JOIN books b ON b.id = de.book_id
     WHERE ch.id = ?`,
    [chapterId],
  );
  check(chapter, "Chapter not found", 404);

  const [siblings] = await req.db.execute(
    `SELECT id, chapter_number, title, audio_url, duration_seconds, word_count
     FROM chapters WHERE edition_id = ? ORDER BY chapter_number ASC`,
    [chapter.edition_id],
  );

  let progress = null;
  if (req.user) {
    const [[row]] = await req.db.execute(
      `SELECT user_id, chapter_id, position_value, progress_percent, completed, updated_at
       FROM reading_progress WHERE user_id = ? AND chapter_id = ?`,
      [req.user.id, chapterId],
    );
    progress = row || null;
  }

  res.json({ chapter, siblings, progress });
});

// Reader progress endpoints (strictly scoped to req.user.id)
router.get("/me/progress", requireAuth, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT rp.chapter_id, rp.position_value, rp.progress_percent, rp.completed, rp.updated_at,
            ch.edition_id, ch.chapter_number, ch.title AS chapter_title, ch.audio_url, ch.duration_seconds,
            de.book_id, de.format, de.narrator,
            b.title AS book_title, b.cover_url, b.cover_color
     FROM reading_progress rp
     JOIN chapters ch ON ch.id = rp.chapter_id
     JOIN digital_editions de ON de.id = ch.edition_id
     JOIN books b ON b.id = de.book_id
     WHERE rp.user_id = ?
     ORDER BY rp.updated_at DESC`,
    [req.user.id],
  );
  res.json({ items });
});

router.get("/me/progress/:chapterId", requireAuth, async (req, res) => {
  const chapterId = posInt(req.params.chapterId, "chapterId");
  const [[progress]] = await req.db.execute(
    `SELECT rp.user_id, rp.chapter_id, rp.position_value, rp.progress_percent, rp.completed, rp.updated_at,
            ch.edition_id, ch.chapter_number, ch.title AS chapter_title, de.book_id, de.format
     FROM reading_progress rp
     JOIN chapters ch ON ch.id = rp.chapter_id
     JOIN digital_editions de ON de.id = ch.edition_id
     WHERE rp.user_id = ? AND rp.chapter_id = ?`,
    [req.user.id, chapterId],
  );
  res.json({ progress: progress || null });
});

router.put("/me/progress/:chapterId", requireAuth, async (req, res) => {
  const chapterId = posInt(req.params.chapterId, "chapterId");
  const positionValue = numRange(req.body.position_value ?? 0, 0, 1000000, "position_value");
  const progressPercent = numRange(req.body.progress_percent ?? 0, 0, 100, "progress_percent");
  const completed = Boolean(req.body.completed) || progressPercent >= 99;

  const [[ch]] = await req.db.execute("SELECT id FROM chapters WHERE id = ?", [chapterId]);
  check(ch, "Chapter not found", 404);

  await req.db.execute(
    `INSERT INTO reading_progress (user_id, chapter_id, position_value, progress_percent, completed)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       position_value = VALUES(position_value),
       progress_percent = VALUES(progress_percent),
       completed = VALUES(completed),
       updated_at = CURRENT_TIMESTAMP`,
    [req.user.id, chapterId, positionValue, Number(progressPercent.toFixed(2)), completed],
  );

  const [[progress]] = await req.db.execute(
    "SELECT user_id, chapter_id, position_value, progress_percent, completed, updated_at FROM reading_progress WHERE user_id = ? AND chapter_id = ?",
    [req.user.id, chapterId],
  );
  res.json({ progress });
});

// Staff Digital Editions & Chapters CRUD
router.get("/editions", requireStaff, async (req, res) => {
  const [items] = await req.db.execute(
    `SELECT de.*, b.title AS book_title,
            (SELECT COUNT(*) FROM chapters ch WHERE ch.edition_id = de.id) AS chapter_count
     FROM digital_editions de
     JOIN books b ON b.id = de.book_id
     ORDER BY b.title ASC, de.format ASC`,
  );
  res.json({ items });
});

router.post("/editions", requireStaff, async (req, res) => {
  const bookId = posInt(req.body.book_id, "book_id");
  const format = req.body.format;
  check(["ebook", "audiobook"].includes(format), "Invalid format", 400);
  const language = optStr(req.body.language, 16) || "en";
  const narrator = nullableStr(req.body.narrator, 120);
  const durationSeconds = Math.trunc(numRange(req.body.duration_seconds ?? 0, 0, 1000000, "duration_seconds"));
  const sourceUrl = nullableStr(req.body.source_url, 255);
  const licenseInfo = optStr(req.body.license_info, 255) || "Open Access";

  const edition = await withTx(req.db, async (conn) => {
    const [[book]] = await conn.execute("SELECT id FROM books WHERE id = ?", [bookId]);
    check(book, "Book not found", 404);
    const [ins] = await conn.execute(
      `INSERT INTO digital_editions (book_id, format, language, narrator, duration_seconds, source_url, license_info)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [bookId, format, language, narrator, durationSeconds, sourceUrl, licenseInfo],
    );
    await writeAudit(conn, req.user.id, "edition_created", "digital_editions", ins.insertId, {
      bookId,
      format,
    });
    const [[row]] = await conn.execute("SELECT * FROM digital_editions WHERE id = ?", [
      ins.insertId,
    ]);
    return row;
  });

  res.status(201).json({ edition });
});

router.patch("/editions/:id", requireStaff, async (req, res) => {
  const editionId = posInt(req.params.id, "edition id");
  const [[existing]] = await req.db.execute("SELECT * FROM digital_editions WHERE id = ?", [
    editionId,
  ]);
  check(existing, "Edition not found", 404);

  const narrator =
    req.body.narrator !== undefined ? nullableStr(req.body.narrator, 120) : existing.narrator;
  const durationSeconds =
    req.body.duration_seconds !== undefined
      ? Math.trunc(numRange(req.body.duration_seconds, 0, 1000000, "duration_seconds"))
      : existing.duration_seconds;
  const sourceUrl =
    req.body.source_url !== undefined ? nullableStr(req.body.source_url, 255) : existing.source_url;
  const licenseInfo =
    req.body.license_info !== undefined ? optStr(req.body.license_info, 255) : existing.license_info;

  await req.db.execute(
    `UPDATE digital_editions
     SET narrator = ?, duration_seconds = ?, source_url = ?, license_info = ?
     WHERE id = ?`,
    [narrator, durationSeconds, sourceUrl, licenseInfo, editionId],
  );
  const [[edition]] = await req.db.execute("SELECT * FROM digital_editions WHERE id = ?", [
    editionId,
  ]);
  res.json({ edition });
});

router.delete("/editions/:id", requireStaff, async (req, res) => {
  const editionId = posInt(req.params.id, "edition id");
  const [del] = await req.db.execute("DELETE FROM digital_editions WHERE id = ?", [editionId]);
  check(del.affectedRows > 0, "Edition not found", 404);
  res.json({ ok: true });
});

async function createChapter(req, res, editionId) {
  const chapterNumber = posInt(req.body.chapter_number, "chapter_number");
  const title = str(req.body.title, 200, "title");
  const contentText = req.body.content_text !== undefined ? optStr(req.body.content_text, 200000) : null;
  const audioUrl = nullableStr(req.body.audio_url, 255);
  const durationSeconds = Math.trunc(
    numRange(req.body.duration_seconds ?? 0, 0, 100000, "duration_seconds"),
  );
  const wordCount = contentText ? contentText.trim().split(/\s+/).filter(Boolean).length : 0;

  const [[ed]] = await req.db.execute("SELECT id FROM digital_editions WHERE id = ?", [editionId]);
  check(ed, "Digital edition not found", 404);

  const [ins] = await req.db.execute(
    `INSERT INTO chapters (edition_id, chapter_number, title, content_text, audio_url, duration_seconds, word_count)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [editionId, chapterNumber, title, contentText, audioUrl, durationSeconds, wordCount],
  );
  const [[chapter]] = await req.db.execute("SELECT * FROM chapters WHERE id = ?", [ins.insertId]);
  res.status(201).json({ chapter });
}

router.post("/editions/:id/chapters", requireStaff, async (req, res) => {
  await createChapter(req, res, posInt(req.params.id, "edition id"));
});

router.post("/chapters", requireStaff, async (req, res) => {
  await createChapter(req, res, posInt(req.body.edition_id, "edition_id"));
});

router.patch("/chapters/:id", requireStaff, async (req, res) => {
  const chapterId = posInt(req.params.id, "chapter id");
  const [[existing]] = await req.db.execute("SELECT * FROM chapters WHERE id = ?", [chapterId]);
  check(existing, "Chapter not found", 404);

  const chapterNumber =
    req.body.chapter_number !== undefined
      ? posInt(req.body.chapter_number, "chapter_number")
      : existing.chapter_number;
  const title = req.body.title !== undefined ? str(req.body.title, 200, "title") : existing.title;
  const contentText =
    req.body.content_text !== undefined ? optStr(req.body.content_text, 200000) : existing.content_text;
  const audioUrl =
    req.body.audio_url !== undefined ? nullableStr(req.body.audio_url, 255) : existing.audio_url;
  const durationSeconds =
    req.body.duration_seconds !== undefined
      ? Math.trunc(numRange(req.body.duration_seconds, 0, 100000, "duration_seconds"))
      : existing.duration_seconds;
  const wordCount = contentText ? contentText.trim().split(/\s+/).filter(Boolean).length : 0;

  await req.db.execute(
    `UPDATE chapters
     SET chapter_number = ?, title = ?, content_text = ?, audio_url = ?, duration_seconds = ?, word_count = ?
     WHERE id = ?`,
    [chapterNumber, title, contentText, audioUrl, durationSeconds, wordCount, chapterId],
  );
  const [[chapter]] = await req.db.execute("SELECT * FROM chapters WHERE id = ?", [chapterId]);
  res.json({ chapter });
});

router.delete("/chapters/:id", requireStaff, async (req, res) => {
  const chapterId = posInt(req.params.id, "chapter id");
  const [del] = await req.db.execute("DELETE FROM chapters WHERE id = ?", [chapterId]);
  check(del.affectedRows > 0, "Chapter not found", 404);
  res.json({ ok: true });
});

module.exports = router;
