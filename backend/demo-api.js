const express = require("express");
const helmet = require("helmet");
const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const { CATEGORIES, PUBLISHERS, BOOKS, DIGITAL_CONTENTS } = require("../database/catalog-data");

const DEMO_SECRET = process.env.DEMO_SESSION_SECRET || "folio-vercel-preview-hmac-key";
const DEMO_PASSWORD = process.env.DEMO_ACCOUNT_PASSWORD || "FolioDemo2026!";

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function check(cond, msg, status = 400) {
  if (!cond) throw new ApiError(status, msg);
}

function posInt(val, label = "id") {
  const n = Number(val);
  check(Number.isSafeInteger(n) && n > 0, `Invalid ${label}`, 400);
  return n;
}

function str(val, max = 255, label = "field") {
  check(typeof val === "string", `Invalid ${label}`, 400);
  const t = val.trim();
  check(t.length > 0 && t.length <= max, `Invalid ${label} length`, 400);
  return t;
}

function optStr(val, max = 2000) {
  if (val === undefined || val === null) return "";
  check(typeof val === "string" && val.length <= max, "Invalid string field", 400);
  return val.trim();
}

function emailStr(val) {
  const s = str(val, 190, "email").toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), "Invalid email address", 400);
  return s;
}

function slugify(text) {
  return (
    String(text || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 110) || "category"
  );
}

function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== "string") return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", DEMO_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifySession(token) {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", DEMO_SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!data || !data.uid || Date.now() > Number(data.exp || 0)) return null;
    return data;
  } catch {
    return null;
  }
}

function isoDate(daysOffset = 0) {
  const d = new Date(Date.now() + daysOffset * 86400_000);
  return d.toISOString().slice(0, 10);
}

function isoTs(daysOffset = 0) {
  return new Date(Date.now() + daysOffset * 86400_000).toISOString().slice(0, 19).replace("T", " ");
}

