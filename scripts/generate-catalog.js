const { writeFileSync, mkdirSync, existsSync, unlinkSync, statSync } = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { CATEGORIES, PUBLISHERS, BOOKS, DIGITAL_CONTENTS } = require("../database/catalog-data");

const ROOT = path.resolve(__dirname, "..");
const COVERS_DIR = path.join(ROOT, "frontend", "public", "covers");
const AUDIO_DIR = path.join(ROOT, "backend", "media", "audio");
const SEED_SQL_PATH = path.join(ROOT, "database", "seed_catalog.sql");
const SOURCES_MD_PATH = path.join(ROOT, "docs", "catalog-sources.md");

function sqlStr(val) {
  if (val === null || val === undefined) return "NULL";
  return (
    "'" +
    String(val)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r") +
    "'"
  );
}

function xmlEsc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function wrapLines(text, maxChars = 18, maxLines = 4) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(3, maxChars - 1)) + "…";
  }
  return lines;
}

function getCoverEmblem(catText, cx, cy) {
  const cat = String(catText || "").toLowerCase();
  if (cat.includes("science") || cat.includes("physics") || cat.includes("fiction")) {
    return `
    <g transform="translate(${cx}, ${cy})" opacity="0.55">
      <circle cx="0" cy="0" r="46" fill="none" stroke="#FFAA33" stroke-opacity="0.35" stroke-width="1" />
      <circle cx="0" cy="0" r="30" fill="none" stroke="#FFD580" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 4" />
      <ellipse cx="0" cy="0" rx="46" ry="16" fill="none" stroke="#FFAA33" stroke-opacity="0.35" stroke-width="1" transform="rotate(-28)" />
      <ellipse cx="0" cy="0" rx="46" ry="16" fill="none" stroke="#FFAA33" stroke-opacity="0.35" stroke-width="1" transform="rotate(28)" />
      <circle cx="0" cy="0" r="5" fill="#FFD580" fill-opacity="0.65" />
    </g>`;
  }
  if (cat.includes("computer") || cat.includes("economics")) {
    return `
    <g transform="translate(${cx}, ${cy})" opacity="0.55">
      <rect x="-34" y="-34" width="68" height="68" fill="none" stroke="#FFAA33" stroke-opacity="0.32" stroke-width="1" transform="rotate(45)" />
      <rect x="-24" y="-24" width="48" height="48" fill="none" stroke="#FFD580" stroke-opacity="0.45" stroke-width="1" />
      <line x1="-44" y1="0" x2="44" y2="0" stroke="#FFAA33" stroke-opacity="0.28" stroke-width="1" />
      <line x1="0" y1="-44" x2="0" y2="44" stroke="#FFAA33" stroke-opacity="0.28" stroke-width="1" />
      <circle cx="0" cy="0" r="6" fill="#FFAA33" fill-opacity="0.45" />
    </g>`;
  }
  if (cat.includes("vietnamese") || cat.includes("art") || cat.includes("classic")) {
    return `
    <g transform="translate(${cx}, ${cy})" opacity="0.58">
      <path d="M -32 34 L -32 -6 A 32 32 0 0 1 32 -6 L 32 34 Z" fill="none" stroke="#FFAA33" stroke-opacity="0.4" stroke-width="1.2" />
      <path d="M -22 34 L -22 -4 A 22 22 0 0 1 22 -4 L 22 34" fill="none" stroke="#FFD580" stroke-opacity="0.3" stroke-width="1" />
      <circle cx="0" cy="-6" r="6" fill="#FFAA33" fill-opacity="0.38" />
    </g>`;
  }
  if (cat.includes("philosophy") || cat.includes("psychology")) {
    return `
    <g transform="translate(${cx}, ${cy})" opacity="0.58">
      <polygon points="0,-40 35,22 -35,22" fill="none" stroke="#FFAA33" stroke-opacity="0.4" stroke-width="1.1" />
      <polygon points="0,34 30,-18 -30,-18" fill="none" stroke="#FFD580" stroke-opacity="0.28" stroke-width="1" />
      <circle cx="0" cy="2" r="5" fill="#FFD580" fill-opacity="0.5" />
    </g>`;
  }
  return `
  <g transform="translate(${cx}, ${cy})" opacity="0.55">
    <circle cx="0" cy="0" r="38" fill="none" stroke="#FFAA33" stroke-opacity="0.35" stroke-width="1.1" />
    <polygon points="0,-32 7,-7 32,0 7,7 0,32 -7,7 -32,0 -7,-7" fill="none" stroke="#FFD580" stroke-opacity="0.45" stroke-width="1" />
    <circle cx="0" cy="0" r="4" fill="#FFD580" fill-opacity="0.6" />
  </g>`;
}