function buildDemoStore() {
  const FLAGSHIP_JPG = new Set([1, 3, 4, 5, 6]);
  const categories = CATEGORIES.map((c, idx) => ({ id: idx + 1, ...c }));
  const publishers = PUBLISHERS.map((p, idx) => ({ id: idx + 1, ...p }));
  const categoryByName = new Map(categories.map((c) => [c.name, c]));
  const publisherByName = new Map(publishers.map((p) => [p.name, p]));

  const authors = [];
  const authorByName = new Map();
  const getAuthorId = (name) => {
    if (!authorByName.has(name)) {
      const a = {
        id: authors.length + 1,
        name,
        bio: `Author represented in the Folio curated catalog (${name}).`,
        birth_year: null,
        nationality: "",
        avatar_url: null,
      };
      authors.push(a);
      authorByName.set(name, a.id);
    }
    return authorByName.get(name);
  };

  const books = [];
  const bookAuthors = [];
  const bookCategories = [];
  const copies = [];
  const bookByTitle = new Map();
  let copySeq = 1;

  BOOKS.forEach((entry, idx) => {
    const id = idx + 1;
    const [
      title,
      authorNames,
      categoryNames,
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
    ] = entry;
    const padded = String(id).padStart(3, "0");
    const cover_url = FLAGSHIP_JPG.has(id) ? `/covers/book-${padded}.jpg` : `/covers/book-${padded}.svg`;
    const pub = publisherByName.get(publisherName) || null;
    const book = {
      id,
      title,
      subtitle: "",
      isbn: isbn || null,
      published,
      language,
      pages,
      publisher_id: pub ? pub.id : null,
      publisher: pub ? pub.name : "",
      description,
      cover_url,
      cover_color: coverColor,
      replacement_cost: Number(replacementCost),
      source_attribution: sourceAttribution,
      archived: false,
      created_at: isoTs(-30 + Math.floor(id / 5)),
    };
    books.push(book);
    bookByTitle.set(title, book);

    for (const aName of authorNames) {
      bookAuthors.push({ book_id: id, author_id: getAuthorId(aName) });
    }
    categoryNames.forEach((cName, cIdx) => {
      const cat = categoryByName.get(cName);
      if (cat) bookCategories.push({ book_id: id, category_id: cat.id, is_primary: cIdx === 0 });
    });

    const shelfPrefix = String.fromCharCode(65 + (idx % 6)) + String((idx % 4) + 1);
    for (let k = 1; k <= copiesCount; k++) {
      copies.push({
        id: copySeq,
        book_id: id,
        barcode: `FOL-${String(id).padStart(4, "0")}-${String(k).padStart(2, "0")}`,
        shelf_location: `${shelfPrefix}-${String((copySeq % 24) + 1).padStart(2, "0")}`,
        status: "available",
      });
      copySeq++;
    }
  });

  const editions = [];
  const chapters = [];
  let edSeq = 1;
  let chSeq = 1;
  for (const item of DIGITAL_CONTENTS) {
    const book = bookByTitle.get(item.bookTitle);
    if (!book) continue;
    const ebookId = edSeq++;
    editions.push({
      id: ebookId,
      book_id: book.id,
      format: "ebook",
      language: "en",
      narrator: null,
      duration_seconds: 0,
      source_url: item.sourceUrl,
      license_info: item.licenseInfo,
    });
    item.chapters.forEach((ch, chIdx) => {
      chapters.push({
        id: chSeq++,
        edition_id: ebookId,
        chapter_number: chIdx + 1,
        title: ch.title,
        content_text: ch.text,
        audio_url: null,
        duration_seconds: 0,
        word_count: ch.text.trim().split(/\s+/).length,
      });
    });

    if (item.hasAudiobook) {
      const audioId = edSeq++;
      const totalDur = item.chapters.length * 15;
      editions.push({
        id: audioId,
        book_id: book.id,
        format: "audiobook",
        language: "en",
        narrator: item.narrator,
        duration_seconds: totalDur,
        source_url: item.sourceUrl,
        license_info: `${item.licenseInfo} · Local AAC audio narration`,
      });
      const bPad = String(book.id).padStart(3, "0");
      item.chapters.forEach((ch, chIdx) => {
        chapters.push({
          id: chSeq++,
          edition_id: audioId,
          chapter_number: chIdx + 1,
          title: ch.title,
          content_text: ch.text,
          audio_url: `/media/audio/book-${bPad}-ch${chIdx + 1}.m4a`,
          duration_seconds: 15,
          word_count: ch.text.trim().split(/\s+/).length,
        });
      });
    }
  }

  const users = [
    {
      id: 1,
      name: "Administrator",
      email: "admin@folio.local",
      password: DEMO_PASSWORD,
      role: "admin",
      active: true,
      bio: "Folio library system administrator.",
      avatar_url: null,
      preferred_lang: "en",
      profile_public: false,
      phone: null,
      created_at: isoTs(-60),
    },
    {
      id: 2,
      name: "Minh Thu (Librarian)",
      email: "librarian@folio.local",
      password: DEMO_PASSWORD,
      role: "librarian",
      active: true,
      bio: "Head librarian managing Folio print & digital catalog.",
      avatar_url: null,
      preferred_lang: "vi",
      profile_public: true,
      phone: null,
      created_at: isoTs(-55),
    },
    {
      id: 3,
      name: "An Nguyen (Reader)",
      email: "reader@folio.local",
      password: DEMO_PASSWORD,
      role: "member",
      active: true,
      bio: "Avid reader of classic literature, science, and philosophy.",
      avatar_url: null,
      preferred_lang: "vi",
      profile_public: true,
      phone: null,
      created_at: isoTs(-45),
    },
  ];

  // Sample reviews so "Popular / Phổ biến" shows authentic scores
  const reviews = [
    { id: 1, user_id: 3, book_id: 1, rating: 5, body: "Bản đọc song hành Ebook và Audiobook rất mượt.", created_at: isoTs(-10), updated_at: isoTs(-10) },
    { id: 2, user_id: 2, book_id: 2, rating: 5, body: "Cosmos luôn truyền cảm hứng khám phá khoa học.", created_at: isoTs(-9), updated_at: isoTs(-9) },
    { id: 3, user_id: 3, book_id: 5, rating: 5, body: "A Study in Scarlet bản sách nói nghe rất cuốn.", created_at: isoTs(-8), updated_at: isoTs(-8) },
    { id: 4, user_id: 3, book_id: 4, rating: 5, body: "Alice's Adventures in Wonderland — cổ điển vượt thời gian.", created_at: isoTs(-7), updated_at: isoTs(-7) },
    { id: 5, user_id: 2, book_id: 3, rating: 5, body: "Binh pháp Tôn Tử ngắn gọn mà sâu sắc.", created_at: isoTs(-6), updated_at: isoTs(-6) },
    { id: 6, user_id: 3, book_id: 6, rating: 4, body: "The Time Machine giữ nhịp kể chuyện rất tốt.", created_at: isoTs(-5), updated_at: isoTs(-5) },
  ];

  // Sample circulation history + 1 active loan for Staff Reports & Reader Library preview
  const copy1Book2 = copies.find((c) => c.book_id === 2);
  const copy1Book3 = copies.find((c) => c.book_id === 3);
  const copy1Book5 = copies.find((c) => c.book_id === 5);
  const copy1Book7 = copies.find((c) => c.book_id === 7);
  const copy1Book1 = copies.find((c) => c.book_id === 1);

  const loans = [
    { id: 1, copy_id: copy1Book2.id, member_id: 3, staff_id: 2, borrowed: isoDate(-42), due: isoDate(-28), returned: isoDate(-30), status: "returned", renewal_count: 0 },
    { id: 2, copy_id: copy1Book3.id, member_id: 3, staff_id: 2, borrowed: isoDate(-35), due: isoDate(-21), returned: isoDate(-22), status: "returned", renewal_count: 0 },
    { id: 3, copy_id: copy1Book5.id, member_id: 3, staff_id: 2, borrowed: isoDate(-18), due: isoDate(-4), returned: isoDate(-6), status: "returned", renewal_count: 0 },
    { id: 4, copy_id: copy1Book7.id, member_id: 3, staff_id: 2, borrowed: isoDate(-12), due: isoDate(2), returned: isoDate(-3), status: "returned", renewal_count: 0 },
    { id: 5, copy_id: copy1Book1.id, member_id: 3, staff_id: 2, borrowed: isoDate(-4), due: isoDate(10), returned: null, status: "open", renewal_count: 0 },
  ];

  const policies = [
    { policy_key: "fine_per_day_vnd", policy_value: "2000", description: "Overdue fine per late day in VND", updated_at: isoTs(-30) },
    { policy_key: "loan_days", policy_value: "14", description: "Default print loan duration in days", updated_at: isoTs(-30) },
    { policy_key: "max_active_loans", policy_value: "5", description: "Maximum concurrent open print loans per member", updated_at: isoTs(-30) },
    { policy_key: "max_renewals", policy_value: "1", description: "Maximum renewals permitted per open loan", updated_at: isoTs(-30) },
    { policy_key: "renewal_days", policy_value: "7", description: "Extension days added per successful renewal", updated_at: isoTs(-30) },
  ];

  return {
    categories,
    publishers,
    authors,
    books,
    bookAuthors,
    bookCategories,
    copies,
    editions,
    chapters,
    users,
    reviews,
    loans,
    reservations: [],
    fines: [],
    notifications: [
      { id: 1, user_id: 3, kind: "info", title: "Chào mừng tới Folio", message: "Khám phá 100 đầu sách, 10 Ebook và 5 Sách nói.", is_read: false, created_at: isoTs(-1) },
    ],
    favorites: [{ user_id: 3, book_id: 1, created_at: isoTs(-4) }, { user_id: 3, book_id: 5, created_at: isoTs(-2) }],
    collections: [
      { id: 1, user_id: 3, title: "Sách cuối tuần", description: "Những cuốn kinh điển đọc chậm và nghe audio.", is_public: true, created_at: isoTs(-12), updated_at: isoTs(-2) },
    ],
    collectionItems: [
      { collection_id: 1, book_id: 1, sort_order: 1, added_at: isoTs(-2) },
      { collection_id: 1, book_id: 5, sort_order: 2, added_at: isoTs(-2) },
    ],
    userFollows: [],
    authorFollows: [],
    progress: [
      { user_id: 3, chapter_id: chapters.find((c) => c.edition_id === editions.find((e) => e.book_id === 5 && e.format === "ebook")?.id)?.id || 1, position_value: 2, progress_percent: 38.5, completed: false, updated_at: isoTs(0) },
    ],
    policies,
    auditLogs: [
      { id: 1, actor_id: 2, action: "loan_checkout", entity_type: "loans", entity_id: "5", details: { copyId: copy1Book1.id, memberId: 3 }, created_at: isoTs(-4) },
    ],
    nextIds: {
      book: books.length + 1,
      copy: copies.length + 1,
      loan: loans.length + 1,
      reservation: 1,
      fine: 1,
      review: reviews.length + 1,
      collection: 2,
      user: users.length + 1,
      author: authors.length + 1,
      category: categories.length + 1,
      publisher: publishers.length + 1,
      audit: 2,
    },
  };
}

const store = buildDemoStore();

function catalogRow(book) {
  const bAuthors = store.bookAuthors
    .filter((ba) => ba.book_id === book.id)
    .map((ba) => store.authors.find((a) => a.id === ba.author_id)?.name)
    .filter(Boolean)
    .sort();
  const bCats = store.bookCategories
    .filter((bc) => bc.book_id === book.id)
    .map((bc) => ({
      cat: store.categories.find((c) => c.id === bc.category_id),
      is_primary: bc.is_primary,
    }))
    .filter((x) => x.cat)
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.cat.name.localeCompare(b.cat.name));

  const bookCopies = store.copies.filter((c) => c.book_id === book.id && c.status !== "retired");
  const openCopyIds = new Set(store.loans.filter((l) => !l.returned && l.status === "open").map((l) => l.copy_id));
  const availCopies = bookCopies.filter((c) => c.status === "available" && !openCopyIds.has(c.id));
  const copyIds = new Set(store.copies.filter((c) => c.book_id === book.id).map((c) => c.id));
  const popularity = store.loans.filter((l) => copyIds.has(l.copy_id)).length;
  const bookEds = store.editions.filter((e) => e.book_id === book.id);
  const ebookEd = bookEds.find((e) => e.format === "ebook") || null;
  const audioEd = bookEds.find((e) => e.format === "audiobook") || null;
  const bookReviews = store.reviews.filter((r) => r.book_id === book.id);
  const avgRating = bookReviews.length
    ? Number((bookReviews.reduce((s, r) => s + r.rating, 0) / bookReviews.length).toFixed(2))
    : 0;

  return {
    ...book,
    archived: Boolean(book.archived),
    category: bCats[0]?.cat?.name || "Uncategorized",
    categories: bCats.map((x) => x.cat.name).join(", "),
    authors: bAuthors.join(", "),
    total: bookCopies.length,
    available: availCopies.length,
    popularity,
    has_print: bookCopies.length > 0 ? 1 : 0,
    has_ebook: ebookEd ? 1 : 0,
    has_audiobook: audioEd ? 1 : 0,
    ebook_edition_id: ebookEd ? ebookEd.id : null,
    audiobook_edition_id: audioEd ? audioEd.id : null,
    avg_rating: avgRating,
    review_count: bookReviews.length,
  };
}

function attachUser(req, _res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const claims = verifySession(cookies.sid);
  req.user = null;
  if (claims) {
    const u = store.users.find((x) => x.id === Number(claims.uid) && x.active);
    if (u) {
      req.user = { id: u.id, name: u.name, email: u.email, role: u.role, active: true };
    } else {
      req.user = {
        id: Number(claims.uid),
        name: claims.name,
        email: claims.email,
        role: claims.role || "member",
        active: true,
      };
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  next();
}

function requireStaff(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (req.user.role !== "librarian" && req.user.role !== "admin") {
    return res.status(403).json({ error: "Staff access required" });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}

function setSessionCookie(res, user) {
  const token = signSession({
    uid: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    exp: Date.now() + 8 * 60 * 60 * 1000,
  });
  res.cookie("sid", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(process.env.VERCEL || process.env.COOKIE_SECURE === "true"),
    maxAge: 8 * 60 * 60 * 1000,
  });
}

function audit(actorId, action, entityType, entityId, details = {}) {
  store.auditLogs.unshift({
    id: store.nextIds.audit++,
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_id: String(entityId),
    details,
    created_at: isoTs(0),
  });
}

const app = express();
app.use(
  helmet({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:"],
        mediaSrc: ["'self'"],
        connectSrc: ["'self'"],
        "upgrade-insecure-requests": null,
      },
    },
  }),
);
app.use(express.json({ limit: "256kb" }));
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use("/api", attachUser);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "folio-api", mode: "vercel-demo" });
});

// Auth endpoints
app.post("/api/register", (req, res) => {
  const { name, email, password, preferred_lang, phone, role } = req.body || {};
  check(role === undefined || role === "member", "Cannot self-register with an elevated role", 403);
  const cleanName = str(name, 120, "name");
  const cleanEmail = emailStr(email);
  const cleanPassword = str(password, 128, "password");
  check(cleanPassword.length >= 12, "Use at least 12 characters for password", 400);
  check(!store.users.some((u) => u.email === cleanEmail), "Email is already registered", 409);

  const user = {
    id: store.nextIds.user++,
    name: cleanName,
    email: cleanEmail,
    password: cleanPassword,
    role: "member",
    active: true,
    bio: "",
    avatar_url: null,
    preferred_lang: preferred_lang === "en" ? "en" : "vi",
    profile_public: false,
    phone: optStr(phone, 32) || null,
    created_at: isoTs(0),
  };
  store.users.push(user);
  audit(user.id, "user_registered", "users", user.id, { role: "member" });
  setSessionCookie(res, user);
  const { password: _p, ...safe } = user;
  res.status(201).json({ user: safe });
});

app.post("/api/login", (req, res) => {
  const cleanEmail = emailStr(req.body?.email);
  const rawPassword = req.body?.password;
  check(typeof rawPassword === "string" && rawPassword.length > 0 && rawPassword.length <= 128, "Invalid password", 400);
  const user = store.users.find((u) => u.email === cleanEmail && u.active);
  check(user && user.password === rawPassword, "Invalid credentials", 401);
  setSessionCookie(res, user);
  const { password: _p, ...safe } = user;
  res.json({ user: safe });
});

app.post("/api/logout", (_req, res) => {
  res.clearCookie("sid");
  res.json({ ok: true });
});

app.post("/api/password/forgot", (req, res) => {
  emailStr(req.body?.email);
  res.json({
    message: "If an account exists for that email, a password reset link has been sent.",
    previewToken: randomBytes(16).toString("hex"),
  });
});

app.post("/api/password/reset", (req, res) => {
  str(req.body?.token, 128, "token");
  const newPass = str(req.body?.password, 128, "password");
  check(newPass.length >= 12, "Use at least 12 characters for password", 400);
  res.clearCookie("sid");
  res.json({ message: "Password updated. Please sign in with your new password." });
});

app.get("/api/me", requireAuth, (req, res) => {
  const u = store.users.find((x) => x.id === req.user.id) || req.user;
  const activeLoans = store.loans.filter((l) => l.member_id === u.id && !l.returned && l.status === "open").length;
  const activeRes = store.reservations.filter((r) => r.member_id === u.id).length;
  const unpaidFines = store.fines.filter((f) => f.member_id === u.id && f.status === "unpaid").reduce((s, f) => s + Number(f.amount), 0);
  const unreadNotifs = store.notifications.filter((n) => n.user_id === u.id && !n.is_read).length;
  res.json({
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      active: Boolean(u.active ?? true),
      bio: u.bio || "",
      avatar_url: u.avatar_url || null,
      preferred_lang: u.preferred_lang || "vi",
      profile_public: Boolean(u.profile_public),
      phone: u.phone || null,
      created_at: u.created_at || isoTs(-1),
    },
    counts: {
      active_loans: activeLoans,
      active_reservations: activeRes,
      unpaid_fines_vnd: unpaidFines,
      unread_notifications: unreadNotifs,
    },
  });
});