function generateCoverSvg(bookIndex, book) {
  const padded = String(bookIndex).padStart(3, "0");
  const jpgName = `book-${padded}.jpg`;
  const jpgPath = path.join(COVERS_DIR, jpgName);
  if (existsSync(jpgPath) && statSync(jpgPath).size > 10240) {
    return `/covers/${jpgName}`;
  }

  const [title, authors, categories, , published, , , , coverColor] = book;
  const titleLines = wrapLines(title, 15, 4);
  const authorText = authors.slice(0, 2).join(", ") + (authors.length > 2 ? " et al." : "");
  const catText = categories[0] || "Library";
  const fileName = `book-${padded}.svg`;
  const emblem = getCoverEmblem(catText, 200, 392);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
  <defs>
    <linearGradient id="cloth${bookIndex}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${coverColor}" stop-opacity="0.88" />
      <stop offset="48%" stop-color="#1A1714" />
      <stop offset="100%" stop-color="#0D0C0B" />
    </linearGradient>
    <linearGradient id="spine${bookIndex}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.14" />
      <stop offset="35%" stop-color="#000000" stop-opacity="0.35" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0" />
    </linearGradient>
    <radialGradient id="lamp${bookIndex}" cx="50%" cy="28%" r="65%">
      <stop offset="0%" stop-color="#FFAA33" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#FFAA33" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="400" height="600" rx="14" fill="#100F0D" />
  <rect width="400" height="600" rx="14" fill="url(#cloth${bookIndex})" />
  <rect width="400" height="600" rx="14" fill="url(#lamp${bookIndex})" />
  <rect width="26" height="600" rx="6" fill="url(#spine${bookIndex})" />
  <rect x="18" y="18" width="364" height="564" rx="8" fill="none" stroke="#FFAA33" stroke-opacity="0.36" stroke-width="1.2" />
  <rect x="26" y="26" width="348" height="548" rx="5" fill="none" stroke="#FFD580" stroke-opacity="0.18" stroke-width="0.9" />
  <polygon points="26,26 32,26 26,32" fill="#FFAA33" fill-opacity="0.55" />
  <polygon points="374,26 368,26 374,32" fill="#FFAA33" fill-opacity="0.55" />
  <polygon points="26,574 32,574 26,568" fill="#FFAA33" fill-opacity="0.55" />
  <polygon points="374,574 368,574 374,568" fill="#FFAA33" fill-opacity="0.55" />

  <text x="200" y="64" text-anchor="middle" fill="#FFD580" fill-opacity="0.88" font-family="Georgia, serif" font-size="11" letter-spacing="2.8" font-weight="700">${xmlEsc(catText.toUpperCase())}</text>
  <line x1="88" y1="82" x2="312" y2="82" stroke="#FFAA33" stroke-opacity="0.28" stroke-width="1" />

  <g transform="translate(200, 146)">
    ${titleLines
      .map(
        (line, idx) =>
          `<text x="0" y="${idx * 42}" text-anchor="middle" fill="#FAF7F2" font-family="Georgia, serif" font-size="31" font-weight="700">${xmlEsc(line)}</text>`,
      )
      .join("\n    ")}
  </g>

  ${emblem}

  <line x1="88" y1="484" x2="312" y2="484" stroke="#FFAA33" stroke-opacity="0.28" stroke-width="1" />
  <text x="200" y="518" text-anchor="middle" fill="#FAF7F2" fill-opacity="0.92" font-family="system-ui, sans-serif" font-size="15" font-weight="600">${xmlEsc(authorText)}</text>
  <text x="200" y="544" text-anchor="middle" fill="#FFD580" fill-opacity="0.72" font-family="Georgia, serif" font-size="11.5" letter-spacing="2">FOLIO · ${published}</text>
</svg>`;
  writeFileSync(path.join(COVERS_DIR, fileName), svg, "utf8");
  return `/covers/${fileName}`;
}

function generateAudioFile(bookId, chapterNum, narrator, chapterTitle, text) {
  const m4aName = `book-${String(bookId).padStart(3, "0")}-ch${chapterNum}.m4a`;
  const m4aPath = path.join(AUDIO_DIR, m4aName);
  const aiffPath = path.join(AUDIO_DIR, `tmp-${bookId}-${chapterNum}.aiff`);
  const voice = narrator && narrator.startsWith("Daniel") ? "Daniel" : "Samantha";
  // Read chapter title + opening excerpt (~45 words) so audio is authentic, fast, and compact
  const excerpt = text.replace(/\s+/g, " ").split(" ").slice(0, 48).join(" ");
  const spoken = `${chapterTitle}. ${excerpt}`;

  const force = process.argv.includes("--force-audio");
  if (force || !existsSync(m4aPath) || statSync(m4aPath).size < 1024) {
    execFileSync("/usr/bin/say", ["-v", voice, "-r", "185", "-o", aiffPath, spoken], {
      stdio: "pipe",
    });
    execFileSync("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", aiffPath, m4aPath], {
      stdio: "pipe",
    });
    if (existsSync(aiffPath)) unlinkSync(aiffPath);
  }

  let durationSeconds = 18;
  try {
    const info = execFileSync("/usr/bin/afinfo", [m4aPath], { encoding: "utf8" });
    const match = info.match(/estimated duration:\s*([\d.]+)\s*sec/i);
    if (match) {
      durationSeconds = Math.max(1, Math.round(Number(match[1])));
    }
  } catch {
    // keep fallback estimate
  }

  return { audioUrl: `/media/audio/${m4aName}`, durationSeconds };
}

function main() {
  if (BOOKS.length !== 100) {
    throw new Error(`Expected 100 books, got ${BOOKS.length}`);
  }
  if (DIGITAL_CONTENTS.length !== 10) {
    throw new Error(`Expected 10 ebooks, got ${DIGITAL_CONTENTS.length}`);
  }
  const audioCount = DIGITAL_CONTENTS.filter((d) => d.hasAudiobook).length;
  if (audioCount !== 5) {
    throw new Error(`Expected 5 audiobooks, got ${audioCount}`);
  }

  mkdirSync(COVERS_DIR, { recursive: true });
  mkdirSync(AUDIO_DIR, { recursive: true });

  // Deduplicate authors & validate unique titles / ISBNs
  const titleSet = new Set();
  const isbnSet = new Set();
  const authorMap = new Map();
  const categoryMap = new Map();
  const publisherMap = new Map();

  CATEGORIES.forEach((c, idx) => categoryMap.set(c.name, idx + 1));
  PUBLISHERS.forEach((p, idx) => publisherMap.set(p.name, idx + 1));

  const authorsList = [];
  for (const book of BOOKS) {
    const [title, authors, categories, isbn] = book;
    if (titleSet.has(title)) throw new Error(`Duplicate book title: ${title}`);
    titleSet.add(title);
    if (isbn) {
      if (isbnSet.has(isbn)) throw new Error(`Duplicate ISBN: ${isbn}`);
      isbnSet.add(isbn);
    }
    for (const a of authors) {
      if (!authorMap.has(a)) {
        authorMap.set(a, authorsList.length + 1);
        authorsList.push(a);
      }
    }
    for (const c of categories) {
      if (!categoryMap.has(c)) throw new Error(`Unknown category: ${c}`);
    }
  }

  const sql = [];
  sql.push("-- Generated by scripts/generate-catalog.js");
  sql.push("-- 100 real distinct books, 10 multi-chapter ebooks, 5 multi-chapter audiobooks.");
  sql.push("");

  sql.push("INSERT INTO categories (id, name, slug, description) VALUES");
  sql.push(
    CATEGORIES.map(
      (c, i) => `  (${i + 1}, ${sqlStr(c.name)}, ${sqlStr(c.slug)}, ${sqlStr(c.description)})`,
    ).join(",\n") + ";",
  );
  sql.push("");

  sql.push("INSERT INTO publishers (id, name, country, website) VALUES");
  sql.push(
    PUBLISHERS.map(
      (p, i) => `  (${i + 1}, ${sqlStr(p.name)}, ${sqlStr(p.country)}, ${sqlStr(p.website)})`,
    ).join(",\n") + ";",
  );
  sql.push("");

  sql.push("INSERT INTO authors (id, name, bio, nationality) VALUES");
  sql.push(
    authorsList
      .map(
        (name, i) =>
          `  (${i + 1}, ${sqlStr(name)}, ${sqlStr(`Author represented in the Folio curated catalog (${name}).`)}, '')`,
      )
      .join(",\n") + ";",
  );
  sql.push("");

  const bookRows = [];
  const bookAuthorRows = [];
  const bookCategoryRows = [];
  const copyRows = [];
  const digitalByTitle = new Map(DIGITAL_CONTENTS.map((d) => [d.bookTitle, d]));
  const bookIdByTitle = new Map();

  let copySeq = 1;
  BOOKS.forEach((book, idx) => {
    const bookId = idx + 1;
    const [
      title,
      authors,
      categories,
      isbn,
      published,
      language,
      pages,
      publisherName,
      coverColor,
      copiesCount,
      replacementCost,
      description,
      sourceAttribution,
    ] = book;

    bookIdByTitle.set(title, bookId);
    const coverUrl = generateCoverSvg(bookId, book);
    const publisherId = publisherMap.get(publisherName) || null;

    bookRows.push(
      `  (${bookId}, ${sqlStr(title)}, '', ${sqlStr(isbn)}, ${published}, ${sqlStr(language)}, ${pages}, ${publisherId}, ${sqlStr(description)}, ${sqlStr(coverUrl)}, ${sqlStr(coverColor)}, ${replacementCost.toFixed(2)}, ${sqlStr(sourceAttribution)}, FALSE)`,
    );

    authors.forEach((a) => {
      bookAuthorRows.push(`  (${bookId}, ${authorMap.get(a)})`);
    });

    categories.forEach((c, cIdx) => {
      bookCategoryRows.push(`  (${bookId}, ${categoryMap.get(c)}, ${cIdx === 0 ? "TRUE" : "FALSE"})`);
    });

    const shelfPrefix = String.fromCharCode(65 + (idx % 6)) + String((idx % 4) + 1);
    for (let k = 1; k <= copiesCount; k++) {
      const barcode = `FOL-${String(bookId).padStart(4, "0")}-${String(k).padStart(2, "0")}`;
      const shelf = `${shelfPrefix}-${String((copySeq % 24) + 1).padStart(2, "0")}`;
      copyRows.push(`  (${copySeq}, ${bookId}, ${sqlStr(barcode)}, ${sqlStr(shelf)}, 'available')`);
      copySeq++;
    }
  });

  sql.push(
    "INSERT INTO books (id, title, subtitle, isbn, published, language, pages, publisher_id, description, cover_url, cover_color, replacement_cost, source_attribution, archived) VALUES",
  );
  sql.push(bookRows.join(",\n") + ";");
  sql.push("");

  sql.push("INSERT INTO book_authors (book_id, author_id) VALUES");
  sql.push(bookAuthorRows.join(",\n") + ";");
  sql.push("");

  sql.push("INSERT INTO book_categories (book_id, category_id, is_primary) VALUES");
  sql.push(bookCategoryRows.join(",\n") + ";");
  sql.push("");

  sql.push("INSERT INTO copies (id, book_id, barcode, shelf_location, status) VALUES");
  sql.push(copyRows.join(",\n") + ";");
  sql.push("");

  const editionRows = [];
  const chapterRows = [];
  let editionId = 1;
  let chapterId = 1;

  for (const item of DIGITAL_CONTENTS) {
    const bookId = bookIdByTitle.get(item.bookTitle);
    if (!bookId) throw new Error(`Digital content book not found: ${item.bookTitle}`);

    // Ebook edition
    const ebookEdId = editionId++;
    editionRows.push(
      `  (${ebookEdId}, ${bookId}, 'ebook', 'en', NULL, 0, ${sqlStr(item.sourceUrl)}, ${sqlStr(item.licenseInfo)})`,
    );
    item.chapters.forEach((ch, chIdx) => {
      const wc = ch.text.trim().split(/\s+/).length;
      chapterRows.push(
        `  (${chapterId++}, ${ebookEdId}, ${chIdx + 1}, ${sqlStr(ch.title)}, ${sqlStr(ch.text)}, NULL, 0, ${wc})`,
      );
    });

    // Audiobook edition (for 5 titles)
    if (item.hasAudiobook) {
      const audioEdId = editionId++;
      let totalDur = 0;
      const generatedChs = item.chapters.map((ch, chIdx) => {
        const res = generateAudioFile(bookId, chIdx + 1, item.narrator, ch.title, ch.text);
        totalDur += res.durationSeconds;
        return { ch, res, num: chIdx + 1 };
      });
      editionRows.push(
        `  (${audioEdId}, ${bookId}, 'audiobook', 'en', ${sqlStr(item.narrator)}, ${totalDur}, ${sqlStr(item.sourceUrl)}, ${sqlStr(`${item.licenseInfo} · Local AAC audio narration`)})`,
      );
      for (const g of generatedChs) {
        const wc = g.ch.text.trim().split(/\s+/).length;
        chapterRows.push(
          `  (${chapterId++}, ${audioEdId}, ${g.num}, ${sqlStr(g.ch.title)}, ${sqlStr(g.ch.text)}, ${sqlStr(g.res.audioUrl)}, ${g.res.durationSeconds}, ${wc})`,
        );
      }
    }
  }

  sql.push(
    "INSERT INTO digital_editions (id, book_id, format, language, narrator, duration_seconds, source_url, license_info) VALUES",
  );
  sql.push(editionRows.join(",\n") + ";");
  sql.push("");

  sql.push(
    "INSERT INTO chapters (id, edition_id, chapter_number, title, content_text, audio_url, duration_seconds, word_count) VALUES",
  );
  sql.push(chapterRows.join(",\n") + ";");
  sql.push("");

  writeFileSync(SEED_SQL_PATH, sql.join("\n"), "utf8");

  // Generate docs/catalog-sources.md
  const srcLines = [
    "# Folio Catalog Sources & License Attribution",
    "",
    `- **Distinct titles:** ${BOOKS.length}`,
    `- **Ebook editions:** ${DIGITAL_CONTENTS.length} (Project Gutenberg Public Domain)`,
    `- **Audiobook editions:** ${audioCount} (Public Domain texts narrated locally into AAC \`.m4a\` via macOS speech synthesis for offline-reliable demo)`,
    `- **Triple-format titles (Print + Ebook + Audiobook):** ${audioCount} (flagship: *Pride and Prejudice*)`,
    `- **Editorial covers:** ${BOOKS.length} local fine-press covers stored in \`frontend/public/covers/\` (5 bespoke illustrated \`.jpg\` editions + 95 fine-press \`.svg\` editions, zero external CDN dependency)`,
    "",
    "## Digital Editions (10 Ebooks & 5 Audiobooks)",
    "",
    "| Book ID | Title | Author(s) | Formats | Source URL | License |",
    "|---|---|---|---|---|---|",
  ];

  for (const item of DIGITAL_CONTENTS) {
    const bId = bookIdByTitle.get(item.bookTitle);
    const b = BOOKS[bId - 1];
    const formats = item.hasAudiobook ? "Print, Ebook, Audiobook" : "Print, Ebook";
    srcLines.push(
      `| ${bId} | ${item.bookTitle} | ${b[1].join(", ")} | ${formats} | ${item.sourceUrl} | ${item.licenseInfo} |`,
    );
  }

  srcLines.push("", "## Full 100-Book Catalog Inventory", "");
  srcLines.push("| ID | Title | Authors | Categories | ISBN | Year | Copies | Source |");
  srcLines.push("|---|---|---|---|---|---|---|---|");
  BOOKS.forEach((b, i) => {
    const d = digitalByTitle.get(b[0]);
    const fmtNote = d ? (d.hasAudiobook ? " [Print+Ebook+Audio]" : " [Print+Ebook]") : " [Print]";
    srcLines.push(
      `| ${i + 1} | ${b[0]}${fmtNote} | ${b[1].join(", ")} | ${b[2].join(", ")} | ${b[3] || "Pre-ISBN (NULL)"} | ${b[4]} | ${b[9]} | ${b[12]} |`,
    );
  });

  writeFileSync(SOURCES_MD_PATH, srcLines.join("\n") + "\n", "utf8");

  console.log(
    `Generated: ${BOOKS.length} books, ${copySeq - 1} copies, ${DIGITAL_CONTENTS.length} ebooks, ${audioCount} audiobooks (${editionId - 1} digital editions, ${chapterId - 1} chapters).`,
  );
}

main();