// Public catalog
app.get("/api/books", (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 24) || 24));
  const includeArchived = req.query.includeArchived === "true" && req.user && req.user.role !== "member";

  let list = store.books
    .filter((b) => includeArchived || !b.archived)
    .map(catalogRow);

  if (typeof req.query.q === "string" && req.query.q.trim()) {
    const q = req.query.q.trim().toLowerCase();
    list = list.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.authors.toLowerCase().includes(q) ||
        (b.isbn && b.isbn.toLowerCase().includes(q)) ||
        b.categories.toLowerCase().includes(q),
    );
  }
  if (req.query.format) {
    if (req.query.format === "print") list = list.filter((b) => b.has_print);
    else if (req.query.format === "ebook") list = list.filter((b) => b.has_ebook);
    else if (req.query.format === "audiobook") list = list.filter((b) => b.has_audiobook);
    else check(false, "Invalid format filter", 400);
  }
  if (typeof req.query.category === "string" && req.query.category.trim()) {
    const catQ = req.query.category.trim();
    const catObj = store.categories.find((c) => c.slug === catQ || c.name === catQ);
    if (!catObj) list = [];
    else {
      const bookIds = new Set(store.bookCategories.filter((bc) => bc.category_id === catObj.id).map((bc) => bc.book_id));
      list = list.filter((b) => bookIds.has(b.id));
    }
  }
  if (req.query.authorId) {
    const authorId = posInt(req.query.authorId, "authorId");
    const bookIds = new Set(store.bookAuthors.filter((ba) => ba.author_id === authorId).map((ba) => ba.book_id));
    list = list.filter((b) => bookIds.has(b.id));
  }
  if (req.query.publisherId) {
    const pubId = posInt(req.query.publisherId, "publisherId");
    list = list.filter((b) => b.publisher_id === pubId);
  }
  if (req.query.availableOnly === "true") {
    list = list.filter((b) => b.available > 0);
  }

  const sort = req.query.sort || "title";
  list.sort((a, b) => {
    if (sort === "newest") return (b.published - a.published) || (b.id - a.id);
    if (sort === "popular") return (b.popularity - a.popularity) || (b.avg_rating - a.avg_rating) || a.title.localeCompare(b.title);
    if (sort === "rating") return (b.avg_rating - a.avg_rating) || (b.review_count - a.review_count) || a.title.localeCompare(b.title);
    if (sort === "available") return (b.available - a.available) || a.title.localeCompare(b.title);
    if (sort === "recent") return b.id - a.id;
    return a.title.localeCompare(b.title) || (a.id - b.id);
  });

  const total = list.length;
  const start = (page - 1) * limit;
  const items = list.slice(start, start + limit);
  res.json({
    items,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

app.get("/api/books/:id", (req, res) => {
  const bookId = posInt(req.params.id, "book id");
  const rawBook = store.books.find((b) => b.id === bookId);
  check(rawBook, "Book not found", 404);
  const book = catalogRow(rawBook);

  const authors = store.bookAuthors
    .filter((ba) => ba.book_id === bookId)
    .map((ba) => store.authors.find((a) => a.id === ba.author_id))
    .filter(Boolean);
  const categories = store.bookCategories
    .filter((bc) => bc.book_id === bookId)
    .map((bc) => {
      const cat = store.categories.find((c) => c.id === bc.category_id);
      return cat ? { ...cat, is_primary: bc.is_primary } : null;
    })
    .filter(Boolean);

  const openCopyIds = new Set(store.loans.filter((l) => !l.returned && l.status === "open").map((l) => l.copy_id));
  const copies = store.copies
    .filter((c) => c.book_id === bookId)
    .map((c) => ({ ...c, is_available: c.status === "available" && !openCopyIds.has(c.id) ? 1 : 0 }));

  const editions = store.editions
    .filter((e) => e.book_id === bookId)
    .map((e) => ({
      ...e,
      chapters: store.chapters
        .filter((ch) => ch.edition_id === e.id)
        .map(({ content_text: _ct, ...meta }) => meta),
    }));

  const reviews = store.reviews
    .filter((r) => r.book_id === bookId)
    .map((r) => {
      const u = store.users.find((x) => x.id === r.user_id);
      return { ...r, reviewer_name: u && u.profile_public ? u.name : "Reader" };
    });

  const catIds = new Set(categories.map((c) => c.id));
  const relatedIds = new Set(
    store.bookCategories.filter((bc) => bc.book_id !== bookId && catIds.has(bc.category_id)).map((bc) => bc.book_id),
  );
  const related = store.books
    .filter((b) => relatedIds.has(b.id) && !b.archived)
    .slice(0, 6)
    .map(catalogRow);

  let userState = null;
  if (req.user) {
    const isFavorite = store.favorites.some((f) => f.user_id === req.user.id && f.book_id === bookId);
    const reservation = store.reservations.find((r) => r.book_id === bookId && r.member_id === req.user.id) || null;
    const bookCopyIds = new Set(copies.map((c) => c.id));
    const openLoan = store.loans.find((l) => bookCopyIds.has(l.copy_id) && l.member_id === req.user.id && !l.returned && l.status === "open") || null;
    userState = { isFavorite, reservation, openLoan };
  }

  res.json({ book, authors, categories, copies, editions, reviews, related, userState });
});

app.get("/api/categories", (_req, res) => {
  const items = store.categories
    .map((c) => ({
      ...c,
      book_count: store.bookCategories.filter((bc) => {
        if (bc.category_id !== c.id) return false;
        const b = store.books.find((x) => x.id === bc.book_id);
        return b && !b.archived;
      }).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({ items });
});

app.get("/api/publishers", (_req, res) => {
  res.json({
    items: store.publishers.map((p) => ({
      ...p,
      book_count: store.books.filter((b) => b.publisher_id === p.id && !b.archived).length,
    })),
  });
});

app.get("/api/authors", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const items = store.authors
    .filter((a) => !q || a.name.toLowerCase().includes(q))
    .map((a) => ({ ...a, book_count: store.bookAuthors.filter((ba) => ba.author_id === a.id).length }));
  res.json({ items });
});

app.get("/api/authors/:id", (req, res) => {
  const authorId = posInt(req.params.id, "author id");
  const author = store.authors.find((a) => a.id === authorId);
  check(author, "Author not found", 404);
  const bIds = new Set(store.bookAuthors.filter((ba) => ba.author_id === authorId).map((ba) => ba.book_id));
  const books = store.books.filter((b) => bIds.has(b.id) && !b.archived).map(catalogRow);
  const follower_count = store.authorFollows.filter((f) => f.author_id === authorId).length;
  const isFollowing = Boolean(req.user && store.authorFollows.some((f) => f.user_id === req.user.id && f.author_id === authorId));
  res.json({ author: { ...author, follower_count, isFollowing }, books });
});

// Digital reading & audio
app.get("/api/editions/:id/chapters", (req, res) => {
  const edId = posInt(req.params.id, "edition id");
  const ed = store.editions.find((e) => e.id === edId);
  check(ed, "Digital edition not found", 404);
  const book = store.books.find((b) => b.id === ed.book_id);
  const chs = store.chapters
    .filter((c) => c.edition_id === edId)
    .map(({ content_text: _ct, ...ch }) => ({
      ...ch,
      progress: req.user
        ? store.progress.find((p) => p.user_id === req.user.id && p.chapter_id === ch.id) || null
        : null,
    }));
  res.json({
    edition: { ...ed, book_title: book?.title, cover_url: book?.cover_url, cover_color: book?.cover_color },
    chapters: chs,
  });
});

app.get("/api/chapters/:id/content", (req, res) => {
  const chId = posInt(req.params.id, "chapter id");
  const ch = store.chapters.find((c) => c.id === chId);
  check(ch, "Chapter not found", 404);
  const ed = store.editions.find((e) => e.id === ch.edition_id);
  const book = store.books.find((b) => b.id === ed?.book_id);
  const siblings = store.chapters
    .filter((c) => c.edition_id === ch.edition_id)
    .map(({ content_text: _ct, ...meta }) => meta);
  const progress = req.user
    ? store.progress.find((p) => p.user_id === req.user.id && p.chapter_id === chId) || null
    : null;
  res.json({
    chapter: {
      ...ch,
      book_id: ed?.book_id,
      format: ed?.format,
      narrator: ed?.narrator,
      language: ed?.language,
      license_info: ed?.license_info,
      source_url: ed?.source_url,
      book_title: book?.title,
      cover_url: book?.cover_url,
      cover_color: book?.cover_color,
    },
    siblings,
    progress,
  });
});

app.get("/api/me/progress", requireAuth, (req, res) => {
  const items = store.progress
    .filter((p) => p.user_id === req.user.id)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map((p) => {
      const ch = store.chapters.find((c) => c.id === p.chapter_id);
      const ed = store.editions.find((e) => e.id === ch?.edition_id);
      const book = store.books.find((b) => b.id === ed?.book_id);
      return {
        ...p,
        edition_id: ch?.edition_id,
        chapter_number: ch?.chapter_number,
        chapter_title: ch?.title,
        audio_url: ch?.audio_url,
        duration_seconds: ch?.duration_seconds,
        book_id: ed?.book_id,
        format: ed?.format,
        narrator: ed?.narrator,
        book_title: book?.title,
        cover_url: book?.cover_url,
        cover_color: book?.cover_color,
      };
    });
  res.json({ items });
});

app.get("/api/me/progress/:chapterId", requireAuth, (req, res) => {
  const chId = posInt(req.params.chapterId, "chapterId");
  const p = store.progress.find((x) => x.user_id === req.user.id && x.chapter_id === chId) || null;
  res.json({ progress: p });
});

app.put("/api/me/progress/:chapterId", requireAuth, (req, res) => {
  const chId = posInt(req.params.chapterId, "chapterId");
  check(store.chapters.some((c) => c.id === chId), "Chapter not found", 404);
  const position_value = Number(req.body?.position_value || 0);
  const progress_percent = Math.min(100, Math.max(0, Number(req.body?.progress_percent || 0)));
  const completed = Boolean(req.body?.completed) || progress_percent >= 99;
  const existing = store.progress.find((x) => x.user_id === req.user.id && x.chapter_id === chId);
  if (existing) {
    existing.position_value = position_value;
    existing.progress_percent = Number(progress_percent.toFixed(2));
    existing.completed = completed;
    existing.updated_at = isoTs(0);
    return res.json({ progress: existing });
  }
  const row = {
    user_id: req.user.id,
    chapter_id: chId,
    position_value,
    progress_percent: Number(progress_percent.toFixed(2)),
    completed,
    updated_at: isoTs(0),
  };
  store.progress.push(row);
  res.json({ progress: row });
});

// Reader circulation & community
app.get("/api/me/loans", requireAuth, (req, res) => {
  const items = store.loans
    .filter((l) => l.member_id === req.user.id)
    .map((l) => {
      const cp = store.copies.find((c) => c.id === l.copy_id);
      const b = store.books.find((x) => x.id === cp?.book_id);
      return {
        ...l,
        overdue: !l.returned && l.status === "open" && l.due < isoDate(0) ? 1 : 0,
        barcode: cp?.barcode,
        shelf_location: cp?.shelf_location,
        book_id: b?.id,
        book_title: b?.title,
        cover_url: b?.cover_url,
      };
    })
    .sort((a, b) => b.id - a.id);
  res.json({ items });
});

app.get("/api/me/reservations", requireAuth, (req, res) => {
  const items = store.reservations
    .filter((r) => r.member_id === req.user.id)
    .map((r) => {
      const b = store.books.find((x) => x.id === r.book_id);
      const queue = store.reservations.filter((x) => x.book_id === r.book_id);
      const pos = queue.filter((x) => x.id < r.id).length + 1;
      return { ...r, book_title: b?.title, cover_url: b?.cover_url, queue_position: pos, queue_total: queue.length };
    });
  res.json({ items });
});

app.get("/api/me/fines", requireAuth, (req, res) => {
  const items = store.fines.filter((f) => f.member_id === req.user.id);
  res.json({ items });
});

app.get("/api/me/notifications", requireAuth, (req, res) => {
  res.json({ items: store.notifications.filter((n) => n.user_id === req.user.id) });
});

app.patch("/api/me/notifications/:id/read", requireAuth, (req, res) => {
  const id = posInt(req.params.id, "notification id");
  const n = store.notifications.find((x) => x.id === id && x.user_id === req.user.id);
  check(n, "Notification not found", 404);
  n.is_read = true;
  res.json({ ok: true });
});

app.post("/api/reservations", requireAuth, (req, res) => {
  const bookId = posInt(req.body?.book_id ?? req.body?.book, "book_id");
  const memberId = req.user.role === "member" ? req.user.id : Number(req.body?.member_id || req.user.id);
  check(store.books.some((b) => b.id === bookId && !b.archived), "Book not found", 404);
  check(!store.reservations.some((r) => r.book_id === bookId && r.member_id === memberId), "Already reserved", 409);
  const reservation = { id: store.nextIds.reservation++, book_id: bookId, member_id: memberId, created: isoTs(0) };
  store.reservations.push(reservation);
  res.status(201).json({ reservation });
});

app.delete("/api/reservations/:id", requireAuth, (req, res) => {
  const id = posInt(req.params.id, "reservation id");
  const idx = store.reservations.findIndex((r) => r.id === id);
  check(idx !== -1, "Reservation not found", 404);
  const isStaff = req.user.role !== "member";
  check(isStaff || store.reservations[idx].member_id === req.user.id, "Forbidden", 403);
  store.reservations.splice(idx, 1);
  res.json({ ok: true });
});

app.post("/api/loans/:id/renew", requireAuth, (req, res) => {
  const id = posInt(req.params.id, "loan id");
  const loan = store.loans.find((l) => l.id === id);
  check(loan, "Loan not found", 404);
  check(req.user.role !== "member" || loan.member_id === req.user.id, "Forbidden", 403);
  check(!loan.returned && loan.status === "open", "Loan is closed", 409);
  check(loan.renewal_count < 1, "Maximum renewals reached", 409);
  const curDue = new Date(`${loan.due}T00:00:00Z`);
  curDue.setUTCDate(curDue.getUTCDate() + 7);
  loan.due = curDue.toISOString().slice(0, 10);
  loan.renewal_count += 1;
  res.json({ loan });
});

app.patch("/api/me/profile", requireAuth, (req, res) => {
  const b = req.body || {};
  check(b.role === undefined && b.active === undefined, "Forbidden", 403);
  const u = store.users.find((x) => x.id === req.user.id);
  check(u, "User not found", 404);
  if (b.name !== undefined) u.name = str(b.name, 120, "name");
  if (b.bio !== undefined) u.bio = optStr(b.bio, 500);
  if (b.preferred_lang === "en" || b.preferred_lang === "vi") u.preferred_lang = b.preferred_lang;
  if (b.profile_public !== undefined) u.profile_public = Boolean(b.profile_public);
  if (b.phone !== undefined) u.phone = optStr(b.phone, 32) || null;
  const { password: _p, ...safe } = u;
  res.json({ user: safe });
});

app.get("/api/profiles/:id", (req, res) => {
  const uid = posInt(req.params.id, "profile id");
  const u = store.users.find((x) => x.id === uid && x.profile_public);
  check(u, "Public profile not found", 404);
  const collections = store.collections
    .filter((c) => c.user_id === uid && c.is_public)
    .map((c) => ({ ...c, item_count: store.collectionItems.filter((ci) => ci.collection_id === c.id).length }));
  const reviews = store.reviews
    .filter((r) => r.user_id === uid)
    .map((r) => {
      const b = store.books.find((x) => x.id === r.book_id);
      return { ...r, book_title: b?.title, cover_url: b?.cover_url };
    });
  res.json({
    profile: { id: u.id, name: u.name, role: u.role, bio: u.bio, avatar_url: u.avatar_url, created_at: u.created_at, followers: 0, following: 0, isFollowing: false },
    collections,
    reviews,
  });
});

app.get("/api/me/favorites", requireAuth, (req, res) => {
  const items = store.favorites
    .filter((f) => f.user_id === req.user.id)
    .map((f) => ({ ...catalogRow(store.books.find((b) => b.id === f.book_id)), favorited_at: f.created_at }));
  res.json({ items });
});

app.put("/api/me/favorites/:bookId", requireAuth, (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  check(store.books.some((b) => b.id === bookId), "Book not found", 404);
  if (!store.favorites.some((f) => f.user_id === req.user.id && f.book_id === bookId)) {
    store.favorites.push({ user_id: req.user.id, book_id: bookId, created_at: isoTs(0) });
  }
  res.json({ ok: true, bookId });
});

app.delete("/api/me/favorites/:bookId", requireAuth, (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  store.favorites = store.favorites.filter((f) => !(f.user_id === req.user.id && f.book_id === bookId));
  res.json({ ok: true });
});

app.put("/api/me/reviews/:bookId", requireAuth, (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  const rating = Math.min(5, Math.max(1, Math.trunc(Number(req.body?.rating || 5))));
  const body = optStr(req.body?.body, 2000);
  check(store.books.some((b) => b.id === bookId), "Book not found", 404);
  const existing = store.reviews.find((r) => r.user_id === req.user.id && r.book_id === bookId);
  if (existing) {
    existing.rating = rating;
    existing.body = body;
    existing.updated_at = isoTs(0);
    return res.json({ review: existing });
  }
  const review = { id: store.nextIds.review++, user_id: req.user.id, book_id: bookId, rating, body, created_at: isoTs(0), updated_at: isoTs(0) };
  store.reviews.push(review);
  res.json({ review });
});

app.delete("/api/me/reviews/:bookId", requireAuth, (req, res) => {
  const bookId = posInt(req.params.bookId, "bookId");
  store.reviews = store.reviews.filter((r) => !(r.user_id === req.user.id && r.book_id === bookId));
  res.json({ ok: true });
});

app.get("/api/me/follows", requireAuth, (req, res) => {
  const users = store.userFollows
    .filter((f) => f.follower_id === req.user.id)
    .map((f) => store.users.find((u) => u.id === f.following_id))
    .filter(Boolean);
  const authors = store.authorFollows
    .filter((f) => f.user_id === req.user.id)
    .map((f) => store.authors.find((a) => a.id === f.author_id))
    .filter(Boolean);
  res.json({ users, authors });
});

app.put("/api/me/follows/:type/:id", requireAuth, (req, res) => {
  const targetId = posInt(req.params.id, "target id");
  if (req.params.type === "author") {
    if (!store.authorFollows.some((f) => f.user_id === req.user.id && f.author_id === targetId)) {
      store.authorFollows.push({ user_id: req.user.id, author_id: targetId, created_at: isoTs(0) });
    }
  } else {
    if (!store.userFollows.some((f) => f.follower_id === req.user.id && f.following_id === targetId)) {
      store.userFollows.push({ follower_id: req.user.id, following_id: targetId, created_at: isoTs(0) });
    }
  }
  res.json({ ok: true });
});

app.delete("/api/me/follows/:type/:id", requireAuth, (req, res) => {
  const targetId = posInt(req.params.id, "target id");
  if (req.params.type === "author") {
    store.authorFollows = store.authorFollows.filter((f) => !(f.user_id === req.user.id && f.author_id === targetId));
  } else {
    store.userFollows = store.userFollows.filter((f) => !(f.follower_id === req.user.id && f.following_id === targetId));
  }
  res.json({ ok: true });
});

app.get("/api/collections", requireAuth, (req, res) => {
  const items = store.collections
    .filter((c) => c.user_id === req.user.id)
    .map((c) => ({ ...c, item_count: store.collectionItems.filter((ci) => ci.collection_id === c.id).length }));
  res.json({ items });
});

app.post("/api/collections", requireAuth, (req, res) => {
  const title = str(req.body?.title, 120, "title");
  const description = optStr(req.body?.description, 500);
  const collection = { id: store.nextIds.collection++, user_id: req.user.id, title, description, is_public: req.body?.is_public === true, created_at: isoTs(0), updated_at: isoTs(0) };
  store.collections.push(collection);
  res.status(201).json({ collection });
});

app.get("/api/collections/:id", (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const col = store.collections.find((c) => c.id === colId);
  check(col, "Collection not found", 404);
  const isOwner = Boolean(req.user && req.user.id === col.user_id);
  check(col.is_public || isOwner, "This collection is private", 403);
  const owner = store.users.find((u) => u.id === col.user_id);
  const books = store.collectionItems
    .filter((ci) => ci.collection_id === colId)
    .map((ci) => ({ ...catalogRow(store.books.find((b) => b.id === ci.book_id)), sort_order: ci.sort_order, added_at: ci.added_at }));
  res.json({ collection: { ...col, owner_name: owner?.name || "Reader", isOwner }, books });
});

app.patch("/api/collections/:id", requireAuth, (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const col = store.collections.find((c) => c.id === colId);
  check(col, "Collection not found", 404);
  check(col.user_id === req.user.id, "Forbidden", 403);
  if (req.body?.title !== undefined) col.title = str(req.body.title, 120, "title");
  if (req.body?.description !== undefined) col.description = optStr(req.body.description, 500);
  if (req.body?.is_public !== undefined) col.is_public = Boolean(req.body.is_public);
  col.updated_at = isoTs(0);
  res.json({ collection: col });
});

app.delete("/api/collections/:id", requireAuth, (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const col = store.collections.find((c) => c.id === colId);
  check(col, "Collection not found", 404);
  check(col.user_id === req.user.id, "Forbidden", 403);
  store.collections = store.collections.filter((c) => c.id !== colId);
  store.collectionItems = store.collectionItems.filter((ci) => ci.collection_id !== colId);
  res.json({ ok: true });
});

app.put("/api/collections/:id/books/:bookId", requireAuth, (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const bookId = posInt(req.params.bookId, "bookId");
  const col = store.collections.find((c) => c.id === colId);
  check(col && col.user_id === req.user.id, "Forbidden", 403);
  if (!store.collectionItems.some((ci) => ci.collection_id === colId && ci.book_id === bookId)) {
    store.collectionItems.push({ collection_id: colId, book_id: bookId, sort_order: 0, added_at: isoTs(0) });
  }
  res.json({ ok: true });
});

app.delete("/api/collections/:id/books/:bookId", requireAuth, (req, res) => {
  const colId = posInt(req.params.id, "collection id");
  const bookId = posInt(req.params.bookId, "bookId");
  const col = store.collections.find((c) => c.id === colId);
  check(col && col.user_id === req.user.id, "Forbidden", 403);
  store.collectionItems = store.collectionItems.filter((ci) => !(ci.collection_id === colId && ci.book_id === bookId));
  res.json({ ok: true });
});

app.get("/api/me/recommendations", requireAuth, (_req, res) => {
  const items = store.books
    .filter((b) => !b.archived)
    .map(catalogRow)
    .sort((a, b) => (b.avg_rating - a.avg_rating) || (b.popularity - a.popularity) || a.id - b.id)
    .slice(0, 12);
  res.json({ strategy: "trending", items });
});

// Staff & Admin Operations
app.get("/api/reports/loans", requireStaff, (req, res) => {
  const period = req.query.period || "monthly";
  check(["daily", "monthly", "annual"].includes(period), "Invalid report period", 400);
  const keyLen = period === "daily" ? 10 : period === "annual" ? 4 : 7;
  const openCopyIds = new Set(store.loans.filter((l) => !l.returned && l.status === "open").map((l) => l.copy_id));
  const today = isoDate(0);

  const periodMap = new Map();
  const bookMap = new Map();
  const catMap = new Map();
  for (const l of store.loans) {
    const p = l.borrowed.slice(0, keyLen);
    periodMap.set(p, (periodMap.get(p) || 0) + 1);
    const cp = store.copies.find((c) => c.id === l.copy_id);
    if (cp) {
      bookMap.set(cp.book_id, (bookMap.get(cp.book_id) || 0) + 1);
      const primCat = store.bookCategories.find((bc) => bc.book_id === cp.book_id && bc.is_primary);
      const cat = store.categories.find((c) => c.id === primCat?.category_id);
      if (cat) catMap.set(cat.name, (catMap.get(cat.name) || 0) + 1);
    }
  }

  const byPeriod = [...periodMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([p, loan_count]) => ({ period: p, loan_count }));
  const topBooksOverall = [...bookMap.entries()]
    .map(([book_id, loan_count]) => ({ book_id, title: store.books.find((b) => b.id === book_id)?.title || "", loan_count }))
    .sort((a, b) => b.loan_count - a.loan_count || a.title.localeCompare(b.title))
    .slice(0, 10)
    .map((r, i) => ({ ...r, overall_rank: i + 1 }));

  const categoryBreakdown = [...catMap.entries()]
    .map(([category, loan_count]) => ({ category, loan_count }))
    .sort((a, b) => b.loan_count - a.loan_count);

  const periodSum = byPeriod.reduce((s, x) => s + x.loan_count, 0);
  res.json({
    period,
    kpis: {
      total_loans: store.loans.length,
      open_loans: store.loans.filter((l) => !l.returned && l.status === "open").length,
      overdue_loans: store.loans.filter((l) => !l.returned && l.status === "open" && l.due < today).length,
      lost_loans: store.loans.filter((l) => l.status === "lost").length,
      total_books: store.books.filter((b) => !b.archived).length,
      total_copies: store.copies.filter((c) => c.status !== "retired").length,
      available_copies: store.copies.filter((c) => c.status === "available" && !openCopyIds.has(c.id)).length,
      unpaid_fines_vnd: store.fines.filter((f) => f.status === "unpaid").reduce((s, f) => s + Number(f.amount), 0),
      paid_fines_vnd: store.fines.filter((f) => f.status === "paid").reduce((s, f) => s + Number(f.amount), 0),
    },
    byPeriod,
    topBooksByPeriod: [],
    topBooksOverall,
    categoryBreakdown,
    reconciliation: { raw_total: store.loans.length, period_sum: periodSum, matches: periodSum === store.loans.length },
  });
});

app.get("/api/loans", requireStaff, (_req, res) => {
  const today = isoDate(0);
  const items = store.loans
    .map((l) => {
      const cp = store.copies.find((c) => c.id === l.copy_id);
      const b = store.books.find((x) => x.id === cp?.book_id);
      const m = store.users.find((u) => u.id === l.member_id);
      return {
        ...l,
        overdue: !l.returned && l.status === "open" && l.due < today ? 1 : 0,
        barcode: cp?.barcode,
        book_id: b?.id,
        book_title: b?.title,
        member_name: m?.name,
        member_email: m?.email,
      };
    })
    .sort((a, b) => b.id - a.id);
  res.json({ items, pagination: { page: 1, limit: 200, total: items.length, totalPages: 1 } });
});

app.post("/api/loans", requireStaff, (req, res) => {
  const copyId = posInt(req.body?.copy_id ?? req.body?.copy, "copy_id");
  const memberId = posInt(req.body?.member_id ?? req.body?.member, "member_id");
  const cp = store.copies.find((c) => c.id === copyId && c.status === "available");
  check(cp, "Copy is not available", 409);
  check(!store.loans.some((l) => l.copy_id === copyId && !l.returned && l.status === "open"), "Copy is already loaned out", 409);
  const loan = { id: store.nextIds.loan++, copy_id: copyId, member_id: memberId, staff_id: req.user.id, borrowed: isoDate(0), due: isoDate(14), returned: null, status: "open", renewal_count: 0 };
  store.loans.push(loan);
  audit(req.user.id, "loan_checkout", "loans", loan.id, { copyId, memberId });
  res.status(201).json({ loan });
});

app.post("/api/loans/:id/return", requireStaff, (req, res) => {
  const loan = store.loans.find((l) => l.id === posInt(req.params.id, "loan id"));
  check(loan && !loan.returned, "Loan not open", 409);
  loan.returned = isoDate(0);
  loan.status = "returned";
  res.json({ loan });
});

app.post("/api/loans/:id/lost", requireStaff, (req, res) => {
  const loan = store.loans.find((l) => l.id === posInt(req.params.id, "loan id"));
  check(loan && !loan.returned, "Loan not open", 409);
  loan.returned = isoDate(0);
  loan.status = "lost";
  const cp = store.copies.find((c) => c.id === loan.copy_id);
  if (cp) cp.status = "lost";
  const book = store.books.find((b) => b.id === cp?.book_id);
  store.fines.push({ id: store.nextIds.fine++, loan_id: loan.id, member_id: loan.member_id, fine_type: "lost_book", amount: book?.replacement_cost || 150000, currency: "VND", status: "unpaid", created_at: isoTs(0), settled_at: null, notes: "Lost book replacement" });
  res.json({ loan });
});

app.get("/api/reservations", requireStaff, (_req, res) => {
  res.json({
    items: store.reservations.map((r) => ({
      ...r,
      book_title: store.books.find((b) => b.id === r.book_id)?.title,
      member_name: store.users.find((u) => u.id === r.member_id)?.name,
    })),
  });
});

app.get("/api/fines", requireStaff, (_req, res) => {
  res.json({
    items: store.fines.map((f) => ({
      ...f,
      member_name: store.users.find((u) => u.id === f.member_id)?.name,
    })),
  });
});

app.post("/api/fines/:id/settle", requireStaff, (req, res) => {
  const fine = store.fines.find((f) => f.id === posInt(req.params.id, "fine id"));
  check(fine && fine.status === "unpaid", "Fine already settled or missing", 409);
  fine.status = req.body?.status === "waived" ? "waived" : "paid";
  fine.settled_at = isoTs(0);
  res.json({ fine });
});

app.get("/api/copies", requireStaff, (_req, res) => {
  const openCopyIds = new Set(store.loans.filter((l) => !l.returned && l.status === "open").map((l) => l.copy_id));
  res.json({
    items: store.copies.map((c) => ({
      ...c,
      book_title: store.books.find((b) => b.id === c.book_id)?.title,
      is_available: c.status === "available" && !openCopyIds.has(c.id) ? 1 : 0,
    })),
  });
});

app.post("/api/copies", requireStaff, (req, res) => {
  const bookId = posInt(req.body?.book_id ?? req.body?.book, "book_id");
  check(store.books.some((b) => b.id === bookId), "Book not found", 404);
  const copy = { id: store.nextIds.copy++, book_id: bookId, barcode: optStr(req.body?.barcode, 40) || `FOL-${String(bookId).padStart(4, "0")}-${store.nextIds.copy}`, shelf_location: optStr(req.body?.shelf_location, 40) || "A1-01", status: "available" };
  store.copies.push(copy);
  res.status(201).json({ copy });
});

app.delete("/api/copies/:id", requireStaff, (req, res) => {
  const cp = store.copies.find((c) => c.id === posInt(req.params.id, "copy id"));
  check(cp, "Copy not found", 404);
  cp.status = "retired";
  res.json({ ok: true });
});

app.post("/api/books", requireStaff, (req, res) => {
  const b = req.body || {};
  const book = {
    id: store.nextIds.book++,
    title: str(b.title, 200, "title"),
    subtitle: optStr(b.subtitle, 255),
    isbn: optStr(b.isbn, 20) || null,
    published: Number(b.published || b.year || 2026),
    language: optStr(b.language, 16) || "vi",
    pages: b.pages ? Number(b.pages) : 240,
    publisher_id: null,
    publisher: optStr(b.publisher, 120) || "Folio Press",
    description: optStr(b.description, 2000),
    cover_url: "/covers/book-002.svg",
    cover_color: "#8C4A27",
    replacement_cost: Number(b.replacement_cost || 150000),
    source_attribution: "Staff catalog entry",
    archived: false,
    created_at: isoTs(0),
  };
  store.books.push(book);
  res.status(201).json({ book: catalogRow(book) });
});

app.patch("/api/books/:id", requireStaff, (req, res) => {
  const book = store.books.find((x) => x.id === posInt(req.params.id, "book id"));
  check(book, "Book not found", 404);
  if (req.body?.title !== undefined) book.title = str(req.body.title, 200, "title");
  if (req.body?.published !== undefined) book.published = Number(req.body.published);
  if (req.body?.description !== undefined) book.description = optStr(req.body.description, 2000);
  res.json({ book: catalogRow(book) });
});

app.delete("/api/books/:id", requireStaff, (req, res) => {
  const book = store.books.find((x) => x.id === posInt(req.params.id, "book id"));
  check(book, "Book not found", 404);
  book.archived = true;
  res.json({ ok: true });
});

app.get("/api/editions", requireStaff, (_req, res) => {
  res.json({
    items: store.editions.map((e) => ({
      ...e,
      book_title: store.books.find((b) => b.id === e.book_id)?.title,
      chapter_count: store.chapters.filter((c) => c.edition_id === e.id).length,
    })),
  });
});

app.get("/api/members", requireStaff, (_req, res) => {
  res.json({
    items: store.users.filter((u) => u.role === "member").map(({ password: _p, ...u }) => u),
  });
});

app.post("/api/members", requireStaff, (req, res) => {
  const cleanEmail = emailStr(req.body?.email);
  check(!store.users.some((u) => u.email === cleanEmail), "Email exists", 409);
  const u = { id: store.nextIds.user++, name: str(req.body?.name, 120, "name"), email: cleanEmail, password: DEMO_PASSWORD, role: "member", active: true, bio: "", avatar_url: null, preferred_lang: "vi", profile_public: false, phone: null, created_at: isoTs(0) };
  store.users.push(u);
  const { password: _p, ...safe } = u;
  res.status(201).json({ member: safe });
});

app.get("/api/users", requireAdmin, (_req, res) => {
  res.json({ items: store.users.map(({ password: _p, ...u }) => u) });
});

app.post("/api/users", requireAdmin, (req, res) => {
  const cleanEmail = emailStr(req.body?.email);
  check(!store.users.some((u) => u.email === cleanEmail), "Email exists", 409);
  const role = ["admin", "librarian", "member"].includes(req.body?.role) ? req.body.role : "member";
  const u = { id: store.nextIds.user++, name: str(req.body?.name, 120, "name"), email: cleanEmail, password: DEMO_PASSWORD, role, active: true, bio: "", avatar_url: null, preferred_lang: "vi", profile_public: false, phone: null, created_at: isoTs(0) };
  store.users.push(u);
  const { password: _p, ...safe } = u;
  res.status(201).json({ user: safe });
});

app.patch("/api/users/:id", requireAdmin, (req, res) => {
  const u = store.users.find((x) => x.id === posInt(req.params.id, "user id"));
  check(u, "User not found", 404);
  if (["admin", "librarian", "member"].includes(req.body?.role)) u.role = req.body.role;
  if (req.body?.active !== undefined) u.active = Boolean(req.body.active);
  const { password: _p, ...safe } = u;
  res.json({ user: safe });
});

app.get("/api/policies", (_req, res) => {
  res.json({ items: store.policies });
});

app.patch("/api/policies", requireAdmin, (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) {
    const row = store.policies.find((p) => p.policy_key === k);
    if (row) {
      row.policy_value = String(v);
      row.updated_at = isoTs(0);
    }
  }
  res.json({ items: store.policies });
});

app.get("/api/audit-logs", requireAdmin, (_req, res) => {
  res.json({
    items: store.auditLogs.slice(0, 100),
    pagination: { page: 1, limit: 100, total: store.auditLogs.length, totalPages: 1 },
  });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});

app.use((err, _req, res, _next) => {
  res.status(err.status || 500).json({ error: err.status ? err.message : "Internal server error" });
});

module.exports = app;
